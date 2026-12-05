import type {
  PlaybackActivityPage,
  StatsInput,
  WatchHistoryEntry,
} from "@matinee/contracts"
import {
  mediaItem,
  playbackSession,
  type PlaybackSessionRow,
  profile,
  title,
  user,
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

import type { Viewer } from "../access/viewer"
import { visibleItems, visibleTitles } from "../access/visible"
import { profileUser } from "../auth/session"
import { db } from "../db"
import { publicItems, toSummaries } from "../media/items"
import { playbackRules } from "../media/playback-rules"
import { knownZone, scopeOf } from "./range"
import { isPlayFor } from "./sql"

function toSessionFields(
  session: PlaybackSessionRow,
): Omit<WatchHistoryEntry, "title" | "item"> {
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
  const hydratedItems = await publicItems(files, viewer)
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
  const extraTitles = await toSummaries(extraTitleRows, viewer)
  const titlesById = new Map(extraTitles.map((entry) => [entry.id, entry]))

  return sessions.map((session) => {
    const item = session.mediaItemId
      ? (itemsById.get(session.mediaItemId) ?? null)
      : null
    const summary =
      item?.title ??
      (session.titleId ? (titlesById.get(session.titleId) ?? null) : null)
    return {
      ...toSessionFields(session),
      title: summary,
      item,
    }
  })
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
      .select({ session: playbackSession, user, primary: profile })
      .from(playbackSession)
      .innerJoin(user, eq(user.id, playbackSession.userId))
      .innerJoin(
        profile,
        and(eq(profile.userId, user.id), eq(profile.isPrimary, true)),
      )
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
    items: hydrated.flatMap((entry, index) => {
      const row = rows[index]
      return row ? [{ ...entry, user: profileUser(row.user, row.primary) }] : []
    }),
    total: totals?.total ?? 0,
    limit: input.limit,
    offset: input.offset,
  }
}
