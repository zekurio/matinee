import {
  type AdminUser,
  heldPermissions,
  type Permission,
  permissionsOf,
} from "@matinee/contracts"
import {
  accessGroup,
  apiToken,
  invite,
  oidcAccount,
  passkey,
  profile,
  type ProfileRow,
  session,
  user,
  type UserRow,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, asc, count, eq, inArray, max, sql } from "drizzle-orm"

import {
  accessIn,
  type AccessState,
  describeAccess,
  forgetGroups,
  groupPermissionsIn,
  manualGroupIdsIn,
  overrideOf,
  providerGroupIdsIn,
  readAccess,
  setMemberships,
} from "../access/groups"
import { clampAccess, overridePermissions } from "../access/policy"
import { can, type Viewer } from "../access/viewer"
import { revokeUserApiTokens } from "../auth/api-tokens"
import { deleteAvatarFile } from "../auth/avatars"
import { clearProviderAccess, OidcError } from "../auth/oidc-accounts"
import { syncUserOidcAccount } from "../auth/oidc-refresh"
import { passkeysEnabled } from "../auth/passkey-settings"
import { passwordsEnabled } from "../auth/password-settings"
import { hashPassword } from "../auth/passwords"
import { limitsOf } from "../auth/profiles"
import { createRecoveryLink } from "../auth/recovery"
import {
  deleteUserSessions,
  presenceOf,
  publicUser,
  sessionIdOf,
  signOut,
} from "../auth/session"
import { isAccountActive } from "../auth/status"
import {
  insertUser,
  lockUsers,
  otherAdminCanSignIn,
  signInMethods,
  type Tx,
  usernameTaken,
} from "../auth/users"
import { db } from "../db"
import { log } from "../log"
import { authed, badRequest, forbidden, notFound, requireOwn } from "./base"
import { adminProfiles } from "./viewing-profiles"

const USER_GONE = "That user no longer exists. Reload the list."

/** The accounts as `viewerId`'s list shows them. */
async function toAdminUsers(
  rows: UserRow[],
  viewerId: string,
): Promise<AdminUser[]> {
  if (rows.length === 0) return []
  const ids = rows.map((row) => row.id)
  const [passkeys, accounts, sessions, tokens, access, primaries] =
    await Promise.all([
      db
        .select({ userId: passkey.userId, n: count() })
        .from(passkey)
        .where(inArray(passkey.userId, ids))
        .groupBy(passkey.userId),
      db
        .select({ userId: oidcAccount.userId, syncedAt: oidcAccount.syncedAt })
        .from(oidcAccount)
        .where(inArray(oidcAccount.userId, ids)),
      db
        .select({
          userId: session.userId,
          lastSeenAt: max(session.lastSeenAt),
          live: sql<number>`count(*) filter (where ${session.expiresAt} > now())`.mapWith(
            Number,
          ),
        })
        .from(session)
        .where(inArray(session.userId, ids))
        .groupBy(session.userId),
      db
        .select({ userId: apiToken.userId, n: count() })
        .from(apiToken)
        .where(inArray(apiToken.userId, ids))
        .groupBy(apiToken.userId),
      describeAccess(rows),
      db
        .select()
        .from(profile)
        .where(and(inArray(profile.userId, ids), eq(profile.isPrimary, true))),
    ])
  const primary = new Map<string, ProfileRow>(
    primaries.map((row) => [row.userId, row]),
  )
  const passkeyCount = new Map(passkeys.map((row) => [row.userId, row.n]))
  const linked = new Map(accounts.map((row) => [row.userId, row]))
  const activity = new Map(sessions.map((row) => [row.userId, row]))
  const tokenCount = new Map(tokens.map((row) => [row.userId, row.n]))
  return rows.flatMap((row) => {
    const described = access.get(row.id)
    const own = primary.get(row.id)
    if (!described || !own) return []
    return [
      {
        ...publicUser(
          row,
          heldPermissions(
            row.role === "admin" ? ["all"] : permissionsOf(described.effective),
          ),
          {
            profile: own,
            unlocked: false,
            scope: "full",
            pinnedProfileId: null,
          },
        ),
        createdAt: row.createdAt,
        disabledAt: row.disabledAt,
        expiresAt: row.expiresAt,
        lastSeenAt: activity.get(row.id)?.lastSeenAt ?? null,
        presence: presenceOf(
          activity.get(row.id)?.lastSeenAt ?? null,
          row.id === viewerId,
        ),
        passkeys: passkeyCount.get(row.id) ?? 0,
        oidcLinked: linked.has(row.id),
        sessions: activity.get(row.id)?.live ?? 0,
        apiTokens: tokenCount.get(row.id) ?? 0,
        claimsSyncedAt: linked.get(row.id)?.syncedAt ?? null,
        access: described,
      },
    ]
  })
}

async function toAdminUser(row: UserRow, viewerId: string): Promise<AdminUser> {
  const [entry] = await toAdminUsers([row], viewerId)
  if (!entry) throw new Error("Could not load the user.")
  return entry
}

/**
 * Lock the users table, then read the caller again: a demotion, or a
 * change to its groups, may have committed while this request waited for
 * the lock. The viewer it returns is the caller as the transaction sees
 * it, with the request's credential, so a token's narrowing still holds.
 * Every check inside the transaction judges with it, not `context.user`.
 */
async function lockAsHolder(
  tx: Tx,
  caller: Viewer,
  permission: Permission,
): Promise<{ actor: Viewer; state: AccessState }> {
  await lockUsers(tx)
  const [row] = await tx.select().from(user).where(eq(user.id, caller.id))
  // Through the transaction: see `readAccess`.
  const state = await readAccess(tx)
  if (!row) throw forbidden(permission)
  const fresh = accessIn(state, row)
  const actor: Viewer = {
    ...caller,
    ...row,
    accountAccess: fresh,
    access: clampAccess(
      fresh,
      limitsOf(caller.profile),
      caller.profile.isPrimary,
    ),
  }
  if (!can(actor, permission)) throw forbidden(permission)
  return { actor, state }
}

/**
 * The user, locked against other changes for the rest of the transaction,
 * with the caller and the groups as the transaction sees them.
 */
async function lockedUser(
  tx: Tx,
  id: string,
  caller: Viewer,
  permission: Permission,
): Promise<{ target: UserRow; actor: Viewer; state: AccessState }> {
  const { actor, state } = await lockAsHolder(tx, caller, permission)
  const [target] = await tx.select().from(user).where(eq(user.id, id))
  if (!target) throw notFound(USER_GONE)
  return { target, actor, state }
}

/**
 * Refuse a change to an admin's account by anyone who isn't one, so
 * nobody a group let manage accounts signs out, strips, or deletes an
 * admin. Only the role holds `all`, so the role says who is one. Among
 * everyone else `requireOwn` is the limit: an account's permissions move
 * only by the hand of someone who holds them. Their own account is
 * theirs.
 */
function requirePeer(actor: Viewer, target: UserRow): void {
  if (target.id === actor.id || can(actor, "all")) return
  if (target.role !== "admin") return
  throw new ORPCError("FORBIDDEN", {
    message: `${target.username} is an admin, and only an admin changes an admin's account.`,
  })
}

/** What is in one list and not the other. */
function changed<T>(before: readonly T[], after: readonly T[]): T[] {
  return [
    ...before.filter((entry) => !after.includes(entry)),
    ...after.filter((entry) => !before.includes(entry)),
  ]
}

/** Why the admin can't demote, disable, or delete `target`, the last admin left. */
function lastAdminMessage(
  target: UserRow,
  actorId: string,
  action: "demote" | "delete" | "disable",
): string {
  const fix = "Make someone who can sign in an admin"
  if (target.id !== actorId) {
    return `${target.username} is the only admin who can sign in. ${fix} first.`
  }
  if (action === "demote") {
    return `You're the only admin who can sign in. ${fix} before you step down.`
  }
  if (action === "disable") {
    return `You're the only admin who can sign in. ${fix} before you disable your account.`
  }
  return `You're the only admin who can sign in. ${fix} before you delete your account.`
}

export const adminUsers = {
  profiles: adminProfiles,

  list: authed.admin.users.list.handler(async ({ context }) =>
    toAdminUsers(
      await db.select().from(user).orderBy(asc(user.createdAt)),
      context.user.id,
    ),
  ),

  create: authed.admin.users.create.handler(async ({ context, input }) => {
    if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) {
      throw badRequest("Choose an expiration date in the future.")
    }
    if (input.createRecoveryLink) {
      const [passwords, passkeys] = await Promise.all([
        passwordsEnabled(),
        passkeysEnabled(),
      ])
      if (!passwords && !passkeys) {
        throw badRequest(
          "Turn on passwords or passkeys before creating a recovery link.",
        )
      }
    }
    const passwordHash = input.password
      ? await hashPassword(input.password)
      : null
    const { created, recoveryLink } = await db.transaction(async (tx) => {
      const { actor, state } = await lockAsHolder(
        tx,
        context.user,
        "adminUser.update",
      )
      if (await usernameTaken(input.username, tx)) {
        throw badRequest("That username is taken.")
      }
      const groups =
        input.groupIds.length > 0
          ? await tx
              .select({ id: accessGroup.id })
              .from(accessGroup)
              .where(
                and(
                  inArray(accessGroup.id, input.groupIds),
                  eq(accessGroup.everyone, false),
                ),
              )
          : []
      const groupIds = groups.map((group) => group.id)
      requireOwn(actor, groupPermissionsIn(state, groupIds))
      const row = await insertUser(tx, {
        username: input.username,
        displayName: input.displayName || null,
        role: "user",
        passwordHash,
        expiresAt: input.expiresAt ?? null,
      })
      if (groupIds.length > 0) {
        await setMemberships(tx, row.id, "manual", groupIds)
      }
      const link = input.createRecoveryLink
        ? await createRecoveryLink({ userId: row.id, createdBy: actor.id }, tx)
        : null
      return { created: row, recoveryLink: link }
    })
    forgetGroups()
    log.info(`${context.user.username} created user ${created.username}`)
    return {
      user: await toAdminUser(created, context.user.id),
      recoveryLink,
    }
  }),

  setStatus: authed.admin.users.setStatus.handler(
    async ({ context, input }) => {
      const { updated, becomingInactive } = await db.transaction(async (tx) => {
        const { target, actor } = await lockedUser(
          tx,
          input.id,
          context.user,
          "adminUser.update",
        )
        requirePeer(actor, target)
        const now = new Date()
        const nextDisabledAt = input.disabled
          ? (target.disabledAt ?? now)
          : null
        const nextExpiresAt =
          input.expiresAt === undefined ? target.expiresAt : input.expiresAt
        const inactive =
          nextDisabledAt !== null ||
          (nextExpiresAt !== null && nextExpiresAt.getTime() <= now.getTime())
        if (
          target.role === "admin" &&
          inactive &&
          !(await otherAdminCanSignIn(tx, target.id))
        ) {
          throw badRequest(lastAdminMessage(target, context.user.id, "disable"))
        }
        const [row] = await tx
          .update(user)
          .set({
            disabledAt: nextDisabledAt,
            expiresAt: nextExpiresAt,
            updatedAt: now,
          })
          .where(eq(user.id, target.id))
          .returning()
        if (!row) throw notFound(USER_GONE)
        if (inactive) {
          await deleteUserSessions(target.id, undefined, tx)
        }
        return { updated: row, becomingInactive: inactive }
      })
      log.info(
        `${context.user.username} ${updated.disabledAt ? "disabled" : "enabled"} ${updated.username}`,
      )
      if (becomingInactive && updated.id === context.user.id) {
        await signOut(context.hono)
      }
      return toAdminUser(updated, context.user.id)
    },
  ),

  createRecoveryLink: authed.admin.users.createRecoveryLink.handler(
    async ({ context, input }) => {
      const [passwords, passkeys] = await Promise.all([
        passwordsEnabled(),
        passkeysEnabled(),
      ])
      if (!passwords && !passkeys) {
        throw badRequest(
          "Turn on passwords or passkeys before creating a recovery link.",
        )
      }
      const { target, link } = await db.transaction(async (tx) => {
        const { target, actor, state } = await lockedUser(
          tx,
          input.id,
          context.user,
          "adminUser.update",
        )
        requirePeer(actor, target)
        requireOwn(actor, accessIn(state, target).permissions)
        if (!isAccountActive(target)) {
          throw badRequest(
            "Enable this account before creating a recovery link.",
          )
        }
        const created = await createRecoveryLink(
          { userId: target.id, createdBy: actor.id },
          tx,
        )
        return { target, link: created }
      })
      log.info(
        `${context.user.username} created a recovery link for ${target.username}`,
      )
      return link
    },
  ),

  setRole: authed.admin.users.setRole.handler(async ({ context, input }) => {
    const row = await db.transaction(async (tx) => {
      const { target } = await lockedUser(tx, input.id, context.user, "all")
      if (target.role === input.role) return target
      if (
        target.role === "admin" &&
        !(await otherAdminCanSignIn(tx, target.id))
      ) {
        throw badRequest(lastAdminMessage(target, context.user.id, "demote"))
      }
      if (target.role === "admin") {
        await tx.delete(invite).where(eq(invite.createdBy, target.id))
      }
      // Sessions stay. Every request reads the role again, so the change
      // applies to the user's next one.
      const [updated] = await tx
        .update(user)
        .set({ role: input.role, updatedAt: new Date() })
        .where(eq(user.id, target.id))
        .returning()
      if (!updated) throw notFound(USER_GONE)
      return updated
    })
    log.info(
      `${context.user.username} set ${row.username}'s role to ${row.role}`,
    )
    return toAdminUser(row, context.user.id)
  }),

  setAccess: authed.admin.users.setAccess.handler(
    async ({ context, input }) => {
      // The fields the form left out drop out of the stored override too.
      const override = overrideOf({ accessOverride: input.override })
      const row = await db.transaction(async (tx) => {
        const { target, actor, state } = await lockedUser(
          tx,
          input.id,
          context.user,
          "adminUser.update",
        )
        requirePeer(actor, target)
        // Moving the account between groups moves what they grant, and so
        // does what the override grants and holds back.
        const before = overridePermissions(overrideOf(target))
        const after = overridePermissions(override)
        requireOwn(actor, [
          ...groupPermissionsIn(
            state,
            changed(manualGroupIdsIn(state, target.id), input.groupIds),
          ),
          ...changed(before.allow, after.allow),
          ...changed(before.deny, after.deny),
        ])
        await setMemberships(tx, target.id, "manual", input.groupIds)
        const [updated] = await tx
          .update(user)
          .set({
            accessOverride: Object.keys(override).length > 0 ? override : null,
            accessOverrideSource: "manual",
            updatedAt: new Date(),
          })
          .where(eq(user.id, target.id))
          .returning()
        if (!updated) throw notFound(USER_GONE)
        return updated
      })
      forgetGroups()
      log.info(`${context.user.username} changed ${row.username}'s access`)
      return toAdminUser(row, context.user.id)
    },
  ),

  remove: authed.admin.users.remove.handler(async ({ context, input }) => {
    // Sessions, passkeys, linked accounts, and watch progress go with the
    // user through their foreign keys.
    const removed = await db.transaction(async (tx) => {
      const { target, actor } = await lockedUser(
        tx,
        input.id,
        context.user,
        "adminUser.delete",
      )
      requirePeer(actor, target)
      if (
        target.role === "admin" &&
        !(await otherAdminCanSignIn(tx, target.id))
      ) {
        throw badRequest(lastAdminMessage(target, context.user.id, "delete"))
      }
      // Its profiles go with it; their pictures are files of their own.
      const pictures = await tx
        .select({ avatarId: profile.avatarId })
        .from(profile)
        .where(and(eq(profile.userId, target.id), eq(profile.isPrimary, false)))
      await tx.delete(user).where(eq(user.id, target.id))
      return { ...target, pictures }
    })
    // Its memberships went with it.
    forgetGroups()
    log.info(`${context.user.username} deleted ${removed.username}`)
    await deleteAvatarFile(removed.avatarId)
    for (const picture of removed.pictures) {
      await deleteAvatarFile(picture.avatarId)
    }
    if (removed.id === context.user.id) await signOut(context.hono)
  }),

  signOut: authed.admin.users.signOut.handler(async ({ context, input }) => {
    const { target, ended } = await db.transaction(async (tx) => {
      const locked = await lockedUser(
        tx,
        input.id,
        context.user,
        "adminSession.delete",
      )
      requirePeer(locked.actor, locked.target)
      const self = locked.target.id === context.user.id
      return {
        target: locked.target,
        ended: await deleteUserSessions(
          locked.target.id,
          // An API token has no session to keep.
          self ? sessionIdOf(context.user) : undefined,
          tx,
        ),
      }
    })
    log.info(
      `${context.user.username} signed ${target.username} out of ${ended} sessions`,
    )
    return { ended }
  }),

  revokeApiTokens: authed.admin.users.revokeApiTokens.handler(
    async ({ context, input }) => {
      const { target, revoked } = await db.transaction(async (tx) => {
        const locked = await lockedUser(
          tx,
          input.id,
          context.user,
          "adminApiToken.delete",
        )
        requirePeer(locked.actor, locked.target)
        return {
          target: locked.target,
          revoked: await revokeUserApiTokens(locked.target.id, tx),
        }
      })
      log.info(
        `${context.user.username} revoked ${revoked} API tokens of ${target.username}`,
      )
      return { revoked }
    },
  ),

  unlinkOidc: authed.admin.users.unlinkOidc.handler(
    async ({ context, input }) => {
      const row = await db.transaction(async (tx) => {
        const { target, actor, state } = await lockedUser(
          tx,
          input.id,
          context.user,
          "adminUser.update",
        )
        requirePeer(actor, target)
        const [linked] = await tx
          .select({ id: oidcAccount.id })
          .from(oidcAccount)
          .where(eq(oidcAccount.userId, target.id))
          .limit(1)
        if (!linked) throw notFound("No account is linked.")
        const providerOverride =
          target.accessOverrideSource === "provider"
            ? overridePermissions(overrideOf(target))
            : { allow: [], deny: [] }
        requireOwn(actor, [
          ...groupPermissionsIn(state, providerGroupIdsIn(state, target.id)),
          ...providerOverride.allow,
          ...providerOverride.deny,
        ])
        const methods = await signInMethods(target.id, tx)
        const total = methods.passwords + methods.passkeys + methods.linked
        if (methods.linked > 0 && total <= 1) {
          const self = target.id === context.user.id
          const localOn =
            (await passwordsEnabled()) || (await passkeysEnabled())
          if (self) {
            throw badRequest(
              localOn
                ? "Add another sign-in method before removing your last way to sign in."
                : "Local sign-in is off, so single sign-on is your only way to sign in. Keep it linked.",
            )
          }
          throw badRequest(
            localOn
              ? "Add a password or passkey before unlinking this account's only way to sign in."
              : "Local sign-in is off, so single sign-on is this account's only way to sign in.",
          )
        }
        await clearProviderAccess(tx, target.id)
        await tx.delete(oidcAccount).where(eq(oidcAccount.userId, target.id))
        const [updated] = await tx
          .select()
          .from(user)
          .where(eq(user.id, target.id))
        if (!updated) throw notFound(USER_GONE)
        return updated
      })
      forgetGroups()
      log.info(
        `${context.user.username} unlinked single sign-on from ${row.username}`,
      )
      return toAdminUser(row, context.user.id)
    },
  ),

  syncOidc: authed.admin.users.syncOidc.handler(async ({ context, input }) => {
    const [target] = await db.select().from(user).where(eq(user.id, input.id))
    if (!target) throw notFound(USER_GONE)
    requirePeer(context.user, target)
    await syncUserOidcAccount(target.id).catch((cause: unknown) => {
      if (cause instanceof OidcError) throw badRequest(cause.message)
      throw cause
    })
    const [updated] = await db.select().from(user).where(eq(user.id, target.id))
    if (!updated) throw notFound(USER_GONE)
    log.info(
      `${context.user.username} synced single sign-on claims for ${updated.username}`,
    )
    return toAdminUser(updated, context.user.id)
  }),
}
