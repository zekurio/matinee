import { DEFAULT_PLAYBACK_RULES } from "@matinee/contracts"
import { mediaItem, playbackSession } from "@matinee/db"
import { eq, gte, type SQL, sql } from "drizzle-orm"

import { all, countWhere, either } from "../db"

/** A file's length: the player's measure, else ffprobe's. */
export const fileDuration = sql<
  number | null
>`coalesce(${mediaItem.durationSeconds}, (${mediaItem.probe} -> 'format' ->> 'durationSeconds')::double precision)`

/** A session counts as a play once it played at least `playMinSeconds` or completed. */
export function isPlayFor(
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): SQL {
  return either(
    gte(playbackSession.watchedSeconds, playMinSeconds),
    eq(playbackSession.completed, true),
  )
}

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
  const where = filter ? all(play, filter) : play
  return countWhere(where)
}
