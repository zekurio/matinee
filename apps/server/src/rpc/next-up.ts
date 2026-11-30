// Files without episode numbers sort after the numbered ones.
export const UNNUMBERED_POSITION = 2147483647

// Page size for `home.nextUp` keyset pagination. Small enough to avoid pulling
// whole multi-hundred-episode shows when the next episode is right after the
// last finished one, while looping with no upper cap when many files sit in
// between.
export const NEXT_UP_PAGE_SIZE = 50

/** Keyset cursor matching `episodeOrder` plus `id` tie-breaker. */
export type NextUpCursor = {
  id: string
  seasonNumber: number | null
  episodeNumber: number | null
  relativePath: string
}

/** A main file after `lastFinished`, with the viewer's watch state on it. */
export type NextUpCandidate = NextUpCursor & {
  /** `true` completed, `false` in progress, `null` unstarted. */
  completed: boolean | null
  /** True when a completed file has an active mid-rewatch position (Continue Watching owns it). */
  rewatching?: boolean
  /** When this file was last completed, used to advance Next Up during rewatches. */
  completedAt?: Date | null
}

/** Folder depth of a relative path, matching SQL `episodeOrder` depth. */
export function pathDepth(relativePath: string): number {
  let depth = 0
  for (let i = 0; i < relativePath.length; i++) {
    if (relativePath[i] === "/") depth++
  }
  return depth
}

function sameNumberedEpisode(a: NextUpCursor, b: NextUpCursor): boolean {
  return (
    a.seasonNumber !== null &&
    a.episodeNumber !== null &&
    a.seasonNumber === b.seasonNumber &&
    a.episodeNumber === b.episodeNumber
  )
}

function episodeKey(file: NextUpCursor): string {
  return file.seasonNumber !== null && file.episodeNumber !== null
    ? `${file.seasonNumber}x${file.episodeNumber}`
    : `file:${file.id}`
}

type Resolution =
  | { status: "found"; item: NextUpCandidate }
  | { status: "in-progress" }
  | { status: "all-watched" }

type EpisodeState = {
  completed: boolean
  inProgress: boolean
  lastCompletedAt: Date | null
}

/**
 * Resolve the next-up candidate from a complete prefix of episodes (every
 * version of every numbered episode in `candidates` must be present).
 *
 * Skips sibling versions of `lastFinished` and any episode considered finished.
 * When `rewatchAfter` is set (the show is being rewatched after finishing an
 * episode at `rewatchAfter`), a subsequent completed episode counts as finished
 * only if it was completed at or after `rewatchAfter`; an older completion is
 * surfaced again as the next rewatch episode unless actively mid-rewatch.
 */
function resolveNextUp(
  lastFinished: NextUpCursor,
  candidates: readonly NextUpCandidate[],
  showSpecials: boolean,
  rewatchAfter?: Date,
): Resolution {
  const shown = showSpecials
    ? candidates
    : candidates.filter((candidate) => candidate.seasonNumber !== 0)

  const episodes = new Map<string, EpisodeState>()
  for (const candidate of shown) {
    if (candidate.completed === null) continue
    const key = episodeKey(candidate)
    const state = episodes.get(key) ?? {
      completed: false,
      inProgress: false,
      lastCompletedAt: null,
    }
    if (candidate.completed === false || candidate.rewatching === true) {
      state.inProgress = true
    } else if (candidate.completed === true) {
      state.completed = true
      if (
        candidate.completedAt &&
        (!state.lastCompletedAt ||
          candidate.completedAt.getTime() > state.lastCompletedAt.getTime())
      ) {
        state.lastCompletedAt = candidate.completedAt
      }
    }
    episodes.set(key, state)
  }

  const isDone = (state: EpisodeState | undefined): boolean => {
    if (!state || state.inProgress || !state.completed) return false
    if (rewatchAfter && state.lastCompletedAt) {
      return state.lastCompletedAt.getTime() >= rewatchAfter.getTime()
    }
    return true
  }

  const next = shown.find(
    (candidate) =>
      !sameNumberedEpisode(candidate, lastFinished) &&
      !isDone(episodes.get(episodeKey(candidate))),
  )
  if (!next) return { status: "all-watched" }
  if (episodes.get(episodeKey(next))?.inProgress) {
    return { status: "in-progress" }
  }
  return { status: "found", item: next }
}

export type NextUpOptions = {
  showSpecials?: boolean
  /**
   * When set, `lastFinished` is a rewatch completed at this instant, so
   * subsequent episodes completed strictly before `rewatchAfter` qualify as
   * Next Up.
   */
  rewatchAfter?: Date
}

/**
 * Pick the next unstarted (or due-for-rewatch) episode after `lastFinished`
 * from an ordered list of main files. Returns `null` if the next candidate
 * episode is in progress (Continue Watching owns it) or every file after
 * `lastFinished` is already completed.
 */
export function pickNextUp(
  lastFinished: NextUpCursor,
  candidates: readonly NextUpCandidate[],
  options: NextUpOptions = {},
): NextUpCandidate | null {
  const result = resolveNextUp(
    lastFinished,
    candidates,
    options.showSpecials ?? true,
    options.rewatchAfter,
  )
  return result.status === "found" ? result.item : null
}

async function walkNextUp(
  lastFinished: NextUpCursor,
  fetchPage: (
    cursor: NextUpCursor,
    limit: number,
  ) => Promise<readonly NextUpCandidate[]>,
  pageSize: number,
  showSpecials: boolean,
  rewatchAfter?: Date,
): Promise<Resolution> {
  let cursor = lastFinished
  let pending: NextUpCandidate[] = []

  while (true) {
    const batch = await fetchPage(cursor, pageSize)
    const hasMore = batch.length >= pageSize
    const tail = batch.at(-1)
    const combined = pending.length > 0 ? [...pending, ...batch] : [...batch]

    let decided: NextUpCandidate[]
    if (
      hasMore &&
      tail &&
      tail.seasonNumber !== null &&
      tail.episodeNumber !== null
    ) {
      decided = []
      pending = []
      for (const row of combined) {
        if (sameNumberedEpisode(row, tail)) {
          if (!sameNumberedEpisode(row, lastFinished)) pending.push(row)
        } else {
          decided.push(row)
        }
      }
    } else {
      decided = combined
      pending = []
    }

    const result = resolveNextUp(
      lastFinished,
      decided,
      showSpecials,
      rewatchAfter,
    )
    if (result.status === "found" || result.status === "in-progress") {
      return result
    }
    if (!hasMore || !tail) return { status: "all-watched" }
    cursor = tail
  }
}

/**
 * Walk pages of main files after `lastFinished` without an upper cap until the
 * first non-completed episode is unambiguously resolved. Holds back the
 * numbered episode at the end of a full page so alternate versions split
 * across a page boundary are always evaluated together.
 *
 * When `rewatchFallback` is provided and every subsequent episode is already
 * completed (none in progress), retries with `rewatchAfter: rewatchFallback` so
 * rewatching an earlier episode of a finished show surfaces the following
 * episode.
 */
export async function findNextUp(
  lastFinished: NextUpCursor,
  fetchPage: (
    cursor: NextUpCursor,
    limit: number,
  ) => Promise<readonly NextUpCandidate[]>,
  options: NextUpOptions & { pageSize?: number; rewatchFallback?: Date } = {},
): Promise<NextUpCandidate | null> {
  const pageSize = Math.max(1, options.pageSize ?? NEXT_UP_PAGE_SIZE)
  const showSpecials = options.showSpecials ?? true
  const primary = await walkNextUp(
    lastFinished,
    fetchPage,
    pageSize,
    showSpecials,
    options.rewatchAfter,
  )
  if (primary.status === "found") return primary.item
  if (primary.status === "in-progress") return null
  if (!options.rewatchAfter && options.rewatchFallback) {
    const rewatch = await walkNextUp(
      lastFinished,
      fetchPage,
      pageSize,
      showSpecials,
      options.rewatchFallback,
    )
    return rewatch.status === "found" ? rewatch.item : null
  }
  return null
}
