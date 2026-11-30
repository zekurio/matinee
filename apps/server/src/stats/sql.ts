import { DEFAULT_PLAYBACK_RULES } from "@matinee/contracts"
import { mediaItem, playbackSession } from "@matinee/db"
import { type SQL, sql } from "drizzle-orm"

/** A file's length: the player's measure, else ffprobe's. */
export const fileDuration = sql`coalesce(${mediaItem.durationSeconds}, (${mediaItem.probe} -> 'format' ->> 'durationSeconds')::double precision)`

/** A session counts as a play once it played at least `playMinSeconds` or completed. */
export function isPlayFor(
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): SQL {
  return sql`(${playbackSession.watchedSeconds} >= ${playMinSeconds} or ${playbackSession.completed})`
}

export const isPlay = isPlayFor()

export function watchedSum() {
  return sql<number>`coalesce(sum(${playbackSession.watchedSeconds}), 0)`.mapWith(
    Number,
  )
}

/** Sessions matching `filter` that count as plays under `playMinSeconds`. */
export function playCountFor(
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
  filter?: SQL,
) {
  const play = isPlayFor(playMinSeconds)
  const where = filter ? sql`${play} and ${filter}` : play
  return sql<number>`count(*) filter (where ${where})`.mapWith(Number)
}

/** Sessions matching `filter` that count as plays under the default threshold. */
export function playCount(filter?: SQL) {
  return playCountFor(DEFAULT_PLAYBACK_RULES.playMinSeconds, filter)
}
