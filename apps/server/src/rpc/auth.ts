import { DEVICE_SCOPE_PLATFORMS } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { user } from "@matinee/db"
import { eq } from "drizzle-orm"

import { forgetGroups, inviteGroupIds, setMemberships } from "../access/groups"
import { readCallerViewerLenient, userOf, viewerUser } from "../access/viewer"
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
  beginRecoveryRegister,
  beginSignIn,
  beginSignUp,
  finishRegistration,
  finishSignIn,
  PasskeyError,
  storePasskey,
} from "../auth/passkeys"
import { passwordsEnabled, passwordSignUpOpen } from "../auth/password-settings"
import { hashPassword, verifyPasswordOrDummy } from "../auth/passwords"
import { findProfile, primaryProfileOf } from "../auth/profiles"
import {
  consumeRecoveryLink,
  findRecoveryLink,
  RECOVERY_GONE,
} from "../auth/recovery"
import {
  createSession,
  deleteUserSessions,
  readSession,
  setSessionCookie,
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
  verifySetupToken,
} from "../auth/setup"
import {
  findUserByUsername,
  insertUser,
  lockUsers,
  usernameTaken,
} from "../auth/users"
import { db } from "../db"
import { log } from "../log"
import { loginBackdropTiles } from "../media/login-backdrop"
import { connectionOf } from "../network/connection"
import { networkRules } from "../network/settings"
import { LIMITS } from "../rate-limit"
import {
  authed,
  badRequest,
  limited,
  notFound,
  pub,
  requireActiveAccount,
  requireLocalAuth,
  requirePasskeys,
  requirePasswords,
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

/** What `beginRecoveryRegister` stored with the challenge. */
const RecoveryPasskeyPayload = t.object({
  userId: t.uuid(),
  recoveryLinkId: t.uuid(),
})

const SIGN_UP_CLOSED = "Sign-up is closed on this server."
const BAD_CREDENTIALS = "Wrong username or password."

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

/** An account that still exists and is active, for a sign-in someone approved earlier. */
async function approvedUser(userId: string) {
  const [row] = await db.select().from(user).where(eq(user.id, userId))
  if (!row) throw badRequest("This account no longer exists.")
  requireActiveAccount(row)
  return row
}

const DEVICE_SLOW_DOWN = `Wait ${DEVICE_POLL_INTERVAL_S} seconds between polls.`

const DEVICE_GONE =
  "That code doesn't work. It may have expired, or been used already."

export const auth = {
  config: pub.auth.config.handler(async () => {
    const accountRequired = await setupRequired()
    const [provider, passkeys, passwords] = await Promise.all([
      activeOidc(),
      passkeysEnabled(),
      passwordsEnabled(),
    ])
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
      passwords,
      openRegistration: passwords && (await passwordSignUpOpen()),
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

  // An API token gets its account too, whatever it may do. A profile the
  // request may not act as falls back to the session's own, and a locked
  // one comes back with `unlocked` false, so the client can ask its PIN.
  session: pub.auth.session.handler(async ({ context }) => {
    const viewer = await readCallerViewerLenient(context.hono)
    return { user: viewer ? viewerUser(viewer) : null }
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
      await requireLocalAuth()
      if (!unlockSetup(context.hono, input.token)) {
        throw badRequest("That setup token doesn't match the one in the log.")
      }
    }),

  setup: {
    password: pub.auth.setup.password
      .use(limited(LIMITS.passwordSignUp))
      .handler(async ({ context, input }) => {
        if (!(await setupRequired())) throw badRequest("Setup is already done.")
        await refuseOidcSetup()
        await requirePasswords()
        if (input.token !== undefined) {
          if (!verifySetupToken(input.token)) {
            throw badRequest(
              "That setup token doesn't match the one in the log.",
            )
          }
        } else if (!hasSetupAccess(context.hono)) {
          throw badRequest("Enter the setup token first.")
        }
        const passwordHash = await hashPassword(input.password)
        const created = await db.transaction(async (tx) => {
          const { empty } = await lockUsers(tx)
          if (!empty) {
            throw badRequest("Setup is already done. Sign in instead.")
          }
          if (await usernameTaken(input.username, tx)) {
            throw badRequest("That username is taken.")
          }
          return insertUser(tx, {
            username: input.username,
            role: "admin",
            passwordHash,
          })
        })
        markSetupDone()
        endSetupAccess(context.hono)
        await signIn(context.hono, created.id)
        log.info(
          `Created initial admin account ${created.username} with password`,
        )
        return userOf(created)
      }),
  },

  password: {
    signIn: pub.auth.password.signIn
      .use(limited(LIMITS.passwordSignIn))
      .handler(async ({ context, input }) => {
        await requirePasswords()
        const row = await findUserByUsername(input.username)
        const ok = await verifyPasswordOrDummy(
          input.password,
          row?.passwordHash ?? null,
        )
        if (!row || !ok) throw badRequest(BAD_CREDENTIALS)
        requireActiveAccount(row)
        await signIn(context.hono, row.id)
        return userOf(row)
      }),

    signUp: pub.auth.password.signUp
      .use(limited(LIMITS.passwordSignUp))
      .handler(async ({ context, input }) => {
        await requirePasswords()
        if (await setupRequired()) {
          throw badRequest("Create the admin account on the setup page first.")
        }
        let inviteId: string | null = null
        if (input.inviteToken) {
          const found = await findInvite(input.inviteToken)
          if (!found) throw badRequest(INVITE_GONE)
          inviteId = found.id
        } else if (!(await passwordSignUpOpen())) {
          throw badRequest(SIGN_UP_CLOSED)
        }
        if (await usernameTaken(input.username)) {
          throw badRequest("That username is taken.")
        }
        const passwordHash = await hashPassword(input.password)
        const created = await db.transaction(async (tx) => {
          const { empty } = await lockUsers(tx)
          if (empty) {
            throw badRequest(
              "Create the admin account on the setup page first.",
            )
          }
          const groupIds = inviteId ? await inviteGroupIds(tx, inviteId) : []
          if (inviteId && !(await consumeInvite(tx, inviteId))) {
            throw badRequest(INVITE_GONE)
          }
          if (!inviteId && !(await passwordSignUpOpen())) {
            throw badRequest(SIGN_UP_CLOSED)
          }
          if (await usernameTaken(input.username, tx)) {
            throw badRequest("That username is taken.")
          }
          const row = await insertUser(tx, {
            username: input.username,
            role: "user",
            passwordHash,
          })
          await setMemberships(tx, row.id, "manual", groupIds)
          return row
        })
        forgetGroups()
        await signIn(context.hono, created.id)
        return userOf(created)
      }),

    linkOidc: pub.auth.password.linkOidc
      .use(limited(LIMITS.passwordSignIn))
      .handler(async ({ context, input }) => {
        await requirePasswords()
        const pending = await readPendingLink(context.hono)
        if (!pending) throw badRequest(PENDING_GONE)
        const provider = await activeOidc()
        if (!provider) throw badRequest("Single sign-on is turned off.")
        const row = await findUserByUsername(input.username)
        const ok = await verifyPasswordOrDummy(
          input.password,
          row?.passwordHash ?? null,
        )
        if (!row || !ok) throw badRequest(BAD_CREDENTIALS)
        requireActiveAccount(row)
        const consumed = await takePendingLink(context.hono)
        if (!consumed) throw badRequest(PENDING_GONE)
        await linkOidcAccount(row.id, consumed.identity, {
          syncProfile: provider.settings.syncProfile,
        }).catch(oidcFailure)
        const [fresh] = await db.select().from(user).where(eq(user.id, row.id))
        if (!fresh) throw badRequest("This account no longer exists.")
        await signIn(context.hono, fresh.id)
        log.info(
          `Linked a pending OIDC sign-in to ${fresh.username} via password`,
        )
        return { user: await userOf(fresh), redirect: consumed.redirect }
      }),
  },

  recovery: {
    check: pub.auth.recovery.check
      .use(limited(LIMITS.recovery))
      .handler(async ({ input }) => {
        const found = await findRecoveryLink(input.token)
        if (!found) throw notFound(RECOVERY_GONE)
        requireActiveAccount(found.user)
        const [passwords, passkeys] = await Promise.all([
          passwordsEnabled(),
          passkeysEnabled(),
        ])
        return {
          username: found.user.username,
          displayName: found.displayName,
          expiresAt: found.expiresAt,
          passwords,
          passkeys,
        }
      }),

    passkeyOptions: pub.auth.recovery.passkeyOptions
      .use(limited(LIMITS.recovery))
      .handler(async ({ input }) => {
        await requirePasskeys()
        const found = await findRecoveryLink(input.token)
        if (!found) throw notFound(RECOVERY_GONE)
        requireActiveAccount(found.user)
        return beginRecoveryRegister({
          userId: found.user.id,
          username: found.user.username,
          recoveryLinkId: found.id,
        })
      }),

    complete: pub.auth.recovery.complete
      .use(limited(LIMITS.recovery))
      .handler(async ({ context, input }) => {
        if (input.method === "set-password") {
          await requirePasswords()
          const passwordHash = await hashPassword(input.password)
          const updated = await db.transaction(async (tx) => {
            const consumed = await consumeRecoveryLink(tx, input.token)
            if (!consumed) throw badRequest(RECOVERY_GONE)
            const [existing] = await tx
              .select()
              .from(user)
              .where(eq(user.id, consumed.userId))
              .for("update")
            if (!existing) throw badRequest(RECOVERY_GONE)
            requireActiveAccount(existing)
            const [row] = await tx
              .update(user)
              .set({ passwordHash })
              .where(eq(user.id, existing.id))
              .returning()
            if (!row) throw badRequest(RECOVERY_GONE)
            await deleteUserSessions(existing.id, undefined, tx)
            return row
          })
          await signIn(context.hono, updated.id)
          log.info(`Recovered ${updated.username} with a new password`)
          return userOf(updated)
        }

        await requirePasskeys()
        const verified = await finishRegistration(
          "passkey-recovery",
          input.challengeId,
          input.response,
        ).catch(passkeyFailure)
        const payload = RecoveryPasskeyPayload.safeParse(verified.payload)
        if (!payload.success) {
          throw badRequest("The recovery request is invalid.")
        }
        const updated = await db.transaction(async (tx) => {
          const consumed = await consumeRecoveryLink(tx, input.token)
          if (
            !consumed ||
            consumed.id !== payload.data.recoveryLinkId ||
            consumed.userId !== payload.data.userId
          ) {
            throw badRequest(RECOVERY_GONE)
          }
          const [existing] = await tx
            .select()
            .from(user)
            .where(eq(user.id, consumed.userId))
            .for("update")
          if (!existing) throw badRequest(RECOVERY_GONE)
          requireActiveAccount(existing)
          await storePasskey(tx, {
            userId: existing.id,
            verified,
            name: input.name || null,
            usedNow: true,
          })
          return existing
        })
        await signIn(context.hono, updated.id)
        log.info(`Recovered ${updated.username} with a new passkey`)
        return userOf(updated)
      }),
  },

  invite: {
    check: pub.auth.invite.check.handler(async ({ input }) => {
      const [passwords, passkeys, provider] = await Promise.all([
        passwordsEnabled(),
        passkeysEnabled(),
        activeOidc(),
      ])
      if (!passwords && !passkeys && !provider) {
        throw badRequest("Sign-up is turned off on this server.")
      }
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
      const [row] = await db.select().from(user).where(eq(user.id, userId))
      if (!row) throw badRequest("This account no longer exists.")
      requireActiveAccount(row)
      await signIn(context.hono, userId)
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
          if (input.inviteToken) {
            const row = await findInvite(input.inviteToken)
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

    password: pub.auth.app.password
      .use(limited(LIMITS.passwordSignIn))
      .handler(async ({ input }) => {
        await requirePasswords()
        const row = await findUserByUsername(input.username)
        const ok = await verifyPasswordOrDummy(
          input.password,
          row?.passwordHash ?? null,
        )
        if (!row || !ok) throw badRequest(BAD_CREDENTIALS)
        requireActiveAccount(row)
        const token = await createSession(row.id, {
          platform: input.platform,
          name: input.name,
        })
        return { token, user: await userOf(row) }
      }),
  },

  device: {
    start: pub.auth.device.start
      .use(limited(LIMITS.deviceStart))
      .handler(async ({ context, input }) =>
        startDeviceSignIn(
          input,
          connectionOf(context.hono, await networkRules()).address,
        ),
      ),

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
        const profile =
          (result.profileId
            ? await findProfile(row.id, result.profileId)
            : null) ?? (await primaryProfileOf(row.id))
        // Only the primary profile signs in for the whole account.
        const scope = profile.isPrimary ? result.scope : "device"
        const pinnedProfileId = result.pin ? profile.id : null
        const token = await createSession(row.id, result.device, {
          scope,
          pinnedProfileId,
          profileId: profile.id,
        })
        const user = await userOf(row, { profile, scope, pinnedProfileId })
        // A browser keeps the session in its HttpOnly cookie, out of reach
        // of the page's scripts, so it gets no token.
        const web = result.device.platform === "web"
        if (web) setSessionCookie(context.hono, token)
        return {
          status: "approved" as const,
          token: web ? "" : token,
          user,
          scope,
          pinnedProfileId,
          activeProfile: user.activeProfile,
        }
      }),

    get: authed.auth.device.get.handler(async ({ input }) => {
      const request = await findDeviceRequest(input.userCode)
      if (!request) throw notFound(DEVICE_GONE)
      return request
    }),

    approve: authed.auth.device.approve.handler(async ({ context, input }) => {
      // The device gets a session of its own, which may do all the account
      // may, so only a request acting for the whole account approves one.
      requireWholeAccount(context.user)
      const request = await findDeviceRequest(input.userCode)
      if (!request) throw notFound(DEVICE_GONE)
      const profile = input.profileId
        ? await findProfile(context.user.id, input.profileId)
        : await primaryProfileOf(context.user.id)
      if (!profile)
        throw notFound("That profile doesn't exist on this account.")
      // Another profile watches and stays put unless told otherwise; a TV
      // or a browser only watches unless told otherwise.
      const watchOnly = DEVICE_SCOPE_PLATFORMS.includes(request.platform)
      const scope = profile.isPrimary
        ? (input.scope ?? (watchOnly ? "device" : "full"))
        : "device"
      const approved = await approveDeviceRequest(input.userCode, {
        userId: context.user.id,
        profileId: profile.id,
        pin: input.pin ?? !profile.isPrimary,
        scope,
      })
      if (!approved) throw notFound(DEVICE_GONE)
    }),
  },
}
