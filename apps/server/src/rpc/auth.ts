import { t } from "@matinee/contracts/schema"
import { user } from "@matinee/db"
import { eq } from "drizzle-orm"

import { forgetGroups, inviteGroupIds, setMemberships } from "../access/groups"
import { userOf } from "../access/viewer"
import { redeemAppCode } from "../auth/apps"
import { branding, loginBackdrop } from "../auth/branding"
import {
  approveDeviceRequest,
  DEVICE_POLL_INTERVAL_S,
  findDeviceRequest,
  pollDeviceSignIn,
  startDeviceSignIn,
} from "../auth/devices"
import { consumeInvite, findInvite, INVITE_GONE } from "../auth/invites"
import { assertAllowedGroups } from "../auth/oidc"
import {
  createOidcUser,
  linkOidcAccount,
  noLinkedAccount,
  OidcError,
} from "../auth/oidc-accounts"
import { oidcLogoutUrl } from "../auth/oidc-client"
import { readPendingLink, takePendingLink } from "../auth/oidc-pending"
import { activeOidc } from "../auth/oidc-settings"
import { passkeysEnabled, passkeySignUpOpen } from "../auth/passkey-settings"
import {
  beginSignIn,
  beginSignUp,
  finishRegistration,
  finishSignIn,
  PasskeyError,
  storePasskey,
} from "../auth/passkeys"
import {
  createSession,
  readCaller,
  readSession,
  signIn,
  signOut,
} from "../auth/session"
import {
  endSetupAccess,
  hasSetupAccess,
  markSetupDone,
  setupComplete,
  setupMode,
  setupRequired,
  setupTokenRequired,
  unlockSetup,
} from "../auth/setup"
import { insertUser, lockUsers, usernameTaken } from "../auth/users"
import { db } from "../db"
import { log } from "../log"
import { loginBackdropTiles } from "../media/login-backdrop"
import { LIMITS } from "../rate-limit"
import {
  authed,
  badRequest,
  limited,
  notFound,
  pub,
  requirePasskeys,
  requireWholeAccount,
  tooManyRequests,
} from "./base"

/** What `beginSignUp` stored with the challenge. */
const SignUpPayload = t.object({
  userId: t.string(),
  username: t.string(),
  setup: t.boolean(),
  inviteId: t.uuid().nullable().optional(),
})

const SIGN_UP_CLOSED = "Sign-up is closed on this server."

/**
 * With single sign-on set up, the admin account comes from the provider,
 * which says who is an admin. Nothing else may create it.
 */
async function refuseOidcSetup(): Promise<void> {
  const provider = await activeOidc()
  if (provider) {
    throw badRequest(
      `Sign in with ${provider.settings.displayName} to set up Matinee.`,
    )
  }
}

const PENDING_GONE = "This sign-in expired. Continue with single sign-on again."

function oidcFailure(cause: unknown): never {
  if (cause instanceof OidcError) throw badRequest(cause.message)
  throw cause
}

function passkeyFailure(cause: unknown): never {
  if (cause instanceof PasskeyError) throw badRequest(cause.message)
  throw cause
}

/** An account that still exists, for a sign-in someone approved earlier. */
async function approvedUser(userId: string) {
  const [row] = await db.select().from(user).where(eq(user.id, userId))
  if (!row) throw badRequest("This account no longer exists.")
  return row
}

const DEVICE_SLOW_DOWN = `Wait ${DEVICE_POLL_INTERVAL_S} seconds between polls.`

const DEVICE_GONE =
  "That code doesn't work. It may have expired, or been used already."

export const auth = {
  config: pub.auth.config.handler(async () => {
    const accountRequired = await setupRequired()
    const provider = await activeOidc()
    const passkeys = await passkeysEnabled()
    const setup =
      accountRequired || !(await setupComplete())
        ? {
            accountRequired,
            mode: await setupMode(),
            tokenRequired: accountRequired && setupTokenRequired(),
          }
        : null
    return {
      setup,
      passkeys,
      passkeySignUp: passkeys && (await passkeySignUpOpen()),
      oidc: provider
        ? {
            displayName: provider.settings.displayName,
            allowSignUp: provider.settings.allowSignUp,
            autoRedirect: provider.settings.autoRedirect,
          }
        : null,
      ...(await branding()),
    }
  }),

  loginBackdrop: pub.auth.loginBackdrop.handler(async () => {
    const backdrop = await loginBackdrop()
    return {
      tiles: backdrop.enabled ? await loginBackdropTiles(backdrop.artwork) : [],
    }
  }),

  // An API token gets its account too, whatever it may do.
  session: pub.auth.session.handler(async ({ context }) => {
    const current = await readCaller(context.hono)
    return { user: current ? await userOf(current) : null }
  }),

  signOut: pub.auth.signOut.handler(async ({ context }) => {
    const ended = await signOut(context.hono)
    if (!ended || ended.client !== "web") return { logoutUrl: null }
    return { logoutUrl: await oidcLogoutUrl(ended.userId) }
  }),

  unlockSetup: pub.auth.unlockSetup
    .use(limited(LIMITS.setupUnlock))
    .handler(async ({ context, input }) => {
      if (!(await setupRequired())) throw badRequest("Setup is already done.")
      await refuseOidcSetup()
      await requirePasskeys()
      if (!unlockSetup(context.hono, input.token)) {
        throw badRequest("That setup token doesn't match the one in the log.")
      }
    }),

  invite: {
    check: pub.auth.invite.check.handler(async ({ input }) => {
      await requirePasskeys()
      const row = await findInvite(input.token)
      if (!row) throw notFound(INVITE_GONE)
      return { expiresAt: row.expiresAt }
    }),
  },

  passkey: {
    signInOptions: pub.auth.passkey.signInOptions
      .use(limited(LIMITS.challenges))
      .handler(async () => {
        await requirePasskeys()
        return beginSignIn()
      }),

    signIn: pub.auth.passkey.signIn.handler(async ({ context, input }) => {
      await requirePasskeys()
      const userId = await finishSignIn(
        input.challengeId,
        input.response,
      ).catch(passkeyFailure)
      await signIn(context.hono, userId)
      const [row] = await db.select().from(user).where(eq(user.id, userId))
      if (!row) throw badRequest("This account no longer exists.")
      return userOf(row)
    }),

    signUpOptions: pub.auth.passkey.signUpOptions
      .use(limited(LIMITS.challenges))
      .handler(async ({ context, input }) => {
        const setup = await setupRequired()
        if (setup) await refuseOidcSetup()
        await requirePasskeys()
        if (setup && !hasSetupAccess(context.hono)) {
          throw badRequest("Enter the setup token first.")
        }
        let inviteId: string | null = null
        if (!setup) {
          if (input.invite) {
            const row = await findInvite(input.invite)
            if (!row) throw badRequest(INVITE_GONE)
            inviteId = row.id
          } else if (!(await passkeySignUpOpen())) {
            throw badRequest(SIGN_UP_CLOSED)
          }
        }
        // Open sign-up has to say a name is taken so the person can pick
        // another. That tells an anonymous caller which usernames exist, a
        // disclosure accepted as part of sign-up.
        if (await usernameTaken(input.username)) {
          throw badRequest("That username is taken.")
        }
        return beginSignUp({ username: input.username, setup, inviteId })
      }),

    signUp: pub.auth.passkey.signUp.handler(async ({ context, input }) => {
      await requirePasskeys()
      const verified = await finishRegistration(
        "passkey-sign-up",
        input.challengeId,
        input.response,
      ).catch(passkeyFailure)
      const payload = SignUpPayload.safeParse(verified.payload)
      if (!payload.success) {
        throw badRequest("The sign-up request is invalid.")
      }
      const { userId, username, setup, inviteId } = payload.data
      if (setup) await refuseOidcSetup()
      if (setup && !hasSetupAccess(context.hono)) {
        throw badRequest("Enter the setup token first.")
      }

      const created = await db.transaction(async (tx) => {
        const { empty } = await lockUsers(tx)
        if (setup && !empty) {
          throw badRequest("Setup is already done. Sign in instead.")
        }
        // Using the invite up deletes its groups with it.
        const groupIds =
          !setup && inviteId ? await inviteGroupIds(tx, inviteId) : []
        if (!setup) {
          if (inviteId && !(await consumeInvite(tx, inviteId))) {
            throw badRequest(INVITE_GONE)
          }
          if (empty || (!inviteId && !(await passkeySignUpOpen()))) {
            throw badRequest(SIGN_UP_CLOSED)
          }
        }
        // Same as the check above: sign-up has to say a name is taken, and
        // that disclosure is accepted for open sign-up.
        if (await usernameTaken(username, tx)) {
          throw badRequest("That username is taken.")
        }
        const row = await insertUser(tx, {
          id: userId,
          username,
          role: empty ? "admin" : "user",
        })
        await storePasskey(tx, { userId: row.id, verified, usedNow: true })
        await setMemberships(tx, row.id, "manual", groupIds)
        return row
      })
      forgetGroups()

      if (created.role === "admin") {
        markSetupDone()
        endSetupAccess(context.hono)
      }
      await signIn(context.hono, created.id)
      return userOf(created)
    }),
  },

  oidc: {
    pending: {
      get: pub.auth.oidc.pending.get.handler(async ({ context }) => {
        const pending = await readPendingLink(context.hono)
        return pending ? { accountLabel: pending.identity.label } : null
      }),

      link: authed.auth.oidc.pending.link.handler(async ({ context }) => {
        requireWholeAccount(context.user)
        const pending = await takePendingLink(context.hono)
        if (!pending) throw badRequest(PENDING_GONE)
        const provider = await activeOidc()
        if (!provider) {
          throw badRequest("Single sign-on is turned off.")
        }
        await linkOidcAccount(context.user.id, pending.identity, {
          syncProfile: provider.settings.syncProfile,
        }).catch(oidcFailure)
        log.info(`Linked a pending OIDC sign-in to ${context.user.username}`)
        return { redirect: pending.redirect }
      }),

      signUp: pub.auth.oidc.pending.signUp.handler(async ({ context }) => {
        // A signed-in browser links the sign-in instead. A stale tab must not
        // swap it into a new account, so refuse before using it up.
        if (await readSession(context.hono)) {
          throw badRequest("Sign out before creating a new account.")
        }
        const pending = await takePendingLink(context.hono)
        if (!pending) throw badRequest(PENDING_GONE)
        const provider = await activeOidc()
        if (!provider?.settings.allowSignUp) {
          throw badRequest(await noLinkedAccount())
        }
        try {
          assertAllowedGroups(pending.identity, provider.settings)
        } catch (cause) {
          oidcFailure(cause)
        }
        const created = await createOidcUser(pending.identity, false).catch(
          oidcFailure,
        )
        log.info(`OIDC sign-in created ${created.username}`)
        await signIn(context.hono, created.id)
        return { user: await userOf(created), redirect: pending.redirect }
      }),

      discard: pub.auth.oidc.pending.discard.handler(async ({ context }) => {
        await takePendingLink(context.hono)
      }),
    },
  },

  app: {
    token: pub.auth.app.token.handler(async ({ input }) => {
      const redeemed = await redeemAppCode(input.code, input.codeVerifier)
      if (!redeemed) {
        throw badRequest("This sign-in expired or was used already. Try again.")
      }
      const row = await approvedUser(redeemed.userId)
      const token = await createSession(row.id, redeemed.device)
      return { token, user: await userOf(row) }
    }),
  },

  device: {
    start: pub.auth.device.start
      .use(limited(LIMITS.deviceStart))
      .handler(({ input }) => startDeviceSignIn(input)),

    poll: pub.auth.device.poll
      .use(limited(LIMITS.devicePoll))
      .handler(async ({ context, input }) => {
        const result = await pollDeviceSignIn(input.deviceCode)
        if (result === "pending") return { status: "pending" as const }
        if (result === "slow-down") {
          context.hono.header("Retry-After", String(DEVICE_POLL_INTERVAL_S))
          throw tooManyRequests(DEVICE_SLOW_DOWN, DEVICE_POLL_INTERVAL_S)
        }
        if (!result) throw notFound("This code expired. Get a new one.")
        const row = await approvedUser(result.userId)
        const token = await createSession(row.id, result.device)
        return { status: "approved" as const, token, user: await userOf(row) }
      }),

    get: authed.auth.device.get.handler(async ({ input }) => {
      const request = await findDeviceRequest(input.userCode)
      if (!request) throw notFound(DEVICE_GONE)
      return request
    }),

    approve: authed.auth.device.approve.handler(async ({ context, input }) => {
      // The device gets a session of its own, which does all the account may.
      requireWholeAccount(context.user)
      if (!(await approveDeviceRequest(input.userCode, context.user.id))) {
        throw notFound(DEVICE_GONE)
      }
    }),
  },
}
