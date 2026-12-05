import {
  grantsPermissions,
  holdsPermission,
  type Permission,
  type User,
} from "@matinee/contracts"
import {
  oidcAccount,
  passkey,
  profile,
  type ProfileRow,
  user,
  type UserRow,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, desc, eq } from "drizzle-orm"

import { forgetGroups } from "../access/groups"
import { type Viewer, viewerUser } from "../access/viewer"
import {
  createApiToken,
  getApiToken,
  listApiTokens,
  revokeApiToken,
  rotateApiToken,
  updateApiToken,
} from "../auth/api-tokens"
import {
  AvatarError,
  followProviderAvatar,
  removeAvatar,
  uploadAvatar,
} from "../auth/avatars"
import { unlinkOidcAccount } from "../auth/oidc-accounts"
import { activeOidc, sameIssuer } from "../auth/oidc-settings"
import { passkeysEnabled } from "../auth/passkey-settings"
import {
  beginRegister,
  finishRegistration,
  PasskeyError,
  publicPasskey,
  storePasskey,
} from "../auth/passkeys"
import { passwordsEnabled } from "../auth/password-settings"
import { hashPassword, verifyPassword } from "../auth/passwords"
import { findProfile } from "../auth/profiles"
import {
  cleanDeviceName,
  deleteSession,
  deleteUserSessions,
  identifySession,
  listSessions,
  sessionIdOf,
} from "../auth/session"
import { signInMethods } from "../auth/users"
import { db } from "../db"
import {
  authed,
  badRequest,
  notFound,
  requirePasskeys,
  requirePasswords,
  requireWholeAccount,
} from "./base"
import { accountProfiles } from "./viewing-profiles"

const LAST_METHOD =
  "Add another sign-in method before removing your last way to sign in."
const LAST_LINK =
  "Local sign-in is off, so single sign-on is your only way to sign in. Keep it linked."

const TOKEN_GONE = "That API token was already revoked."

/**
 * Refuse `permissions` for an API token when the request came with a
 * token that doesn't hold them all, for another token it makes, changes,
 * or rotates. A session grants any of them.
 */
function requireTokenGrants(
  caller: Viewer,
  permissions: readonly Permission[],
): void {
  const { credential } = caller
  if (
    credential.kind === "apiToken" &&
    !grantsPermissions(credential.permissions, permissions)
  ) {
    throw badRequest("An API token can't grant permissions it doesn't have.")
  }
}

/**
 * Refuse permissions the account doesn't hold for a token it makes or
 * gives more, so a token never sits on a permission waiting for the
 * account to be granted it. What the token already holds stays.
 */
function requireAccountGrants(
  caller: Viewer,
  permissions: readonly Permission[],
  kept: readonly Permission[] = [],
): void {
  const missing = permissions.filter(
    (permission) =>
      !kept.includes(permission) &&
      !holdsPermission(caller.access.permissions, permission),
  )
  if (missing.length === 0) return
  throw badRequest(
    "You can only give an API token permissions your account has.",
  )
}

/**
 * The account as the viewer's client gets it after a change to `row`,
 * with the acting profile read again, since the primary one follows the
 * account's name and picture.
 */
async function changedUser(viewer: Viewer, row: UserRow): Promise<User> {
  const acting = await findProfile(viewer.id, viewer.profile.id)
  return viewerUser(viewer, row, acting ?? viewer.profile)
}

/** The updated user, with avatar failures turned into a message to act on. */
async function avatarChange(
  viewer: Viewer,
  change: () => Promise<ProfileRow | null>,
): Promise<User> {
  const updated = await change().catch((cause: unknown) => {
    if (cause instanceof AvatarError) throw badRequest(cause.message)
    throw cause
  })
  if (!updated) throw notFound("Account not found.")
  const [row] = await db.select().from(user).where(eq(user.id, viewer.id))
  if (!row) throw notFound("Account not found.")
  return changedUser(viewer, row)
}

export const account = {
  profile: {
    update: authed.account.profile.update.handler(
      async ({ context, input }) => {
        const row = await db.transaction(async (tx) => {
          const [current] = await tx
            .update(user)
            .set({
              // Drizzle leaves out keys that are undefined.
              shareFavorites: input.sharing?.favorites,
              shareStats: input.sharing?.stats,
              updatedAt: new Date(),
            })
            .where(eq(user.id, context.user.id))
            .returning()
          if (!current) return null
          if (input.displayName !== undefined) {
            await tx
              .update(profile)
              .set({
                name: input.displayName.trim() || current.username,
              })
              .where(
                and(
                  eq(profile.userId, current.id),
                  eq(profile.isPrimary, true),
                ),
              )
          }
          return current
        })
        if (!row) throw notFound("Account not found.")
        return changedUser(context.user, row)
      },
    ),
  },

  avatar: {
    upload: authed.account.avatar.upload.handler(async ({ context, input }) => {
      const bytes = new Uint8Array(await input.file.arrayBuffer())
      return avatarChange(context.user, () =>
        uploadAvatar(context.user.id, bytes),
      )
    }),

    useProvider: authed.account.avatar.useProvider.handler(({ context }) =>
      avatarChange(context.user, () => followProviderAvatar(context.user.id)),
    ),

    remove: authed.account.avatar.remove.handler(({ context }) =>
      avatarChange(context.user, () => removeAvatar(context.user.id)),
    ),
  },

  playback: {
    setPreferences: authed.account.playback.setPreferences.handler(
      async ({ context, input }) => {
        // The acting profile's: each person keeps their own.
        const [row] = await db
          .update(profile)
          .set({ playbackPreferences: input })
          .where(eq(profile.id, context.user.profile.id))
          .returning()
        if (!row) throw notFound("That profile doesn't exist on this account.")
        return viewerUser(context.user, context.user, row)
      },
    ),
  },

  library: {
    setPreferences: authed.account.library.setPreferences.handler(
      async ({ context, input }) => {
        const [row] = await db
          .update(profile)
          // Drizzle leaves out keys that are undefined.
          .set({ showSpecials: input.showSpecials, updatedAt: new Date() })
          .where(eq(profile.id, context.user.profile.id))
          .returning()
        if (!row) throw notFound("That profile doesn't exist on this account.")
        return viewerUser(context.user, context.user, row)
      },
    ),
  },

  profiles: accountProfiles,

  passkeys: {
    list: authed.account.passkeys.list.handler(async ({ context }) => {
      const rows = await db
        .select()
        .from(passkey)
        .where(eq(passkey.userId, context.user.id))
        .orderBy(desc(passkey.createdAt))
      return rows.map(publicPasskey)
    }),

    registerOptions: authed.account.passkeys.registerOptions.handler(
      async ({ context }) => {
        requireWholeAccount(context.user)
        await requirePasskeys()
        return beginRegister({
          userId: context.user.id,
          username: context.user.username,
        })
      },
    ),

    register: authed.account.passkeys.register.handler(
      async ({ context, input }) => {
        requireWholeAccount(context.user)
        await requirePasskeys()
        const verified = await finishRegistration(
          "passkey-register",
          input.challengeId,
          input.response,
        ).catch((cause: unknown) => {
          if (cause instanceof PasskeyError) throw badRequest(cause.message)
          throw cause
        })
        if (verified.payload.userId !== context.user.id) {
          throw badRequest("This passkey request belongs to another account.")
        }
        const row = await storePasskey(db, {
          userId: context.user.id,
          verified,
          name: input.name || null,
        })
        return publicPasskey(row)
      },
    ),

    rename: authed.account.passkeys.rename.handler(
      async ({ context, input }) => {
        const [row] = await db
          .update(passkey)
          .set({ name: input.name || null })
          .where(
            and(eq(passkey.id, input.id), eq(passkey.userId, context.user.id)),
          )
          .returning()
        if (!row) throw notFound("Passkey not found.")
        return publicPasskey(row)
      },
    ),

    remove: authed.account.passkeys.remove.handler(
      async ({ context, input }) => {
        await db.transaction(async (tx) => {
          // While passkeys are off, they aren't a way to sign in to keep.
          const methods = await signInMethods(context.user.id, tx)
          const total = methods.passwords + methods.passkeys + methods.linked
          if (methods.passkeys > 0 && total <= 1) {
            throw badRequest(LAST_METHOD)
          }
          const deleted = await tx
            .delete(passkey)
            .where(
              and(
                eq(passkey.id, input.id),
                eq(passkey.userId, context.user.id),
              ),
            )
            .returning({ id: passkey.id })
          if (deleted.length === 0) throw notFound("Passkey not found.")
        })
      },
    ),
  },

  password: {
    set: authed.account.password.set.handler(async ({ context, input }) => {
      requireWholeAccount(context.user)
      await requirePasswords()
      const [current] = await db
        .select()
        .from(user)
        .where(eq(user.id, context.user.id))
      if (!current) throw notFound("Account not found.")
      if (current.passwordHash !== null) {
        if (!input.currentPassword) {
          throw badRequest("Enter your current password.")
        }
        const valid = await verifyPassword(
          input.currentPassword,
          current.passwordHash,
        )
        if (!valid) {
          throw badRequest("That current password isn't right.")
        }
      }
      const passwordHash = await hashPassword(input.newPassword)
      const updated = await db.transaction(async (tx) => {
        const [row] = await tx
          .update(user)
          .set({ passwordHash })
          .where(eq(user.id, context.user.id))
          .returning()
        if (!row) throw notFound("Account not found.")
        await deleteUserSessions(context.user.id, sessionIdOf(context.user), tx)
        return row
      })
      return viewerUser(context.user, updated)
    }),

    remove: authed.account.password.remove.handler(async ({ context }) => {
      requireWholeAccount(context.user)
      const updated = await db.transaction(async (tx) => {
        const methods = await signInMethods(context.user.id, tx)
        const total = methods.passwords + methods.passkeys + methods.linked
        if (methods.passwords > 0 && total <= 1) {
          throw badRequest(LAST_METHOD)
        }
        const [row] = await tx
          .update(user)
          .set({ passwordHash: null })
          .where(eq(user.id, context.user.id))
          .returning()
        if (!row) throw notFound("Account not found.")
        return row
      })
      return viewerUser(context.user, updated)
    }),
  },

  oidc: {
    get: authed.account.oidc.get.handler(async ({ context }) => {
      const [row] = await db
        .select()
        .from(oidcAccount)
        .where(eq(oidcAccount.userId, context.user.id))
      if (!row) return null
      const provider = await activeOidc()
      return {
        label: row.label,
        hasPicture: row.picture !== null,
        // As `signInMethods` counts it.
        signsIn:
          provider !== null &&
          sameIssuer(row.issuer, provider.settings.issuerUrl),
        createdAt: row.createdAt,
      }
    }),

    unlink: authed.account.oidc.unlink.handler(async ({ context }) => {
      const localOn = (await passwordsEnabled()) || (await passkeysEnabled())
      await db.transaction(async (tx) => {
        // A link single sign-on doesn't use signs nobody in.
        const methods = await signInMethods(context.user.id, tx)
        const total = methods.passwords + methods.passkeys + methods.linked
        if (methods.linked > 0 && total <= 1) {
          throw badRequest(localOn ? LAST_METHOD : LAST_LINK)
        }
        if (!(await unlinkOidcAccount(context.user.id, tx))) {
          throw notFound("No account is linked.")
        }
      })
      forgetGroups()
    }),
  },

  apiTokens: {
    list: authed.account.apiTokens.list.handler(({ context }) =>
      listApiTokens(context.user.id),
    ),

    create: authed.account.apiTokens.create.handler(({ context, input }) => {
      requireTokenGrants(context.user, input.permissions)
      requireAccountGrants(context.user, input.permissions)
      return createApiToken(context.user.id, input.name, input.permissions)
    }),

    me: authed.account.apiTokens.me.handler(async ({ context }) => {
      const { credential } = context.user
      if (credential.kind !== "apiToken") {
        throw new ORPCError("FORBIDDEN", {
          message: "This request didn't come with an API token.",
        })
      }
      const token = await getApiToken(context.user.id, credential.id)
      if (!token) throw notFound(TOKEN_GONE)
      return token
    }),

    update: authed.account.apiTokens.update.handler(
      async ({ context, input }) => {
        if (input.permissions) {
          requireTokenGrants(context.user, input.permissions)
          const current = await getApiToken(context.user.id, input.id)
          if (!current) throw notFound(TOKEN_GONE)
          requireAccountGrants(
            context.user,
            input.permissions,
            current.permissions,
          )
        }
        const token = await updateApiToken(context.user.id, input.id, input)
        if (!token) throw notFound(TOKEN_GONE)
        return token
      },
    ),

    rotate: authed.account.apiTokens.rotate.handler(
      async ({ context, input }) => {
        // A new secret for a token that holds more would hand that on too.
        const rotated = await rotateApiToken(
          context.user.id,
          input.id,
          (permissions) => requireTokenGrants(context.user, permissions),
        )
        if (!rotated) throw notFound(TOKEN_GONE)
        return rotated
      },
    ),

    revoke: authed.account.apiTokens.revoke.handler(
      async ({ context, input }) => {
        if (!(await revokeApiToken(context.user.id, input.id))) {
          throw notFound(TOKEN_GONE)
        }
      },
    ),
  },

  // An API token has no session of its own, so none is the current one:
  // it may end any of them, and "the others" are all of them.
  sessions: {
    list: authed.account.sessions.list.handler(({ context }) =>
      listSessions(context.user.id, sessionIdOf(context.user)),
    ),

    revoke: authed.account.sessions.revoke.handler(
      async ({ context, input }) => {
        if (input.id === sessionIdOf(context.user)) {
          throw badRequest("Sign out to end the session you're using.")
        }
        if (!(await deleteSession(context.user.id, input.id))) {
          throw notFound("That session already ended.")
        }
      },
    ),

    revokeOthers: authed.account.sessions.revokeOthers.handler(
      async ({ context }) => ({
        revoked: await deleteUserSessions(
          context.user.id,
          sessionIdOf(context.user),
        ),
      }),
    ),

    identify: authed.account.sessions.identify.handler(
      async ({ context, input }) => {
        // The contract's minimum counts characters this takes out, like a
        // zero-width space, and a name of only those is no name.
        const name = cleanDeviceName(input.name)
        if (!name) throw badRequest("Enter a name.")
        // An API token goes by the name its owner gave it.
        const sessionId = sessionIdOf(context.user)
        if (!sessionId || name === context.user.clientName) return
        await identifySession(sessionId, name)
      },
    ),
  },
}
