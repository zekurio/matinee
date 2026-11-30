import type {
  ItemHistory,
  ItemHistoryEntry,
  PlaybackActivityPage,
  StatsInput,
  UpdateHistoryEntryInput,
  WatchHistoryEntry,
  WatchHistoryPage,
} from "@matinee/contracts"
import {
  mediaItem,
  playbackSession,
  type PlaybackSessionRow,
  title,
  user,
  watchProgress,
} from "@matinee/db"
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  or,
} from "drizzle-orm"

import { can, type Viewer } from "../access/viewer"
import { visibleItems, visibleTitles } from "../access/visible"
import { profileUser } from "../auth/session"
import { db } from "../db"
import { ShownError } from "../errors"
import { publicItems, toSummaries } from "../media/items"
import { playbackRules } from "../media/playback-rules"
import { events } from "../realtime/events"
import { queueRecommendations } from "../recommendations/enqueue"
import { knownZone, scopeOf } from "./range"
import { isPlayFor } from "./sql"

// Allow small client clock drift when editing a watch date.
const FUTURE_SLACK_MS = 60_000

function toItemHistoryEntry(session: PlaybackSessionRow): ItemHistoryEntry {
  return {
    id: session.id,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    watchedSeconds: session.watchedSeconds,
    completed: session.completed,
    marked: session.marked,
    precision: session.precision,
    client: session.client,
    method: session.method,
    quality: session.method === "direct" ? null : session.quality,
  }
}

/**
 * Hydrate raw `playback_session` rows with their visible `MediaItem` and
 * `TitleSummary` records for `viewer`.
 */
async function hydrateHistory(
  sessions: readonly PlaybackSessionRow[],
  viewer: Viewer,
): Promise<WatchHistoryEntry[]> {
  if (sessions.length === 0) return []
  const itemIds = [
    ...new Set(
      sessions.flatMap((row) => (row.mediaItemId ? [row.mediaItemId] : [])),
    ),
  ]
  const files =
    itemIds.length > 0
      ? await db
          .select()
          .from(mediaItem)
          .where(and(visibleItems(viewer), inArray(mediaItem.id, itemIds)))
      : []
  const hydratedItems = await publicItems(files, viewer.id)
  const itemsById = new Map(hydratedItems.map((item) => [item.id, item]))

  // Titles referenced only by `titleId` (e.g. a deleted file whose title stays).
  const missingTitleIds = [
    ...new Set(
      sessions.flatMap((row) => {
        if (!row.titleId) return []
        const item = row.mediaItemId
          ? itemsById.get(row.mediaItemId)
          : undefined
        return item?.title ? [] : [row.titleId]
      }),
    ),
  ]
  const extraTitleRows =
    missingTitleIds.length > 0
      ? await db
          .select()
          .from(title)
          .where(and(visibleTitles(viewer), inArray(title.id, missingTitleIds)))
      : []
  const extraTitles = await toSummaries(extraTitleRows, viewer.id)
  const titlesById = new Map(extraTitles.map((entry) => [entry.id, entry]))

  return sessions.map((session) => {
    const item = session.mediaItemId
      ? (itemsById.get(session.mediaItemId) ?? null)
      : null
    const summary =
      item?.title ??
      (session.titleId ? (titlesById.get(session.titleId) ?? null) : null)
    return {
      ...toItemHistoryEntry(session),
      title: summary,
      item,
    }
  })
}

/**
 * Paginated chronological watch history of individual `playback_session` rows
 * for `ownerId`, filtered to libraries visible to `viewer`.
 */
export async function watchHistory(
  ownerId: string,
  viewer: Viewer,
  options: { limit: number; offset: number; includeMarked: boolean },
): Promise<WatchHistoryPage> {
  const { playMinSeconds } = await playbackRules()
  const includeOrphans =
    ownerId === viewer.id || can(viewer, "serverStats.read")

  const buildWhere = () =>
    and(
      eq(playbackSession.userId, ownerId),
      isPlayFor(playMinSeconds),
      options.includeMarked ? undefined : eq(playbackSession.marked, false),
      or(
        and(isNotNull(mediaItem.id), visibleItems(viewer)),
        and(isNull(mediaItem.id), isNotNull(title.id), visibleTitles(viewer)),
        ...(includeOrphans
          ? [
              and(
                isNull(playbackSession.mediaItemId),
                isNull(playbackSession.titleId),
              ),
            ]
          : []),
      ),
    )

  const [rows, [totals]] = await Promise.all([
    // ACCESS: buildWhere filters mediaItem with visibleItems(viewer) and title with visibleTitles(viewer).
    db
      .select({ session: playbackSession })
      .from(playbackSession)
      .leftJoin(mediaItem, eq(mediaItem.id, playbackSession.mediaItemId))
      .leftJoin(title, eq(title.id, playbackSession.titleId))
      .where(buildWhere())
      .orderBy(desc(playbackSession.startedAt), desc(playbackSession.id))
      .limit(options.limit)
      .offset(options.offset),
    // ACCESS: buildWhere filters mediaItem with visibleItems(viewer) and title with visibleTitles(viewer).
    db
      .select({ total: count() })
      .from(playbackSession)
      .leftJoin(mediaItem, eq(mediaItem.id, playbackSession.mediaItemId))
      .leftJoin(title, eq(title.id, playbackSession.titleId))
      .where(buildWhere()),
  ])

  const entries = await hydrateHistory(
    rows.map((row) => row.session),
    viewer,
  )
  return {
    entries,
    total: totals?.total ?? 0,
    limit: options.limit,
    offset: options.offset,
  }
}

/**
 * Paginated server-wide playback activity across all users in the chosen date
 * window, newest first, excluding manually marked plays.
 */
export async function serverPlaybackActivity(
  input: StatsInput & { limit: number; offset: number },
  viewer: Viewer,
): Promise<PlaybackActivityPage> {
  const [zone, { playMinSeconds }] = await Promise.all([
    knownZone(input.timeZone),
    playbackRules(),
  ])
  const scope = scopeOf(input, zone, undefined)
  const buildWhere = () =>
    and(
      scope,
      eq(playbackSession.marked, false),
      isPlayFor(playMinSeconds),
      or(
        and(isNotNull(mediaItem.id), visibleItems(viewer)),
        and(isNull(mediaItem.id), isNotNull(title.id), visibleTitles(viewer)),
        and(
          isNull(playbackSession.mediaItemId),
          isNull(playbackSession.titleId),
        ),
      ),
    )

  const [rows, [totals]] = await Promise.all([
    // ACCESS: buildWhere filters mediaItem with visibleItems(viewer) and title with visibleTitles(viewer).
    db
      .select({ session: playbackSession, user })
      .from(playbackSession)
      .innerJoin(user, eq(user.id, playbackSession.userId))
      .leftJoin(mediaItem, eq(mediaItem.id, playbackSession.mediaItemId))
      .leftJoin(title, eq(title.id, playbackSession.titleId))
      .where(buildWhere())
      .orderBy(desc(playbackSession.startedAt), desc(playbackSession.id))
      .limit(input.limit)
      .offset(input.offset),
    // ACCESS: buildWhere filters mediaItem with visibleItems(viewer) and title with visibleTitles(viewer).
    db
      .select({ total: count() })
      .from(playbackSession)
      .innerJoin(user, eq(user.id, playbackSession.userId))
      .leftJoin(mediaItem, eq(mediaItem.id, playbackSession.mediaItemId))
      .leftJoin(title, eq(title.id, playbackSession.titleId))
      .where(buildWhere()),
  ])

  const hydrated = await hydrateHistory(
    rows.map((row) => row.session),
    viewer,
  )
  return {
    entries: hydrated.flatMap((entry, index) => {
      const row = rows[index]
      return row ? [{ ...entry, user: profileUser(row.user) }] : []
    }),
    total: totals?.total ?? 0,
    limit: input.limit,
    offset: input.offset,
  }
}

/**
 * The signed-in user's play count and individual play sessions for one item.
 */
export async function itemHistory(
  userId: string,
  mediaItemId: string,
): Promise<ItemHistory> {
  const { playMinSeconds } = await playbackRules()
  const rows = await db
    .select()
    .from(playbackSession)
    .where(
      and(
        eq(playbackSession.userId, userId),
        eq(playbackSession.mediaItemId, mediaItemId),
        isPlayFor(playMinSeconds),
      ),
    )
    .orderBy(desc(playbackSession.startedAt), desc(playbackSession.id))

  const latest = rows[0]
  return {
    playCount: rows.length,
    lastPlayedAt: latest ? (latest.endedAt ?? latest.startedAt) : null,
    entries: rows.map(toItemHistoryEntry),
  }
}

/**
 * Update `startedAt` and/or `precision` on one of the viewer's own
 * `playback_session` entries, preserving the session's duration span.
 */
export async function updateHistoryEntry(
  viewer: Viewer,
  input: UpdateHistoryEntryInput,
): Promise<WatchHistoryEntry | null> {
  const [existing] = await db
    .select()
    .from(playbackSession)
    .where(
      and(
        eq(playbackSession.id, input.id),
        eq(playbackSession.userId, viewer.id),
      ),
    )
  if (!existing) return null

  if (
    input.startedAt &&
    input.startedAt.getTime() > Date.now() + FUTURE_SLACK_MS
  ) {
    throw new ShownError("Choose a date that isn't in the future.")
  }

  const nextStartedAt = input.startedAt ?? existing.startedAt
  const nextPrecision = input.precision ?? existing.precision
  const spanMs = existing.endedAt
    ? Math.max(0, existing.endedAt.getTime() - existing.startedAt.getTime())
    : Math.max(0, Math.round(existing.watchedSeconds * 1000))
  const nextEndedAt = existing.endedAt
    ? new Date(nextStartedAt.getTime() + spanMs)
    : null
  const nextUpdatedAt = nextEndedAt ?? nextStartedAt

  const [updated] = await db
    .update(playbackSession)
    .set({
      startedAt: nextStartedAt,
      endedAt: nextEndedAt,
      updatedAt: nextUpdatedAt,
      precision: nextPrecision,
    })
    .where(
      and(
        eq(playbackSession.id, existing.id),
        eq(playbackSession.userId, viewer.id),
      ),
    )
    .returning()

  if (!updated) return null
  queueRecommendations(viewer.id)
  events.publish("playback", undefined)
  const [hydrated] = await hydrateHistory([updated], viewer)
  return hydrated ?? null
}

/**
 * Delete any individual `playback_session` row owned by `userId` (real or
 * marked). If it was the last completed session for its item, clear
 * `watch_progress` so accidental plays leave watched badges and Continue
 * Watching cleanly too.
 */
export async function deleteHistoryEntry(
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const deleted = await db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(playbackSession)
      .where(
        and(
          eq(playbackSession.id, sessionId),
          eq(playbackSession.userId, userId),
        ),
      )
      .returning({
        id: playbackSession.id,
        mediaItemId: playbackSession.mediaItemId,
        completed: playbackSession.completed,
      })
    if (!removed) return false

    if (removed.mediaItemId) {
      const remaining = await tx
        .select({
          completed: playbackSession.completed,
          endedAt: playbackSession.endedAt,
          updatedAt: playbackSession.updatedAt,
        })
        .from(playbackSession)
        .where(
          and(
            eq(playbackSession.userId, userId),
            eq(playbackSession.mediaItemId, removed.mediaItemId),
          ),
        )
        .orderBy(desc(playbackSession.updatedAt))

      const lastCompleted = remaining.find((row) => row.completed)
      if (!lastCompleted && removed.completed) {
        // No other completed session remains for this item: remove stale
        // completed watch_progress so the item reflects zero completions.
        await tx
          .delete(watchProgress)
          .where(
            and(
              eq(watchProgress.userId, userId),
              eq(watchProgress.mediaItemId, removed.mediaItemId),
              eq(watchProgress.completed, true),
            ),
          )
      } else if (remaining.length === 0) {
        // No sessions at all remain for this item: clear partial progress too.
        await tx
          .delete(watchProgress)
          .where(
            and(
              eq(watchProgress.userId, userId),
              eq(watchProgress.mediaItemId, removed.mediaItemId),
            ),
          )
      } else if (lastCompleted) {
        // Keep completed = true and align updatedAt with the newest remaining
        // completion if it was paused nowhere (position = 0).
        const latestAt = lastCompleted.endedAt ?? lastCompleted.updatedAt
        await tx
          .update(watchProgress)
          .set({ updatedAt: latestAt })
          .where(
            and(
              eq(watchProgress.userId, userId),
              eq(watchProgress.mediaItemId, removed.mediaItemId),
              eq(watchProgress.completed, true),
              eq(watchProgress.positionSeconds, 0),
            ),
          )
      }
    }

    return true
  })

  if (deleted) {
    queueRecommendations(userId)
    events.publish("playback", undefined)
  }
  return deleted
}
