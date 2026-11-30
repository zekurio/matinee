import assert from "node:assert/strict"
import test from "node:test"

import { DEFAULT_PLAYBACK_RULES, PlaybackRules } from "@matinee/contracts"

// playback-rules imports settings-store -> db -> env.ts, which checks DATABASE_URL.
process.env.DATABASE_URL ??= "postgres://matinee@localhost/matinee"

const {
  capWatchedSeconds,
  cutoffDate,
  isMidRewatch,
  isResumableProgress,
  isWatchedPosition,
  maxSessionWatchSeconds,
  resumeThreshold,
  watchedRatioOf,
} = await import("./playback-rules")

test("PlaybackRules schema validates boundaries and rejects invalid thresholds", () => {
  assert.equal(PlaybackRules.safeParse(DEFAULT_PLAYBACK_RULES).success, true)

  const minValid = PlaybackRules.safeParse({
    watchedPercent: 50,
    resumeMinSeconds: 5,
    playMinSeconds: 10,
    continueWatchingCutoffDays: 1,
    nextUpCutoffDays: 1,
  })
  assert.equal(minValid.success, true)

  const maxValid = PlaybackRules.safeParse({
    watchedPercent: 99,
    resumeMinSeconds: 600,
    playMinSeconds: 600,
    continueWatchingCutoffDays: 3650,
    nextUpCutoffDays: 3650,
  })
  assert.equal(maxValid.success, true)

  // Out of bounds or non-integer values are rejected.
  assert.equal(
    PlaybackRules.safeParse({ ...DEFAULT_PLAYBACK_RULES, watchedPercent: 49 })
      .success,
    false,
  )
  assert.equal(
    PlaybackRules.safeParse({ ...DEFAULT_PLAYBACK_RULES, watchedPercent: 100 })
      .success,
    false,
  )
  assert.equal(
    PlaybackRules.safeParse({ ...DEFAULT_PLAYBACK_RULES, resumeMinSeconds: 4 })
      .success,
    false,
  )
  assert.equal(
    PlaybackRules.safeParse({
      ...DEFAULT_PLAYBACK_RULES,
      resumeMinSeconds: 601,
    }).success,
    false,
  )
  assert.equal(
    PlaybackRules.safeParse({ ...DEFAULT_PLAYBACK_RULES, playMinSeconds: 9 })
      .success,
    false,
  )
  assert.equal(
    PlaybackRules.safeParse({
      ...DEFAULT_PLAYBACK_RULES,
      continueWatchingCutoffDays: 0,
    }).success,
    false,
  )
  assert.equal(
    PlaybackRules.safeParse({
      ...DEFAULT_PLAYBACK_RULES,
      nextUpCutoffDays: 3651,
    }).success,
    false,
  )
  assert.equal(
    PlaybackRules.safeParse({
      ...DEFAULT_PLAYBACK_RULES,
      watchedPercent: 92.5,
    }).success,
    false,
  )
})

test("resumeThreshold and isWatchedPosition honor configured thresholds", () => {
  const custom = {
    ...DEFAULT_PLAYBACK_RULES,
    watchedPercent: 80,
    resumeMinSeconds: 60,
  }
  assert.equal(watchedRatioOf(custom), 0.8)
  // Full-length video uses the configured minimum.
  assert.equal(resumeThreshold(3600, custom), 60)
  // Very short clip scales down to 10% of duration.
  assert.equal(resumeThreshold(120, custom), 12)
  assert.equal(resumeThreshold(null, custom), 60)

  assert.equal(isWatchedPosition(799, 1000, custom), false)
  assert.equal(isWatchedPosition(800, 1000, custom), true)
  assert.equal(isWatchedPosition(800, 0, custom), false)
  assert.equal(isWatchedPosition(800, null, custom), false)
})

test("isResumableProgress and isMidRewatch handle first watch, finished, and rewatch", () => {
  const rules = DEFAULT_PLAYBACK_RULES
  const duration = 3600

  // Unfinished: below resume threshold is not resumable.
  assert.equal(
    isResumableProgress(
      { positionSeconds: 20, completed: false },
      duration,
      rules,
    ),
    false,
  )
  // Unfinished: between resume threshold and watched threshold is resumable.
  assert.equal(
    isResumableProgress(
      { positionSeconds: 600, completed: false },
      duration,
      rules,
    ),
    true,
  )
  assert.equal(
    isMidRewatch({ positionSeconds: 600, completed: false }, duration, rules),
    false,
  )

  // Completed with reset position (0s): not resumable, not mid-rewatch.
  assert.equal(
    isResumableProgress(
      { positionSeconds: 0, completed: true },
      duration,
      rules,
    ),
    false,
  )
  assert.equal(
    isMidRewatch({ positionSeconds: 0, completed: true }, duration, rules),
    false,
  )

  // Legacy completed row resting past watchedPercent: not mid-rewatch.
  assert.equal(
    isResumableProgress(
      { positionSeconds: 3400, completed: true },
      duration,
      rules,
    ),
    false,
  )
  assert.equal(
    isMidRewatch({ positionSeconds: 3400, completed: true }, duration, rules),
    false,
  )

  // Active mid-rewatch: completed is true and position sits in [resumeThreshold, watchedPercent).
  assert.equal(
    isResumableProgress(
      { positionSeconds: 1200, completed: true },
      duration,
      rules,
    ),
    true,
  )
  assert.equal(
    isMidRewatch({ positionSeconds: 1200, completed: true }, duration, rules),
    true,
  )
})

test("runaway watch-time guard caps session watch time to max(duration * 2, 1800)", () => {
  // 2-hour movie -> cap is 4 hours (14400s), even if wall-clock ran overnight.
  assert.equal(maxSessionWatchSeconds(7200), 14400)
  assert.equal(capWatchedSeconds(20000, 40000, 7200), 14400)
  assert.equal(capWatchedSeconds(5400, 5500, 7200), 5400)
  // Wall-clock elapsed + slack still bounds runaway reports within duration cap.
  assert.equal(capWatchedSeconds(5400, 600, 7200, 30), 630)

  // 5-minute clip -> floor of 1800s (30 minutes).
  assert.equal(maxSessionWatchSeconds(300), 1800)
  assert.equal(capWatchedSeconds(5000, 6000, 300), 1800)

  // Unknown duration -> no duration cap; wall-clock cap applies.
  assert.equal(maxSessionWatchSeconds(null), null)
  assert.equal(maxSessionWatchSeconds(0), null)
  assert.equal(capWatchedSeconds(3000, 1000, null, 30), 1030)

  // Negative input clamps to 0.
  assert.equal(capWatchedSeconds(-10, 100, 3600), 0)
})

test("cutoffDate returns null when unlimited and shifts back by N days otherwise", () => {
  const now = new Date("2026-06-15T12:00:00Z")
  assert.equal(cutoffDate(null, now), null)
  assert.equal(cutoffDate(30, now)?.toISOString(), "2026-05-16T12:00:00.000Z")
})
