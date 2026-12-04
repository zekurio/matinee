import { playbackSession } from "@matinee/db"
import { and, eq, sql } from "drizzle-orm"

import { db } from "../db"
import { dated, type DateWindow, dayRangeBounds, todayIn } from "./range"
import { isPlayFor } from "./sql"

/** Parse a `YYYY-MM-DD` day string into a UTC day number (days since Unix epoch). */
function dayIndex(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000)
}

/** Current and longest consecutive-day watch streaks. */
export type WatchStreaks = {
  currentStreak: number
  longestStreak: number
}

/**
 * Compute current and longest consecutive-day watch streaks from a sorted or
 * unsorted list of `YYYY-MM-DD` play days in the user's time zone.
 *
 * - `currentStreak`: length of the run reaching `today` or `yesterday`
 *   (independent of the requested display window, matching `leaderboard.ts`).
 * - `longestStreak`: longest run of consecutive play days inside `[firstDay, lastDay]`.
 */
export function computeStreaks(
  days: readonly string[],
  today: string,
  window: { firstDay?: string; lastDay?: string } = {},
): WatchStreaks {
  if (days.length === 0) return { currentStreak: 0, longestStreak: 0 }

  const unique = [...new Set(days)].sort()
  const todayIdx = dayIndex(today)
  const firstIdx =
    window.firstDay !== undefined ? dayIndex(window.firstDay) : -Infinity
  const lastIdx =
    window.lastDay !== undefined ? dayIndex(window.lastDay) : Infinity

  let currentStreak = 0
  let longestStreak = 0

  let runStart = dayIndex(unique[0]!)
  let runEnd = runStart

  const finishRun = () => {
    const length = runEnd - runStart + 1
    if (runEnd >= todayIdx - 1 && runEnd <= todayIdx) {
      currentStreak = Math.max(currentStreak, length)
    }
    const overlapStart = Math.max(runStart, firstIdx)
    const overlapEnd = Math.min(runEnd, lastIdx)
    if (overlapEnd >= overlapStart) {
      longestStreak = Math.max(longestStreak, overlapEnd - overlapStart + 1)
    }
  }

  for (let i = 1; i < unique.length; i++) {
    const next = dayIndex(unique[i]!)
    if (next === runEnd + 1) {
      runEnd = next
    } else {
      finishRun()
      runStart = next
      runEnd = next
    }
  }
  finishRun()

  return { currentStreak, longestStreak }
}

/**
 * Current and longest consecutive-day streaks for one profile (or
 * server-wide when `profileId` is undefined), computed in `zone`.
 */
export async function streaksOf(
  window: DateWindow,
  zone: string,
  profileId: string | undefined,
  playMinSeconds: number,
): Promise<WatchStreaks> {
  const localDay = sql<string>`to_char((${playbackSession.startedAt} at time zone ${zone})::date, 'YYYY-MM-DD')`
  const [[nowRow], dayRows] = await Promise.all([
    db.select({ today: todayIn(zone) }).from(sql`(select 1) as _`),
    db
      .selectDistinct({ day: localDay })
      .from(playbackSession)
      .where(
        and(
          profileId === undefined
            ? undefined
            : eq(playbackSession.profileId, profileId),
          isPlayFor(playMinSeconds),
          dated,
        ),
      ),
  ])
  const today = nowRow?.today ?? new Date().toISOString().slice(0, 10)
  const bounds = dayRangeBounds(window, today)
  return computeStreaks(
    dayRows.map((row) => row.day),
    today,
    bounds,
  )
}
