import type { ResumeSettings } from "@matinee/contracts"

/*
 * Jellyfin's resume rules (UserDataManager.UpdatePlayState) as pure
 * functions, so the server applies them the same way to a player's report,
 * a play made offline, and what a download keeps for playing offline.
 */

/**
 * Under this much playing, a sitting didn't really play: the stream failed
 * to load, or the person backed out before the player reached the resume
 * point it opened at. Its closing report is an ordinary one then, as
 * Jellyfin ignores a failed playback's stop, so it can't wipe a resume
 * point it never got to.
 */
const PLAYED_SECONDS_TO_CLOSE = 2

/** A player's report, as `playback.report` takes it. */
export type ResumeReport = {
  positionSeconds: number
  /** Time spent playing in the sitting so far; unknown counts as none. */
  playedSeconds?: number | undefined
  closed?: boolean | undefined
}

/**
 * What a report does to the file's progress, in a file of `duration`
 * seconds:
 *
 * - `clear`: nothing to resume. An unfinished file leaves Continue
 *   Watching; a finished one stays finished, from the start.
 * - `complete`: the file is watched.
 * - `save`: the position is the file's resume point.
 * - `skip`: nothing changes.
 *
 * Up to the start share there's nothing to resume, and past the end share,
 * or in the last second, the file is watched. `resumeMarks` hands a client
 * the same seconds, so what it decides offline agrees with the server.
 * Each boundary is on the near side: a stop exactly on the start share
 * leaves nothing to resume, and one exactly on the end isn't watched yet.
 *
 * Only the report that ends a sitting that played (`closed`, with
 * `playedSeconds`) clears, as only Jellyfin's stop report applies these
 * rules: a player reports a position near the start before it reaches the
 * resume point it opened at, and that report must not wipe it. For the same
 * reason a short file counts as watched only when such a sitting ends;
 * until then its position is kept. The web player never reports a position
 * of 0, so only another client's closing report clears at the start.
 *
 * Any other report saves where it is, even before the resume point kept:
 * the last report wins, as in Jellyfin, so a person who seeks back and
 * stops there resumes there.
 */
export function resumeDecision(
  report: ResumeReport,
  duration: number | null,
  settings: ResumeSettings,
): "clear" | "complete" | "save" | "skip" {
  const position = report.positionSeconds
  const closed =
    (report.closed ?? false) &&
    (report.playedSeconds ?? 0) >= PLAYED_SECONDS_TO_CLOSE
  const at = shares(duration, settings)
  // A file whose runtime isn't known is never watched by playing it.
  if (!at) {
    if (position > 0) return "save"
    return closed ? "clear" : "skip"
  }
  if (position <= at.start) return closed ? "clear" : "skip"
  if (position > at.end) return "complete"
  // Past the start share, a short file has nothing between it and watched.
  if (at.short) return closed ? "complete" : "save"
  return "save"
}

/**
 * Where a stop at the end of a sitting lands in a file of `duration`
 * seconds: past `resumeFrom` it leaves a resume point, and past
 * `watchedFrom` it counts as watched, as `resumeDecision` has it. A client
 * that decides offline reads them. Null when the runtime isn't known.
 */
export function resumeMarks(
  duration: number | null,
  settings: ResumeSettings,
): { resumeFrom: number; watchedFrom: number } | null {
  const at = shares(duration, settings)
  if (!at) return null
  return { resumeFrom: at.start, watchedFrom: at.short ? at.start : at.end }
}

/**
 * The seconds the shares fall on: up to `start` there's nothing to resume,
 * and past `end`, the end share or the last second, the file is watched.
 * A short file has no resume point between them.
 */
function shares(duration: number | null, settings: ResumeSettings) {
  if (duration === null || duration <= 0) return null
  const start = (duration * settings.minPercent) / 100
  const end = Math.min((duration * settings.maxPercent) / 100, duration - 1)
  return {
    start,
    end: Math.max(start, end),
    short: duration < settings.minDurationSeconds,
  }
}
