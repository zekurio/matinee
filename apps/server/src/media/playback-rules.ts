import { DEFAULT_PLAYBACK_RULES, PlaybackRules } from "@matinee/contracts"

import { defineSettingStore } from "../settings-store"

/*
 * Configurable server-wide playback, watch-completion, play-counting, and
 * Home staleness rules, stored in the `setting` table under `playback_rules`.
 * Loaded once and cached in memory; saving replaces the cached value.
 */

const store = defineSettingStore<PlaybackRules>({
  key: "playback_rules",
  label: "playback rules",
  schema: PlaybackRules.partial(),
  defaults: () => DEFAULT_PLAYBACK_RULES,
})

/** Active playback rules: saved overrides merged over defaults. */
export function playbackRules(): Promise<PlaybackRules> {
  return store.read()
}

/** Save updated playback rules and refresh the in-memory cache. */
export function savePlaybackRules(
  input: PlaybackRules,
): Promise<PlaybackRules> {
  return store.save(input)
}

/** Completion ratio (0.5..0.99) derived from `watchedPercent`. */
export function watchedRatioOf(
  rules: Pick<PlaybackRules, "watchedPercent">,
): number {
  return rules.watchedPercent / 100
}

/**
 * Minimum playback position in seconds before saving a resume point. Short
 * clips use 10% of their duration so a 2-minute clip still resumes cleanly.
 */
export function resumeThreshold(
  durationSeconds: number | null,
  rules: Pick<PlaybackRules, "resumeMinSeconds">,
): number {
  return durationSeconds !== null && durationSeconds > 0
    ? Math.min(rules.resumeMinSeconds, durationSeconds * 0.1)
    : rules.resumeMinSeconds
}

/** Whether `positionSeconds` crosses the configured watched threshold. */
export function isWatchedPosition(
  positionSeconds: number,
  durationSeconds: number | null,
  rules: Pick<PlaybackRules, "watchedPercent">,
): boolean {
  return (
    durationSeconds !== null &&
    durationSeconds > 0 &&
    positionSeconds / durationSeconds >= watchedRatioOf(rules)
  )
}

/**
 * Whether a stored `watch_progress` row should appear in Continue Watching and
 * resume playback. Completed items qualify only when actively mid-rewatch:
 * at or past `resumeThreshold` and strictly below `duration * watchedRatio`
 * (finishing a rewatch or marking watched resets `positionSeconds` to 0).
 */
export function isResumableProgress(
  progress: { positionSeconds: number; completed: boolean },
  durationSeconds: number | null,
  rules: Pick<PlaybackRules, "watchedPercent" | "resumeMinSeconds">,
): boolean {
  if (progress.positionSeconds < resumeThreshold(durationSeconds, rules)) {
    return false
  }
  if (!progress.completed) return true
  return (
    durationSeconds !== null &&
    durationSeconds > 0 &&
    progress.positionSeconds < durationSeconds * watchedRatioOf(rules)
  )
}

/** Whether a completed item has an active mid-rewatch resume position. */
export function isMidRewatch(
  progress: { positionSeconds: number; completed: boolean },
  durationSeconds: number | null,
  rules: Pick<PlaybackRules, "watchedPercent" | "resumeMinSeconds">,
): boolean {
  return (
    progress.completed && isResumableProgress(progress, durationSeconds, rules)
  )
}

/**
 * Maximum plausible watch time for a single session of a file whose duration
 * is known: `max(duration * 2, 1800)` seconds (guards against looped players
 * left open overnight). Null when the file's duration is unknown.
 */
export function maxSessionWatchSeconds(
  durationSeconds: number | null,
): number | null {
  if (durationSeconds === null || durationSeconds <= 0) return null
  return Math.max(durationSeconds * 2, 1800)
}

/**
 * Cap a reported session `playedSeconds` against both wall-clock elapsed time
 * (plus `slackSeconds`) and the duration-based runaway guard.
 */
export function capWatchedSeconds(
  playedSeconds: number,
  elapsedSeconds: number,
  durationSeconds: number | null,
  slackSeconds = 30,
): number {
  const wallCap = Math.max(0, elapsedSeconds) + slackSeconds
  const durationCap = maxSessionWatchSeconds(durationSeconds)
  const cap = durationCap === null ? wallCap : Math.min(wallCap, durationCap)
  return Math.max(0, Math.min(playedSeconds, cap))
}

/** Staleness cutoff instant `days` ago, or null when unlimited. */
export function cutoffDate(days: number | null, now = new Date()): Date | null {
  if (days === null) return null
  return new Date(now.getTime() - days * 86_400_000)
}
