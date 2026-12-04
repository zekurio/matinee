import {
  grantsPermissions,
  heldPermissions,
  type Permission,
  PROFILE_COOKIE,
  PROFILE_HEADER,
  type SessionScope,
  sortPermissions,
  type User,
} from "@matinee/contracts"
import type { ProfileRow, UserRow } from "@matinee/db"
import type { Context } from "hono"
import { getCookie } from "hono/cookie"

import {
  findProfile,
  isProfileUnlocked,
  limitsOf,
  primaryProfileOf,
} from "../auth/profiles"
import {
  type Acting,
  type Credential,
  publicUser,
  readCaller,
  readSession,
  sessionCredential,
  type SessionUser,
} from "../auth/session"
import { ShownError } from "../errors"
import { sessionProfileOf } from "../media/session-profiles"
import { connectionOf } from "../network/connection"
import { networkRules } from "../network/settings"
import { partyShare } from "../party/state"
import { accessOf } from "./groups"
import { loadTmdbCertifications } from "./parental-tmdb"
import { type Access, allowsPermission, clampAccess } from "./policy"

/**
 * The signed-in user with what they may open, acting as one of the
 * account's viewing profiles. Request code that reads libraries, titles,
 * or files takes one, and filters with `visible.ts`. Watch state belongs
 * to `profile`; `id` stays the account's.
 */
export type Viewer = SessionUser & {
  /** What the acting profile may do: the account's, narrowed by the profile. */
  access: Access
  /** What the whole account may do, for limits its profiles share. */
  accountAccess: Access
  /** The viewing profile the request acts as. */
  profile: ProfileRow
  /**
   * The session may act as `profile` now. While it may not, the request
   * only gets as far as the PIN prompt; see `requireSession`.
   */
  profileUnlocked: boolean
  /** The profile's library preference, for the queries that hide specials. */
  showSpecials: boolean
}

/**
 * Why a request may not act as the profile it named: the account has no
 * such profile, or the session stays on another one.
 */
export class ProfileRefused extends ShownError {}

const PINNED_ELSEWHERE = "This device stays on its own profile."
const NO_SUCH_PROFILE = "That profile doesn't exist on this account."

/** What a request that may not act as its profile yet is told. */
export const PROFILE_LOCKED = "Enter this profile's PIN to switch to it."

/**
 * The viewer `user` is as `profile`. Background work passes an unlocked
 * profile of the account it works for.
 */
export async function viewerOf(
  user: SessionUser,
  profile: ProfileRow,
  unlocked = true,
): Promise<Viewer> {
  const accountAccess = await accessOf(user)
  const limits = profile.isPrimary ? null : limitsOf(profile)
  const tmdb = limits?.parental?.maxContentRating
    ? await loadTmdbCertifications()
    : undefined
  return {
    ...user,
    accountAccess,
    access: clampAccess(accountAccess, limits, profile.isPrimary, tmdb),
    profile,
    profileUnlocked: unlocked,
    showSpecials: profile.showSpecials,
  }
}

/**
 * Whether the viewer may do what `permission` covers: the profile holds
 * it, and so does the credential the request came with, a device
 * session's or an API token's. Every check of a permission goes through
 * here, so a credential never does what its account can't, nor what it
 * wasn't given.
 */
export function can(viewer: Viewer, permission: Permission): boolean {
  return allowsPermission(viewer.access, viewer.credential, permission)
}

/**
 * Whether the request acts for the whole account: a full session as its
 * primary profile, or an API token with `all`. Only such a request adds a
 * way to sign in, approves a device, or manages profiles.
 */
export function actsForWholeAccount(
  viewer: Pick<Viewer, "credential"> & {
    profile: Pick<ProfileRow, "isPrimary">
  },
): boolean {
  const { credential } = viewer
  if (credential.kind === "apiToken") {
    return credential.permissions.includes("all")
  }
  return credential.scope === "full" && viewer.profile.isPrimary
}

/**
 * Everything the request may do, as `User.permissions` names it: what
 * its profile holds, less what it holds back, and for a device session
 * only what such a session may.
 */
export function heldBy(
  access: Pick<Access, "permissions" | "withheld">,
  credential: Credential,
): Permission[] {
  const held = heldPermissions(access.permissions).filter(
    (permission) => !access.withheld.includes(permission),
  )
  if (credential.kind !== "session" || !credential.permissions) return held
  const scoped = credential.permissions
  if (held.includes("all")) return sortPermissions(scoped)
  return held.filter((permission) => grantsPermissions(scoped, [permission]))
}

function actingOf(viewer: Viewer): Acting {
  const { credential } = viewer
  return {
    profile: viewer.profile,
    unlocked: viewer.profileUnlocked,
    scope: credential.kind === "session" ? credential.scope : "full",
    pinnedProfileId:
      credential.kind === "session"
        ? credential.pinnedProfileId
        : credential.profileId,
  }
}

/**
 * The account as the request's own client gets it, acting as the
 * viewer's profile. `row` and `profile` are fresher copies after a change.
 */
export function viewerUser(
  viewer: Viewer,
  row: UserRow = viewer,
  profile: ProfileRow = viewer.profile,
): User {
  return publicUser(row, heldBy(viewer.access, viewer.credential), {
    ...actingOf(viewer),
    profile,
  })
}

/**
 * The account as a client gets it right after signing in: as its
 * primary profile, or `options.profile`, unlocked, on a full session
 * unless `options.scope` says otherwise.
 */
export async function userOf(
  row: UserRow,
  options: {
    profile?: ProfileRow
    scope?: SessionScope
    pinnedProfileId?: string | null
  } = {},
): Promise<User> {
  const acting = options.profile ?? (await primaryProfileOf(row.id))
  const scope = options.scope ?? "full"
  const pinnedProfileId = options.pinnedProfileId ?? null
  const viewer = await viewerOf(
    {
      ...row,
      credential: sessionCredential({ id: "", scope, pinnedProfileId }),
      clientName: null,
    },
    acting,
  )
  return viewerUser(viewer)
}

/** Where to look for the profile a request acts as. */
type ProfileHint = {
  /**
   * The profile of the account's playback session the request streams
   * for, which wins over the header and the cookie: a stream request can't
   * send the header, and another tab may have switched profiles since.
   */
  profileId?: string
}

/**
 * The profile the request acts as: `hint`, the one `PROFILE_HEADER` or
 * else `PROFILE_COOKIE` names, the one the session is pinned to, or the
 * primary one. Refused with
 * `ProfileRefused` when it isn't one of the account's, or the session is
 * pinned to another. Cached on the request.
 */
export async function actingProfile(
  c: Context,
  user: SessionUser,
  hint: ProfileHint = {},
): Promise<{ profile: ProfileRow; unlocked: boolean }> {
  const cacheKey = hint.profileId ?? ""
  const cached = c.get("actingProfile")
  if (cached && cached.key === cacheKey && cached.userId === user.id) {
    return cached.value
  }
  const { credential } = user
  const pinned =
    credential.kind === "session"
      ? credential.pinnedProfileId
      : credential.profileId
  const requested =
    hint.profileId ??
    (c.req.header(PROFILE_HEADER)?.trim() || getCookie(c, PROFILE_COOKIE)) ??
    ""
  if (requested && pinned && requested !== pinned) {
    throw new ProfileRefused(PINNED_ELSEWHERE)
  }
  const id = requested || pinned
  const profile = id
    ? await findProfile(user.id, id)
    : await primaryProfileOf(user.id)
  if (!profile) throw new ProfileRefused(NO_SUCH_PROFILE)
  // An API token is its owner's, who set the profile it acts as.
  const unlocked =
    profile.pinHash === null ||
    credential.kind === "apiToken" ||
    (await isProfileUnlocked(credential.id, profile.id))
  const value = { profile, unlocked }
  c.set("actingProfile", { key: cacheKey, userId: user.id, value })
  return value
}

/**
 * The viewer of a plain HTTP route, or null when nobody is signed in, or
 * the request may not act as its profile. An API token counts only with
 * `permission`, as for `readSession`. The route still asks `can` when not
 * every account holds the permission. A stream passes the playback
 * session it's for, and acts as that session's profile.
 */
export async function readViewer(
  c: Context,
  permission?: Permission,
  playbackSessionId?: string,
): Promise<Viewer | null> {
  const user = await readSession(c, permission)
  if (!user) return null
  const profileId = playbackSessionId
    ? await sessionProfileOf(user.id, playbackSessionId)
    : undefined
  try {
    const viewer = await requestViewer(c, user, { profileId })
    return viewer.profileUnlocked ? viewer : null
  } catch (cause) {
    if (cause instanceof ProfileRefused) return null
    throw cause
  }
}

/** What a request that doesn't act for the whole account is told. */
export const WHOLE_ACCOUNT_ONLY =
  "This takes a full sign-in as the main profile."

/**
 * The viewer of a browser's own route that lets something else into the
 * account, like approving an app or linking a sign-in: a session, not an
 * API token, acting for the whole account on its unlocked primary profile,
 * and holding `permission`. Null when nobody is signed in; `refused` when
 * someone is, but may not.
 */
export async function readWholeAccountViewer(
  c: Context,
  permission: Permission,
): Promise<Viewer | "refused" | null> {
  if (!(await readSession(c))) return null
  const viewer = await readViewer(c)
  return viewer && actsForWholeAccount(viewer) && can(viewer, permission)
    ? viewer
    : "refused"
}

/**
 * The viewer `readCaller` names, for `authed` in rpc/base.ts, which checks
 * what the account and its token may do and whether the profile is
 * unlocked. Throws `ProfileRefused` for a profile it may not act as.
 */
export async function readCallerViewer(c: Context): Promise<Viewer | null> {
  const user = await readCaller(c)
  return user ? requestViewer(c, user) : null
}

/**
 * As `readCallerViewer`, but a profile the request may not act as falls
 * back to the session's own, so `auth.session` always answers and a
 * client can show who is signed in and ask for a PIN.
 */
export async function readCallerViewerLenient(
  c: Context,
): Promise<Viewer | null> {
  const user = await readCaller(c)
  if (!user) return null
  try {
    return await requestViewer(c, user)
  } catch (cause) {
    if (!(cause instanceof ProfileRefused)) throw cause
    const { credential } = user
    const pinned =
      credential.kind === "session"
        ? credential.pinnedProfileId
        : credential.profileId
    const own = pinned ? await findProfile(user.id, pinned) : null
    const profile = own ?? (await primaryProfileOf(user.id))
    const unlocked =
      profile.pinHash === null ||
      credential.kind === "apiToken" ||
      (await isProfileUnlocked(credential.id, profile.id))
    return viewerOf(user, profile, unlocked)
  }
}

async function requestViewer(
  c: Context,
  user: SessionUser,
  hint?: ProfileHint,
): Promise<Viewer> {
  const { profile, unlocked } = await actingProfile(c, user, hint)
  const viewer = await viewerOf(user, profile, unlocked)
  // In a watch party, a remote member's limit is also their share of
  // the upload. It goes on the viewer, so the answer to how a file plays
  // and the routes that stream it hold the same limit.
  const rules = await networkRules()
  const share = partyShare(
    profile.id,
    !connectionOf(c, rules).local,
    rules.settings.uploadBitrate,
  )
  if (share === null) return viewer
  const own = viewer.access.maxBitrate
  return {
    ...viewer,
    access: {
      ...viewer.access,
      maxBitrate: own === null ? share : Math.min(own, share),
    },
  }
}

declare module "hono" {
  interface ContextVariableMap {
    actingProfile:
      | {
          key: string
          userId: string
          value: { profile: ProfileRow; unlocked: boolean }
        }
      | undefined
  }
}
