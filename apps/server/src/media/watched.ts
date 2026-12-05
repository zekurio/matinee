import { randomUUID } from "node:crypto"

import type { MediaItemRole, TitleKind, WatchedAt } from "@matinee/contracts"
import {
  episode,
  mediaItem,
  playbackSession,
  type PlayPrecision,
  title,
  watchProgress,
} from "@matinee/db"
import { and, eq, inArray, type SQL, sql } from "drizzle-orm"

import type { Tx } from "../auth/users"
import { db } from "../db"
import { events } from "../realtime/events"
import { queueRecommendations } from "../recommendations/enqueue"
import { fileDuration } from "../stats/sql"
import type { AccountWatcher } from "./items"

/*
 * Marking files watched by hand. Statistics count a mark as Trakt does, as
 * a play at the time the user gives: a playback session with `marked` set,
 * holding the runtime the player didn't cover. Unmarking takes those plays
 * back; what the player recorded stays.
 */

// Rows per insert, well under Postgres's limit of 65535 parameters.
const INSERT_BATCH = 1000

/** The file's runtime in seconds: its own, else the provider's, else 0. */
const runtime =
  sql<number>`coalesce(${fileDuration}, ${episode.runtimeMinutes} * 60, ${title.runtimeMinutes} * 60, 0)`.mapWith(
    Number,
  )

/** A YYYY-MM-DD day at noon UTC, which is that date on nearly every clock. */
function noonOf(day: string): Date {
  return new Date(`${day}T12:00:00Z`)
}

/**
 * When the user watched a file, as `watchedAt` asks, and how much of that
 * is known. `released` is the episode's air date or the movie's release
 * date. A day the user gave or the release date is only a day; one they
 * don't remember is stored now and charted nowhere.
 */
function watchedTime(
  watchedAt: WatchedAt | undefined,
  released: string | null,
  now: Date,
) {
  const at = (time: Date, precision: PlayPrecision) => ({ at: time, precision })
  if (watchedAt instanceof Date) {
    return watchedAt > now ? at(now, "time") : at(watchedAt, "day")
  }
  if (watchedAt === "unknown") return at(now, "none")
  if (watchedAt === "released" && released) {
    const day = noonOf(released)
    if (day <= now) return at(day, "day")
  }
  return at(now, "time")
}

/**
 * Which feature or episode a file is, so its versions share one: a movie's
 * features are versions of it, and a show's episodes match by number.
 */
function partOf(row: {
  itemId: string
  titleId: string | null
  kind: TitleKind | null
  role: MediaItemRole
  season: number | null
  episode: number | null
  partNumber: number | null
}): string {
  if (row.role !== "main" || !row.titleId) return row.itemId
  const part = row.partNumber !== null ? `#${row.partNumber}` : ""
  if (row.kind === "movie") return `${row.titleId}${part}`
  return row.season !== null && row.episode !== null
    ? `${row.titleId}/${row.season}x${row.episode}${part}`
    : row.itemId
}

/**
 * Add a marked play for each feature or episode among the user's files in
 * `files` that isn't watched yet, in any version. It goes to the version
 * the user got furthest in, and holds the runtime past the resume point;
 * the player counted any time before it.
 */
async function addMarkedPlays(
  tx: Tx,
  watcher: AccountWatcher,
  files: SQL | undefined,
  watchedAt: WatchedAt | undefined,
): Promise<void> {
  const profileId = watcher.profile.id
  // ACCESS: files is keyed by a visible item or title checked by the playback procedure.
  const rows = await tx
    .select({
      itemId: mediaItem.id,
      titleId: title.id,
      kind: title.kind,
      role: mediaItem.role,
      season: mediaItem.seasonNumber,
      episode: mediaItem.episodeNumber,
      partNumber: mediaItem.partNumber,
      runtime,
      position: watchProgress.positionSeconds,
      completed: watchProgress.completed,
      airDate: episode.airDate,
      releaseDate: title.releaseDate,
    })
    .from(mediaItem)
    .leftJoin(title, eq(title.id, mediaItem.titleId))
    .leftJoin(
      episode,
      and(
        eq(episode.titleId, mediaItem.titleId),
        eq(episode.seasonNumber, mediaItem.seasonNumber),
        eq(episode.episodeNumber, mediaItem.episodeNumber),
      ),
    )
    .leftJoin(
      watchProgress,
      and(
        eq(watchProgress.mediaItemId, mediaItem.id),
        eq(watchProgress.profileId, profileId),
      ),
    )
    .where(files)
  // Versions of one episode get one play, and none once any is watched.
  const picks = new Map<string, (typeof rows)[number]>()
  const watched = new Set<string>()
  for (const row of rows) {
    const part = partOf(row)
    const pick = picks.get(part)
    if (row.completed) watched.add(part)
    else if (!pick || (row.position ?? 0) > (pick.position ?? 0)) {
      picks.set(part, row)
    }
  }
  const now = new Date()
  const plays = [...picks]
    .filter(([part]) => !watched.has(part))
    .map(([, row]) => {
      const released = row.kind === "show" ? row.airDate : row.releaseDate
      const { at, precision } = watchedTime(watchedAt, released, now)
      const seconds = Math.max(0, row.runtime - (row.position ?? 0))
      return {
        id: randomUUID(),
        userId: watcher.id,
        profileId,
        mediaItemId: row.itemId,
        titleId: row.titleId,
        titleKind: row.kind,
        positionSeconds: row.runtime,
        watchedSeconds: seconds,
        completed: true,
        marked: true,
        precision,
        startedAt: new Date(at.getTime() - seconds * 1000),
        updatedAt: at,
        endedAt: at,
      }
    })
  for (let start = 0; start < plays.length; start += INSERT_BATCH) {
    await tx
      .insert(playbackSession)
      .values(plays.slice(start, start + INSERT_BATCH))
  }
}

/** Mark the user's files in `files` watched, each at `watchedAt`. */
export async function markWatched(
  watcher: AccountWatcher,
  files: SQL | undefined,
  watchedAt: WatchedAt | undefined,
): Promise<void> {
  const profileId = watcher.profile.id
  await db.transaction(async (tx) => {
    // Two marks at once would both find the files unwatched and add a
    // play each.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`marks:${profileId}`}, 0))`,
    )
    await addMarkedPlays(tx, watcher, files, watchedAt)
    // One statement, so every file gets the same time; reverseEpisodeOrder
    // then counts the last one as the latest for Play and next up.
    // Position resets to 0 so finished items leave Continue Watching cleanly
    // while mid-rewatch positions sit strictly between resumeThreshold and
    // duration * watchedRatio.
    // ACCESS: files is keyed by a visible item or title checked by the playback procedure.
    await tx
      .insert(watchProgress)
      .select(
        tx
          .select({
            profileId: sql`${profileId}::uuid`.as("profile_id"),
            mediaItemId: mediaItem.id,
            positionSeconds: sql`0::double precision`.as("position_seconds"),
            completed: sql`true`.as("completed"),
            updatedAt: sql`now()`.as("updated_at"),
          })
          .from(mediaItem)
          .where(files),
      )
      .onConflictDoUpdate({
        target: [watchProgress.profileId, watchProgress.mediaItemId],
        set: {
          positionSeconds: 0,
          completed: true,
          updatedAt: sql`now()`,
        },
      })
  })
  queueRecommendations(profileId)
  events.publish("playback", undefined)
}

/**
 * Mark the user's files in `files` unwatched: forget where they were, and
 * take back the plays marking them added.
 */
export async function markUnwatched(
  watcher: AccountWatcher,
  files: SQL | undefined,
): Promise<void> {
  const profileId = watcher.profile.id
  // ACCESS: files is keyed by a visible item or title checked by the playback procedure.
  const ids = db.select({ id: mediaItem.id }).from(mediaItem).where(files)
  await db.transaction(async (tx) => {
    await tx
      .delete(watchProgress)
      .where(
        and(
          eq(watchProgress.profileId, profileId),
          inArray(watchProgress.mediaItemId, ids),
        ),
      )
    await tx
      .delete(playbackSession)
      .where(
        and(
          eq(playbackSession.profileId, profileId),
          eq(playbackSession.marked, true),
          inArray(playbackSession.mediaItemId, ids),
        ),
      )
  })
  queueRecommendations(profileId)
  events.publish("playback", undefined)
}
