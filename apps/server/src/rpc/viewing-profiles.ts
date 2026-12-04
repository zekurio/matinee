import type { ViewerProfile } from "@matinee/contracts"
import { profile, user } from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { eq } from "drizzle-orm"

import { accessOf } from "../access/groups"
import { actsForWholeAccount, can, type Viewer } from "../access/viewer"
import {
  AvatarError,
  removeAvatar,
  removeProfileAvatar,
  uploadAvatar,
  uploadProfileAvatar,
} from "../auth/avatars"
import { verifyPassword } from "../auth/passwords"
import {
  clearProfilePin,
  createProfile,
  PROFILE_GONE,
  ProfileError,
  removeProfile,
  setProfilePin,
  updateProfile,
} from "../auth/profile-manage"
import {
  afterPinAttempt,
  findProfile,
  listProfileRows,
  lockProfiles,
  pinWait,
  primaryProfileOf,
  toViewerProfile,
  unlockedProfileIds,
  unlockProfile,
} from "../auth/profiles"
import { sessionIdOf } from "../auth/session"
import { db } from "../db"
import { LIMITS } from "../rate-limit"
import {
  authed,
  badRequest,
  limited,
  notFound,
  requireWholeAccount,
  tooManyRequests,
} from "./base"

/*
 * Viewing profiles: the account's own in `account.profiles`, and any
 * account's for an admin in `admin.users.profiles`. Changing them takes a
 * request that acts for the whole account; picking one is a header on
 * each request, and opening one with a PIN is `unlock`.
 */

const WRONG_PIN = "That PIN isn't right."
const PIN_LOCKED = "Too many wrong PINs. Wait a while and try again."
const PINNED_ELSEWHERE = "This device stays on its own profile."

/** `change`, with a profile rule it broke as a message to act on. */
async function profileChange<T>(change: () => Promise<T>): Promise<T> {
  return change().catch((cause: unknown) => {
    if (cause instanceof ProfileError) throw badRequest(cause.message)
    if (cause instanceof AvatarError) throw badRequest(cause.message)
    throw cause
  })
}

/** The profile the session pinned, or the token is bound to, if any. */
function pinnedOf(viewer: Viewer): string | null {
  const { credential } = viewer
  return credential.kind === "session"
    ? credential.pinnedProfileId
    : credential.profileId
}

/** The profile as this request's session sees it, open or not. */
async function shown(
  viewer: Viewer,
  row: typeof profile.$inferSelect,
): Promise<ViewerProfile> {
  const sessionId = sessionIdOf(viewer)
  const open =
    row.pinHash === null ||
    !sessionId ||
    (await unlockedProfileIds(sessionId)).has(row.id)
  return toViewerProfile(row, open)
}

/** The account's profiles as an admin sees them: none counts as open. */
async function adminList(userId: string): Promise<ViewerProfile[]> {
  const rows = await listProfileRows(userId)
  return rows.map((row) => toViewerProfile(row, false))
}

/**
 * The account an admin manages the profiles of, with how many it may
 * add. Only an admin manages an admin's, as for the rest of an account.
 */
async function managedAccount(
  viewer: Viewer,
  userId: string,
): Promise<{ maxProfiles: number }> {
  const [row] = await db.select().from(user).where(eq(user.id, userId))
  if (!row) throw notFound("Account not found.")
  if (row.role === "admin" && row.id !== viewer.id && !can(viewer, "all")) {
    throw new ORPCError("FORBIDDEN", {
      message: `${row.username} is an admin, and only an admin changes an admin's account.`,
    })
  }
  return { maxProfiles: (await accessOf(row)).maxProfiles }
}

export const accountProfiles = {
  list: authed.account.profiles.list.handler(async ({ context }) => {
    const viewer = context.user
    const pinned = pinnedOf(viewer)
    const rows = pinned ? [viewer.profile] : await listProfileRows(viewer.id)
    const sessionId = sessionIdOf(viewer)
    const open = sessionId ? await unlockedProfileIds(sessionId) : null
    return {
      profiles: rows.map((row) =>
        toViewerProfile(
          row,
          row.pinHash === null || open === null || open.has(row.id),
        ),
      ),
      activeProfileId: viewer.profile.id,
      pinnedProfileId: pinned,
      maxProfiles: viewer.accountAccess.maxProfiles,
      canManage: actsForWholeAccount(viewer) && can(viewer, "account.update"),
    }
  }),

  create: authed.account.profiles.create.handler(async ({ context, input }) => {
    requireWholeAccount(context.user)
    const row = await profileChange(() =>
      createProfile(
        context.user.id,
        input,
        context.user.accountAccess.maxProfiles,
      ),
    )
    return shown(context.user, row)
  }),

  update: authed.account.profiles.update.handler(async ({ context, input }) => {
    requireWholeAccount(context.user)
    const row = await profileChange(() => updateProfile(context.user.id, input))
    return shown(context.user, row)
  }),

  remove: authed.account.profiles.remove.handler(async ({ context, input }) => {
    requireWholeAccount(context.user)
    await profileChange(() => removeProfile(context.user.id, input.id))
  }),

  setPin: authed.account.profiles.setPin.handler(async ({ context, input }) => {
    requireWholeAccount(context.user)
    const row = await profileChange(() =>
      setProfilePin(
        context.user.id,
        input.id,
        input.pin,
        sessionIdOf(context.user),
      ),
    )
    return shown(context.user, row)
  }),

  clearPin: authed.account.profiles.clearPin.handler(
    async ({ context, input }) => {
      requireWholeAccount(context.user)
      const row = await profileChange(() =>
        clearProfilePin(context.user.id, input.id),
      )
      return shown(context.user, row)
    },
  ),

  unlock: authed.account.profiles.unlock
    .use(limited(LIMITS.profilePin))
    .handler(async ({ context, input }) => {
      const viewer = context.user
      const sessionId = sessionIdOf(viewer)
      if (!sessionId) {
        throw badRequest("An API token acts as its profile without a PIN.")
      }
      const pinned = pinnedOf(viewer)
      if (pinned && pinned !== input.id) {
        throw new ORPCError("FORBIDDEN", { message: PINNED_ELSEWHERE })
      }
      // The row stays locked while the PIN is checked, so two guesses at
      // once both count.
      const result = await db.transaction(async (tx) => {
        const row = await findProfile(viewer.id, input.id, tx)
        if (!row) throw notFound(PROFILE_GONE)
        if (row.pinHash === null) return { row, ok: true, wait: 0 }
        const [locked] = await tx
          .select()
          .from(profile)
          .where(eq(profile.id, row.id))
          .for("update")
        if (!locked?.pinHash) return { row, ok: true, wait: 0 }
        const now = new Date()
        const wait = pinWait(locked, now)
        if (wait > 0) return { row: locked, ok: false, wait }
        const ok = await verifyPassword(input.pin, locked.pinHash)
        const [updated] = await tx
          .update(profile)
          .set(afterPinAttempt(locked, ok, now))
          .where(eq(profile.id, locked.id))
          .returning()
        const after = updated ?? locked
        return { row: after, ok, wait: pinWait(after, now) }
      })
      if (!result.ok) {
        if (result.wait > 0) {
          throw tooManyRequests(PIN_LOCKED, result.wait)
        }
        throw badRequest(WRONG_PIN)
      }
      await unlockProfile(sessionId, result.row.id)
      return toViewerProfile(result.row, true)
    }),

  lock: authed.account.profiles.lock.handler(async ({ context, input }) => {
    const sessionId = sessionIdOf(context.user)
    if (!sessionId) return
    await lockProfiles(sessionId, input.id)
  }),

  avatar: {
    upload: authed.account.profiles.avatar.upload.handler(
      async ({ context, input }) => {
        requireWholeAccount(context.user)
        const bytes = new Uint8Array(await input.file.arrayBuffer())
        const target = await findProfile(context.user.id, input.id)
        if (!target) throw notFound(PROFILE_GONE)
        // The primary profile shows the account's picture.
        if (target.isPrimary) {
          await profileChange(() => uploadAvatar(context.user.id, bytes))
          return shown(context.user, await primaryProfileOf(context.user.id))
        }
        const row = await profileChange(() =>
          uploadProfileAvatar(context.user.id, target.id, bytes),
        )
        if (!row) throw notFound(PROFILE_GONE)
        return shown(context.user, row)
      },
    ),

    remove: authed.account.profiles.avatar.remove.handler(
      async ({ context, input }) => {
        requireWholeAccount(context.user)
        const target = await findProfile(context.user.id, input.id)
        if (!target) throw notFound(PROFILE_GONE)
        if (target.isPrimary) {
          await profileChange(() => removeAvatar(context.user.id))
          return shown(context.user, await primaryProfileOf(context.user.id))
        }
        const row = await profileChange(() =>
          removeProfileAvatar(context.user.id, target.id),
        )
        if (!row) throw notFound(PROFILE_GONE)
        return shown(context.user, row)
      },
    ),
  },
}

export const adminProfiles = {
  list: authed.admin.users.profiles.list.handler(({ input }) =>
    adminList(input.id),
  ),

  create: authed.admin.users.profiles.create.handler(
    async ({ context, input }) => {
      const { maxProfiles } = await managedAccount(context.user, input.userId)
      const row = await profileChange(() =>
        createProfile(input.userId, input, maxProfiles),
      )
      return toViewerProfile(row, false)
    },
  ),

  update: authed.admin.users.profiles.update.handler(
    async ({ context, input }) => {
      await managedAccount(context.user, input.userId)
      const row = await profileChange(() => updateProfile(input.userId, input))
      return toViewerProfile(row, false)
    },
  ),

  remove: authed.admin.users.profiles.remove.handler(
    async ({ context, input }) => {
      await managedAccount(context.user, input.userId)
      await profileChange(() => removeProfile(input.userId, input.id))
    },
  ),

  clearPin: authed.admin.users.profiles.clearPin.handler(
    async ({ context, input }) => {
      await managedAccount(context.user, input.userId)
      const row = await profileChange(() =>
        clearProfilePin(input.userId, input.id),
      )
      return toViewerProfile(row, false)
    },
  ),
}
