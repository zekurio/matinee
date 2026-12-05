import {
  type NetworkConnection,
  PLAYBACK_BUSY,
  type PlaybackBusyData,
} from "@matinee/contracts"
import { playbackSession, title, user } from "@matinee/db"
import { ORPCError } from "@orpc/server"
import {
  and,
  count,
  eq,
  gt,
  isNull,
  ne,
  or,
  type SQL,
  sql,
  lt,
} from "drizzle-orm"

import { db } from "../db"
import { emitWebhookEvent } from "../notifications/webhooks"
import { events } from "../realtime/events"

/*
 * What counts as playing now, for watching now and the account's stream
 * limit. Both `sessions.ts` and `presence.ts` read it, so it lives apart
 * from either.
 */

// Playing reports arrive every ten seconds, paused ones every thirty.
// Hidden tabs may slow their timers to once a minute.
const LIVE_SECONDS = 45
const PAUSED_LIVE_SECONDS = 120
/**
 * How long a session stays live after its player's last presence
 * connection drops, for the player to open a new one: when the server
 * ends the stream, after a network blip, or across a reload. A report or
 * a stream while no connection is open gives it this long again.
 */
export const LEFT_GRACE_SECONDS = 10

/**
 * Of the row `playbackSession` names, whether it plays now. Ended offline
 * plays stay out, and so do sessions whose player left, by its presence
 * connection, more than `LEFT_GRACE_SECONDS` ago.
 */
export function liveSessions(): SQL | undefined {
  return and(
    isNull(playbackSession.endedAt),
    or(
      isNull(playbackSession.leftAt),
      gt(
        playbackSession.leftAt,
        sql`now() - make_interval(secs => ${LEFT_GRACE_SECONDS})`,
      ),
    ),
    or(
      gt(
        playbackSession.updatedAt,
        sql`now() - make_interval(secs => ${LIVE_SECONDS})`,
      ),
      and(
        eq(playbackSession.paused, true),
        gt(
          playbackSession.updatedAt,
          sql`now() - make_interval(secs => ${PAUSED_LIVE_SECONDS})`,
        ),
      ),
    ),
  )
}

/** Who a session plays for: the account, and its viewing profile. */
export type StreamScope = { userId: string; profileId: string }

/**
 * How many sessions may play at once: on the whole account, and on the
 * profile alone when it has a tighter limit of its own. Null is none.
 */
export type StreamLimits = { account: number | null; profile: number | null }

/** No limit on either, for a write that never takes a place. */
export const NO_STREAM_LIMITS: StreamLimits = { account: null, profile: null }

/** The stream limits of a viewer: its account's, and its profile's own. */
export function streamLimitsOf(viewer: {
  accountAccess: { maxStreams: number | null }
  access: { maxStreams: number | null }
  profile: { isPrimary: boolean }
}): StreamLimits {
  return {
    account: viewer.accountAccess.maxStreams,
    profile: viewer.profile.isPrimary ? null : viewer.access.maxStreams,
  }
}

/** The sessions playing now that match `owner`, other than `sessionId`. */
function othersLive(owner: SQL | undefined, sessionId: string) {
  return db
    .select({ total: count() })
    .from(playbackSession)
    .where(and(liveSessions(), owner, ne(playbackSession.id, sessionId)))
}

const ofAccount = (scope: StreamScope) =>
  eq(playbackSession.userId, scope.userId)
const ofProfile = (scope: StreamScope) =>
  eq(playbackSession.profileId, scope.profileId)

/**
 * Whether one more session would go past a limit: the sittings playing
 * now on the account, or on the profile, other than `sessionId`, when
 * they fill the limit. Changing a sitting's tracks never takes a place.
 */
export async function streamsFull(
  scope: StreamScope,
  sessionId: string,
  limits: StreamLimits,
): Promise<PlaybackBusyData | null> {
  if (limits.account !== null) {
    const [row] = await othersLive(ofAccount(scope), sessionId)
    const playing = row?.total ?? 0
    if (playing >= limits.account) return { playing }
  }
  if (limits.profile !== null) {
    const [row] = await othersLive(ofProfile(scope), sessionId)
    const playing = row?.total ?? 0
    if (playing >= limits.profile) return { playing }
  }
  return null
}

/**
 * For a write to the row of the session `sessionId`: the row may count
 * as playing after it. One that plays now always may, without counting
 * the others; one that doesn't, only while the account's other sessions,
 * and the profile's, are under their limits. No condition without one.
 *
 * Like `playback.start`'s check, it isn't atomic: two sessions that come
 * back at the same moment can both see a place free.
 */
export function mayGoLive(
  scope: StreamScope,
  sessionId: string,
  limits: StreamLimits,
): SQL | undefined {
  if (limits.account === null && limits.profile === null) return undefined
  // The subquery names the table again, so inside it the columns are its
  // own rows; outside, `liveSessions()` reads the row being written.
  return or(
    liveSessions(),
    and(
      limits.account === null
        ? undefined
        : lt(othersLive(ofAccount(scope), sessionId), limits.account),
      limits.profile === null
        ? undefined
        : lt(othersLive(ofProfile(scope), sessionId), limits.profile),
    ),
  )
}

/** The account plays on as many devices as it may; `playing` of them. */
export function streamsBusy(
  data: PlaybackBusyData,
): ORPCError<typeof PLAYBACK_BUSY, PlaybackBusyData> {
  const { playing } = data
  return new ORPCError(PLAYBACK_BUSY, {
    status: 429,
    message: `Your account is playing on ${playing} ${playing === 1 ? "device" : "devices"}, the most it may. Stop one to watch here.`,
    data,
  })
}

// In-memory telemetry (IP + LAN/WAN) captured from playback requests.
const TELEMETRY_TTL_MS = 30 * 60_000
const TELEMETRY_MAX = 2000

type TelemetryEntry = {
  isLocal: boolean | null
  clientIp: string | null
  updatedAt: number
}

const telemetry = new Map<string, TelemetryEntry>()

function pruneTelemetry(now: number): void {
  for (const [id, entry] of telemetry) {
    if (now - entry.updatedAt > TELEMETRY_TTL_MS) telemetry.delete(id)
  }
  while (telemetry.size > TELEMETRY_MAX) {
    const oldest = telemetry.keys().next().value
    if (!oldest) break
    telemetry.delete(oldest)
  }
}

/** Remember a playback session's latest resolved client IP and LAN/WAN state. */
export function recordSessionTelemetry(
  sessionId: string,
  connection: NetworkConnection,
): void {
  const now = Date.now()
  if (telemetry.size >= TELEMETRY_MAX) pruneTelemetry(now)
  telemetry.delete(sessionId)
  telemetry.set(sessionId, {
    isLocal: connection.address !== null ? connection.local : null,
    clientIp: connection.address,
    updatedAt: now,
  })
}

export type SessionTelemetry = {
  isLocal: boolean | null
  clientIp: string | null
}

/** Read a playback session's remembered connection telemetry. */
export function getSessionTelemetry(sessionId: string): SessionTelemetry {
  const entry = telemetry.get(sessionId)
  if (!entry) return { isLocal: null, clientIp: null }
  if (Date.now() - entry.updatedAt > TELEMETRY_TTL_MS) {
    telemetry.delete(sessionId)
    return { isLocal: null, clientIp: null }
  }
  return { isLocal: entry.isLocal, clientIp: entry.clientIp }
}

// Admin-terminated playback sessions: remembered for 15m so chunk/segment
// requests fail immediately even before the client closes its player.
const TERMINATED_TTL_MS = 15 * 60_000
const DEFAULT_STOP_REASON = "Playback was stopped by an administrator."

type TerminatedEntry = {
  reason: string | null
  expiresAt: number
}

const terminated = new Map<string, TerminatedEntry>()
const terminationListeners = new Set<(sessionId: string) => void>()

function pruneTerminated(now: number): void {
  for (const [id, entry] of terminated) {
    if (entry.expiresAt <= now) terminated.delete(id)
  }
}

/** Subscribe to admin stream termination (used by stream and HLS routes). */
export function onSessionTerminated(
  listener: (sessionId: string) => void,
): () => void {
  terminationListeners.add(listener)
  return () => {
    terminationListeners.delete(listener)
  }
}

/** Whether an admin has terminated `sessionId`. */
export function isSessionTerminated(sessionId: string): boolean {
  const entry = terminated.get(sessionId)
  if (!entry) return false
  if (entry.expiresAt <= Date.now()) {
    terminated.delete(sessionId)
    return false
  }
  return true
}

/** The optional reason an admin gave when terminating `sessionId`. */
export function terminatedReason(sessionId: string): string | null {
  const entry = terminated.get(sessionId)
  if (!entry || entry.expiresAt <= Date.now()) return null
  return entry.reason
}

// Track session IDs that already emitted a `stream.stopped` webhook so
// admin termination + client close never fires duplicate notifications.
const STOPPED_WEBHOOK_MAX = 1000
const stoppedWebhooks = new Set<string>()

/** Return true on the first stop for `sessionId`, false on duplicates. */
export function claimStreamStopWebhook(sessionId: string): boolean {
  if (stoppedWebhooks.has(sessionId)) return false
  stoppedWebhooks.add(sessionId)
  if (stoppedWebhooks.size > STOPPED_WEBHOOK_MAX) {
    const oldest = stoppedWebhooks.values().next().value
    if (oldest) stoppedWebhooks.delete(oldest)
  }
  return true
}

/**
 * Terminate an active playback session immediately: mark it blocked in memory,
 * close it in Postgres, abort active stream/HLS readers, notify the player
 * over `playback.presence`, and emit `stream.stopped`.
 */
export async function stopLiveStream(
  sessionId: string,
  reason?: string,
  stoppedBy?: string,
): Promise<void> {
  // ACCESS: Admin stream control requires `adminSession.delete` and operates on any active session.
  const [row] = await db
    .select({
      id: playbackSession.id,
      userId: playbackSession.userId,
      client: playbackSession.client,
      username: user.username,
      titleName: title.name,
    })
    .from(playbackSession)
    .innerJoin(user, eq(user.id, playbackSession.userId))
    .leftJoin(title, eq(title.id, playbackSession.titleId))
    .where(and(eq(playbackSession.id, sessionId), liveSessions()))
  if (!row) {
    throw new ORPCError("NOT_FOUND", {
      message: "That playback session isn't active.",
    })
  }
  const now = Date.now()
  pruneTerminated(now)
  const cleanReason = reason?.trim() || null
  terminated.set(sessionId, {
    reason: cleanReason,
    expiresAt: now + TERMINATED_TTL_MS,
  })
  await db
    .update(playbackSession)
    .set({ endedAt: new Date(now), updatedAt: new Date(now) })
    .where(
      and(eq(playbackSession.id, sessionId), isNull(playbackSession.endedAt)),
    )

  for (const listener of terminationListeners) {
    try {
      listener(sessionId)
    } catch {
      // Never let one stream cleanup listener prevent others from running.
    }
  }
  events.publish("playbackControl", {
    sessionId,
    event: {
      kind: "stop",
      header: null,
      text: cleanReason ?? DEFAULT_STOP_REASON,
    },
  })
  events.publish("playback", undefined)

  if (claimStreamStopWebhook(sessionId)) {
    const itemName = row.titleName ?? "Unknown title"
    emitWebhookEvent("stream.stopped", () => ({
      title: `Stream stopped: ${itemName}`,
      message: cleanReason
        ? `${row.username}'s stream of ${itemName} was stopped by an admin: ${cleanReason}`
        : `${row.username}'s stream of ${itemName} was stopped by an admin.`,
      timestamp: new Date().toISOString(),
      fields: [
        { name: "User", value: row.username },
        { name: "Title", value: itemName },
        ...(row.client ? [{ name: "Client", value: row.client }] : []),
        ...(stoppedBy ? [{ name: "Stopped by", value: stoppedBy }] : []),
        ...(cleanReason ? [{ name: "Reason", value: cleanReason }] : []),
      ],
      details: {
        sessionId,
        userId: row.userId,
        username: row.username,
        title: itemName,
        client: row.client,
        terminatedByAdmin: true,
        reason: cleanReason,
      },
    }))
  }
}

/** Send an on-screen message to an active playback session via `playback.presence`. */
export async function sendStreamMessage(
  sessionId: string,
  input: { header?: string; text: string },
): Promise<void> {
  const [row] = await db
    .select({ id: playbackSession.id })
    .from(playbackSession)
    .where(and(eq(playbackSession.id, sessionId), liveSessions()))
  if (!row) {
    throw new ORPCError("NOT_FOUND", {
      message: "That playback session isn't active.",
    })
  }
  events.publish("playbackControl", {
    sessionId,
    event: {
      kind: "message",
      header: input.header?.trim() || null,
      text: input.text.trim(),
    },
  })
}
