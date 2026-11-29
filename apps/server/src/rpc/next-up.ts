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

/**
 * Resolve the next-up candidate from a complete prefix of episodes (every
 * version of every numbered episode in `candidates` must be present).
 *
 * Skips sibling versions of `lastFinished` and any episode where at least one
 * version is completed. Stops at the first non-completed episode: returns
 * `"in-progress"` if any version of it is started (so Continue Watching owns
 * it), or `"found"` with its first file otherwise.
 */
function resolveNextUp(
  lastFinished: NextUpCursor,
  candidates: readonly NextUpCandidate[],
  showSpecials: boolean,
): Resolution {
  const shown = showSpecials
    ? candidates
    : candidates.filter((candidate) => candidate.seasonNumber !== 0)

  // An episode is completed when any version of it is, and started when any
  // version has a watch_progress row.
  const episodes = new Map<string, boolean>()
  for (const candidate of shown) {
    if (candidate.completed === null) continue
    const key = episodeKey(candidate)
    episodes.set(key, candidate.completed || episodes.get(key) === true)
  }

  const next = shown.find(
    (candidate) =>
      !sameNumberedEpisode(candidate, lastFinished) &&
      episodes.get(episodeKey(candidate)) !== true,
  )
  if (!next) return { status: "all-watched" }
  if (episodes.has(episodeKey(next))) return { status: "in-progress" }
  return { status: "found", item: next }
}

/**
 * Pick the next unstarted episode after `lastFinished` from an ordered list of
 * main files. Returns `null` if the next non-completed episode is in progress
 * or every file after `lastFinished` is already completed.
 */
export function pickNextUp(
  lastFinished: NextUpCursor,
  candidates: readonly NextUpCandidate[],
  options: { showSpecials?: boolean } = {},
): NextUpCandidate | null {
  const result = resolveNextUp(
    lastFinished,
    candidates,
    options.showSpecials ?? true,
  )
  return result.status === "found" ? result.item : null
}

/**
 * Walk pages of main files after `lastFinished` without an upper cap until the
 * first non-completed episode is unambiguously resolved. Holds back the
 * numbered episode at the end of a full page so alternate versions split
 * across a page boundary are always evaluated together.
 */
export async function findNextUp(
  lastFinished: NextUpCursor,
  fetchPage: (
    cursor: NextUpCursor,
    limit: number,
  ) => Promise<readonly NextUpCandidate[]>,
  options: { pageSize?: number; showSpecials?: boolean } = {},
): Promise<NextUpCandidate | null> {
  const pageSize = Math.max(1, options.pageSize ?? NEXT_UP_PAGE_SIZE)
  const showSpecials = options.showSpecials ?? true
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

    const result = resolveNextUp(lastFinished, decided, showSpecials)
    if (result.status === "found") return result.item
    if (result.status === "in-progress") return null
    if (!hasMore || !tail) return null
    cursor = tail
  }
}
