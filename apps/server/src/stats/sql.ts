import { mediaItem, playbackSession } from "@matinee/db"
import { type SQL, sql } from "drizzle-orm"

import { itemKeySql } from "../media/versions"

// A session counts as a play past this, or once it reaches the end.
const PLAY_MIN_SECONDS = 60

/** A file's length: the player's measure, else ffprobe's. */
export const fileDuration = sql`coalesce(${mediaItem.durationSeconds}, (${mediaItem.probe} -> 'format' ->> 'durationSeconds')::double precision)`

export const isPlay = sql`(${playbackSession.watchedSeconds} >= ${PLAY_MIN_SECONDS} or ${playbackSession.completed})`

// The item a session's file is a version of, or null for an extra, which
// isn't an episode. Only shows' sessions ask, so no file is a movie's.
// ACCESS: Reads only the file a session of the user's own names, for its item.
const playedItem = sql`(
  select case when ${mediaItem.extra} then null else ${itemKeySql(mediaItem, sql`false`)} end
  from ${mediaItem}
  where ${mediaItem.id} = ${playbackSession.mediaItemId}
)`

/**
 * Episodes played to the end, each once however many of its versions
 * played. One whose file has gone for good drops out: its sessions name no
 * file to tell which episode they were, and counting each would count a
 * rewatch twice. It counts again if a file of it comes back. The item comes
 * from a subquery rather than a join, so only the finished episodes' files
 * are looked up, and the scan of sessions stays on the index alone.
 */
export function finishedEpisodes() {
  const s = playbackSession
  const done = sql`${s.completed} and ${s.titleKind} = 'show'`
  return sql<number>`count(distinct ${playedItem}) filter (where ${done})`.mapWith(
    Number,
  )
}

export function watchedSum() {
  return sql<number>`coalesce(sum(${playbackSession.watchedSeconds}), 0)`.mapWith(
    Number,
  )
}

/** Sessions matching `filter` that count as plays. */
export function playCount(filter?: SQL) {
  const where = filter ? sql`${isPlay} and ${filter}` : isPlay
  return sql<number>`count(*) filter (where ${where})`.mapWith(Number)
}
