import { randomUUID } from "node:crypto"

import type { WatchedAt } from "@matinee/contracts"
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
import { queueRecommendations } from "../recommendations/enqueue"
import { fileDuration } from "../stats/sql"
import { episodeOrder } from "./items"
import { itemKeySql, pickVersion } from "./versions"

/*
 * Marking files watched by hand. Statistics count a mark as Trakt does, as
 * a play at the time the user gives: a playback session with `marked` set,
 * holding the runtime the player didn't cover. Unmarking takes those plays
 * back; what the player recorded stays. An item with versions gets one
 * play, however many of its files the mark covers.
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
 * Add a marked play for each item of the user's files in `files` that
 * isn't watched yet, on any version. It goes on `preferred` when that's
 * one of the item's files, else on the version the user played last,
 * else on the first. It holds the runtime past that file's resume point;
 * the player counted any time before it.
 */
async function addMarkedPlays(
  tx: Tx,
  userId: string,
  files: SQL | undefined,
  watchedAt: WatchedAt | undefined,
  preferred: string | undefined,
): Promise<void> {
  // ACCESS: files is keyed by a visible item or title checked by the playback procedure.
  const rows = await tx
    .select({
      itemId: mediaItem.id,
      key: itemKeySql(),
      titleId: title.id,
      kind: title.kind,
      runtime,
      position: watchProgress.positionSeconds,
      completed: sql<boolean>`coalesce(${watchProgress.completed}, false)`,
      lastPlayed:
        sql<Date | null>`(select max(${playbackSession.updatedAt}) from ${playbackSession} where ${playbackSession.userId} = ${userId} and ${playbackSession.mediaItemId} = ${mediaItem.id} and not ${playbackSession.marked})`.mapWith(
          playbackSession.updatedAt,
        ),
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
        eq(watchProgress.userId, userId),
      ),
    )
    .where(files)
    .orderBy(...episodeOrder)
  const items = new Map<string, typeof rows>()
  for (const row of rows) {
    const versions = items.get(row.key)
    if (versions) versions.push(row)
    else items.set(row.key, [row])
  }
  const marked = [...items.values()].flatMap((versions) => {
    if (versions.some((row) => row.completed)) return []
    const played = new Map(
      versions.flatMap((row): [string, Date][] =>
        row.lastPlayed ? [[row.itemId, row.lastPlayed]] : [],
      ),
    )
    const pick =
      versions.find((row) => row.itemId === preferred) ??
      pickVersion(
        versions.map((row) => ({ ...row, id: row.itemId })),
        played,
      )
    return pick ? [pick] : []
  })
  const now = new Date()
  const plays = marked.map((row) => {
    const released = row.kind === "show" ? row.airDate : row.releaseDate
    const { at, precision } = watchedTime(watchedAt, released, now)
    const seconds = Math.max(0, row.runtime - (row.position ?? 0))
    return {
      id: randomUUID(),
      userId,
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

/**
 * Set the user's files in `files` completed, at `at` unless they changed
 * later. A file without progress starts at its end. One statement, so
 * every file gets the same time; reverseEpisodeOrder then counts the last
 * one as the latest for Play and next up.
 */
export async function completeFiles(
  tx: Tx | typeof db,
  userId: string,
  files: SQL | undefined,
  at: Date,
): Promise<void> {
  // ACCESS: files is keyed by a visible item or title checked by the playback procedure.
  await tx
    .insert(watchProgress)
    .select(
      tx
        .select({
          userId: sql`${userId}::uuid`.as("user_id"),
          mediaItemId: mediaItem.id,
          positionSeconds: sql`coalesce(${mediaItem.durationSeconds}, 0)`.as(
            "position_seconds",
          ),
          completed: sql`true`.as("completed"),
          updatedAt: sql`${at}::timestamptz`.as("updated_at"),
        })
        .from(mediaItem)
        .where(files),
    )
    .onConflictDoUpdate({
      target: [watchProgress.userId, watchProgress.mediaItemId],
      set: {
        completed: true,
        updatedAt: sql`greatest(${watchProgress.updatedAt}, excluded.updated_at)`,
      },
    })
}

/**
 * Runs `work` in a transaction that holds the user's lock on their watch
 * state, so marks, unmarks, and a player finishing a file take turns. Two
 * marks at once would both find the files unwatched and add a play each,
 * and a mark beside a report that finishes the file would read it
 * unwatched just before the report's completion lands.
 */
export async function withWatchLock<T>(
  userId: string,
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`marks:${userId}`}, 0))`,
    )
    return work(tx)
  })
}

/**
 * Mark the user's files in `files` watched, each at `watchedAt`. A play
 * an item gets goes on `preferred` when that's one of its files.
 */
export async function markWatched(
  userId: string,
  files: SQL | undefined,
  watchedAt: WatchedAt | undefined,
  preferred?: string,
): Promise<void> {
  await withWatchLock(userId, async (tx) => {
    await addMarkedPlays(tx, userId, files, watchedAt, preferred)
    await completeFiles(tx, userId, files, new Date())
  })
  queueRecommendations(userId)
}

/**
 * Mark the user's files in `files` unwatched: forget where they were, and
 * take back the plays marking them added.
 */
export async function markUnwatched(
  userId: string,
  files: SQL | undefined,
): Promise<void> {
  // ACCESS: files is keyed by a visible item or title checked by the playback procedure.
  const ids = db.select({ id: mediaItem.id }).from(mediaItem).where(files)
  await withWatchLock(userId, async (tx) => {
    await tx
      .delete(watchProgress)
      .where(
        and(
          eq(watchProgress.userId, userId),
          inArray(watchProgress.mediaItemId, ids),
        ),
      )
    await tx
      .delete(playbackSession)
      .where(
        and(
          eq(playbackSession.userId, userId),
          eq(playbackSession.marked, true),
          inArray(playbackSession.mediaItemId, ids),
        ),
      )
  })
  queueRecommendations(userId)
}
