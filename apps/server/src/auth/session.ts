import {
  type AppDevice,
  DEVICE_PERMISSIONS,
  grantsPermissions,
  type Permission,
  type ProfileUser,
  type Presence,
  type Session,
  type SessionScope,
  type User,
} from "@matinee/contracts"
import {
  profile,
  type ProfileRow,
  session,
  user,
  type UserRow,
} from "@matinee/db"
import { and, desc, eq, gt, lt, ne } from "drizzle-orm"
import type { Context } from "hono"
import { deleteCookie, getCookie, setCookie } from "hono/cookie"

import { arg, db } from "../db"
import { env } from "../env"
import { findApiToken, isApiToken } from "./api-tokens"
import { avatarUrl } from "./avatar-url"
import {
  displayNameOf,
  primaryProfileOf,
  toViewerProfile,
  unlockProfile,
} from "./profiles"
import { isAccountActive } from "./status"
import { randomToken, sha256 } from "./tokens"
import type { Tx } from "./users"

export const SESSION_COOKIE = "matinee_session"
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
// Moving the idle deadline costs a write, so do it at most this often.
const SESSION_TOUCH_MS = 60 * 60 * 1000

/**
 * How recently a session, or an account across its sessions, was used.
 * Last-seen times move once an hour at most, so within that it is only
 * `recent`. `self` is the one asking, which is here now.
 */
export function presenceOf(lastSeenAt: Date | null, self: boolean): Presence {
  if (self) return "now"
  if (!lastSeenAt) return "signedOut"
  return Date.now() - lastSeenAt.getTime() < SESSION_TOUCH_MS
    ? "recent"
    : "since"
}

/**
 * What a request signed in with: a session from a sign-in, or an API token
 * the account made, with what that token may do. Both carry the row's id.
 * A `device` session carries `DEVICE_PERMISSIONS` as its permissions, and
 * a full one none, since it does whatever its account and profile may.
 * `pinnedProfileId` names the profile a pinned session stays on.
 */
export type Credential =
  | {
      kind: "session"
      id: string
      scope: SessionScope
      pinnedProfileId: string | null
      permissions?: readonly Permission[]
    }
  | {
      kind: "apiToken"
      id: string
      permissions: readonly Permission[]
    }

/** The credential of a session row. */
export function sessionCredential(
  row: Pick<typeof session.$inferSelect, "id" | "scope" | "pinnedProfileId">,
): Credential {
  return {
    kind: "session",
    id: row.id,
    scope: row.scope,
    pinnedProfileId: row.pinnedProfileId,
    ...(row.scope === "device" && { permissions: DEVICE_PERMISSIONS }),
  }
}

export type SessionUser = UserRow & {
  credential: Credential
  /**
   * What the session's client called itself, through
   * `account.sessions.identify`. Playback sessions take it from here, so
   * a stream request, which a media element can't add a header to, names
   * its client too. An API token's is its name.
   */
  clientName: string | null
}

/** The profile a request acts as, and how its session may act. */
export type Acting = {
  profile: ProfileRow
  /** The session may act as it now; see `ViewerProfile.unlocked`. */
  unlocked: boolean
  scope: SessionScope
  pinnedProfileId: string | null
}

/**
 * The account as its own clients get it, acting as `acting.profile`.
 * `permissions` is the full list it holds, as `heldPermissions` names
 * it; `userOf` and `viewerUser` in access/viewer.ts work it out. The
 * picture and preferences are the active profile's, so a client that
 * knows nothing of profiles still shows the right ones. A profile other
 * than the primary one is never an admin, so it shows the role `user`.
 */
export function publicUser(
  row: UserRow,
  permissions: readonly Permission[],
  acting: Acting,
): User {
  const active = toViewerProfile(acting.profile, acting.unlocked)
  return {
    id: row.id,
    username: row.username,
    displayName: acting.profile.isPrimary
      ? displayNameOf(active.name, row.username)
      : active.name,
    role: acting.profile.isPrimary ? row.role : "user",
    permissions: [...permissions],
    avatarUrl: active.avatarUrl,
    avatarSource: active.avatarSource,
    playback: active.playback,
    library: active.library,
    sharing: { favorites: row.shareFavorites, stats: row.shareStats },
    hasPassword: row.passwordHash !== null,
    activeProfile: active,
    sessionScope: acting.scope,
    pinnedProfileId: acting.pinnedProfileId,
  }
}

/** The user as others on the server see them, backed by their primary profile. */
export function profileUser(
  row: UserRow,
  primary: Pick<ProfileRow, "name" | "avatarId" | "avatarUrl">,
): ProfileUser {
  return {
    id: row.id,
    username: row.username,
    displayName: displayNameOf(primary.name, row.username),
    role: row.role,
    avatarUrl: avatarUrl(primary),
    createdAt: row.createdAt,
  }
}

/**
 * A viewing profile as others see it, where a member stands for its
 * profile rather than its account, as in a watch party: the profile's
 * id, name, and picture, with the account's username. Only a primary
 * profile carries its account's role.
 */
export function profileMember(row: ProfileRow, account: UserRow): ProfileUser {
  return {
    id: row.id,
    username: account.username,
    displayName: row.isPrimary
      ? displayNameOf(row.name, account.username)
      : row.name,
    role: row.isPrimary ? account.role : "user",
    avatarUrl: avatarUrl(row),
    createdAt: row.createdAt,
  }
}

/**
 * The token a request carries, and where from. The header wins, so a
 * request that sends one never signs in with the cookie too.
 */
function requestToken(
  c: Context,
): { token: string; from: "header" | "cookie" } | undefined {
  const header = c.req.header("authorization")
  if (header?.startsWith("Bearer ")) {
    return { token: header.slice("Bearer ".length), from: "header" }
  }
  const cookie = getCookie(c, SESSION_COOKIE)
  return cookie ? { token: cookie, from: "cookie" } : undefined
}

// Every request asks it, so it's prepared once.
const sessionByToken = db
  .select({ session, user })
  .from(session)
  .innerJoin(user, eq(user.id, session.userId))
  .where(
    and(eq(session.tokenHash, arg("hash")), gt(session.expiresAt, arg("now"))),
  )
  .limit(1)
  .prepare("session_by_token")

/**
 * Whoever the request's credential names, a session's user or an API
 * token's, or null. Cached on the request. An API token counts only from
 * the Authorization header: a browser sends the cookie on requests other
 * sites start, and the CSRF reasoning in app.ts rests on a bearer token
 * never coming that way.
 *
 * Only for code that then checks what a token may do, as `authed` in
 * rpc/base.ts does. Anything else reads `readSession`.
 */
export async function readCaller(c: Context): Promise<SessionUser | null> {
  const cached = c.get("sessionUser")
  if (cached !== undefined) return cached
  const sent = requestToken(c)
  let result: SessionUser | null = null
  if (sent && isApiToken(sent.token)) {
    const row =
      sent.from === "header" ? await findApiToken(sent.token) : undefined
    if (row && isAccountActive(row.user)) {
      result = {
        ...row.user,
        credential: {
          kind: "apiToken",
          id: row.apiToken.id,
          permissions: row.apiToken.permissions,
        },
        clientName: row.apiToken.name,
      }
    }
  } else if (sent) {
    const { token } = sent
    const now = new Date()
    const [row] = await sessionByToken.execute({
      hash: sha256(token),
      now,
    })
    if (row && isAccountActive(row.user, now)) {
      result = {
        ...row.user,
        credential: sessionCredential(row.session),
        clientName: row.session.clientName,
      }
      if (now.getTime() - row.session.lastSeenAt.getTime() > SESSION_TOUCH_MS) {
        await db
          .update(session)
          .set({
            lastSeenAt: now,
            expiresAt: new Date(now.getTime() + SESSION_TTL_MS),
          })
          .where(eq(session.id, row.session.id))
      }
    } else if (row && sent.from === "cookie") {
      deleteCookie(c, SESSION_COOKIE, { path: "/", secure: env.secureCookies })
    }
  }
  c.set("sessionUser", result)
  return result
}

/** The caller's session id, or undefined for an API token, which has none. */
export function sessionIdOf(user: SessionUser): string | undefined {
  return user.credential.kind === "session" ? user.credential.id : undefined
}

/**
 * Whether the caller's credential covers `permission`. A full session
 * covers everything; what the account itself may do is `can` in
 * access/viewer.ts.
 */
export function mayUse(user: SessionUser, permission: Permission): boolean {
  const { permissions } = user.credential
  return (
    permissions === undefined || grantsPermissions(permissions, [permission])
  )
}

/**
 * The signed-in user of a plain HTTP route, or null. An API token counts
 * only for a route that names the permission covering it, and only when
 * the token holds it. A route that names none takes a session: those are
 * the browser's own, like approving an app or linking an account.
 */
export async function readSession(
  c: Context,
  permission?: Permission,
): Promise<SessionUser | null> {
  const caller = await readCaller(c)
  if (!caller || caller.credential.kind === "session") return caller
  return permission && mayUse(caller, permission) ? caller : null
}

/** How a new session acts; see `createSession`. */
export type SessionOptions = {
  /** `full` unless given. */
  scope?: SessionScope
  /** The profile it stays on. */
  pinnedProfileId?: string | null
  /** The profile it signs in as, the primary one unless given. */
  profileId?: string
}

/**
 * Start a session for the user and return its token, with the profile it
 * signs in as unlocked, so signing in doesn't ask for that profile's PIN
 * again. Without `device` it is a browser's, which `signIn` hands the
 * cookie; with one, an app's. A `web` device is a browser too.
 */
export async function createSession(
  userId: string,
  device?: AppDevice,
  options: SessionOptions = {},
): Promise<string> {
  const token = randomToken()
  const browser = !device || device.platform === "web"
  await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(session)
      .values({
        tokenHash: sha256(token),
        userId,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
        client: browser ? "web" : "app",
        deviceName: device ? cleanDeviceName(device.name) : null,
        platform: browser ? null : device.platform,
        scope: options.scope ?? "full",
        pinnedProfileId: options.pinnedProfileId ?? null,
      })
      .returning({ id: session.id })
    if (!row) throw new Error("Could not start the session.")
    const profileId =
      options.profileId ??
      options.pinnedProfileId ??
      (await primaryProfileOf(userId, tx)).id
    await unlockProfile(row.id, profileId, tx)
  })
  return token
}

/**
 * The name as an app sent it, without control characters, or null for
 * none. Apps often send the system's device name, and an odd one must not
 * stop the sign-in.
 */
export function cleanDeviceName(name: string | undefined): string | null {
  const cleaned = name
    ?.replace(/[\p{Cc}\p{Cf}]/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
  return cleaned || null
}

/** Hand the browser the cookie for a session `createSession` started. */
export function setSessionCookie(c: Context, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: env.secureCookies,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  })
  c.set("sessionUser", undefined)
}

/** Start a session for the user and hand the browser its cookie. */
export async function signIn(c: Context, userId: string): Promise<string> {
  const token = await createSession(userId)
  setSessionCookie(c, token)
  return token
}

/**
 * End the request's session and drop the cookie. A request made with an
 * API token has no session to end, and signing out doesn't revoke the
 * token: only a session can.
 */
export async function signOut(
  c: Context,
): Promise<{ userId: string; client: Session["client"] } | null> {
  const current = await readCaller(c)
  let ended: { userId: string; client: Session["client"] } | null = null
  if (current?.credential.kind === "session") {
    const [row] = await db
      .delete(session)
      .where(eq(session.id, current.credential.id))
      .returning({ userId: session.userId, client: session.client })
    ended = row ?? null
  }
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: env.secureCookies })
  c.set("sessionUser", null)
  return ended
}

export async function deleteExpiredSessions(): Promise<void> {
  await db.delete(session).where(lt(session.expiresAt, new Date()))
}

/**
 * The user's live sessions: `current` first, then the most recently used.
 * An API token has no current one.
 */
export async function listSessions(
  userId: string,
  current: string | undefined,
): Promise<Session[]> {
  const rows = await db
    .select({ session, pinnedProfileName: profile.name })
    .from(session)
    .leftJoin(profile, eq(profile.id, session.pinnedProfileId))
    .where(and(eq(session.userId, userId), gt(session.expiresAt, new Date())))
    .orderBy(
      ...(current ? [desc(eq(session.id, current))] : []),
      desc(session.lastSeenAt),
    )
  return rows.map(({ session: row, pinnedProfileName }) => ({
    id: row.id,
    current: row.id === current,
    client: row.client,
    deviceName: row.deviceName,
    platform: row.platform,
    browser: row.client === "web" ? row.clientName : null,
    createdAt: row.createdAt,
    lastSeenAt: row.lastSeenAt,
    presence: presenceOf(row.lastSeenAt, row.id === current),
    expiresAt: row.expiresAt,
    scope: row.scope,
    pinnedProfileId: row.pinnedProfileId,
    pinnedProfileName,
  }))
}

/**
 * Keep what the session's client calls itself, as `cleanDeviceName` leaves
 * it. Only the session's own token can name it, and it is only ever shown.
 */
export async function identifySession(
  sessionId: string,
  name: string,
): Promise<void> {
  await db
    .update(session)
    .set({ clientName: name })
    .where(eq(session.id, sessionId))
}

/** End one of the user's sessions. False when they have no such session. */
export async function deleteSession(
  userId: string,
  id: string,
): Promise<boolean> {
  const ended = await db
    .delete(session)
    .where(and(eq(session.id, id), eq(session.userId, userId)))
    .returning({ id: session.id })
  return ended.length > 0
}

/**
 * Sign the user out everywhere, except the session `keep` if given. Returns
 * how many sessions ended.
 */
export async function deleteUserSessions(
  userId: string,
  keep?: string,
  tx: Tx | typeof db = db,
): Promise<number> {
  const ended = await tx
    .delete(session)
    .where(
      and(eq(session.userId, userId), keep ? ne(session.id, keep) : undefined),
    )
    .returning({ id: session.id })
  return ended.length
}

declare module "hono" {
  interface ContextVariableMap {
    sessionUser: SessionUser | null | undefined
  }
}
