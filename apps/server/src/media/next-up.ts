/*
 * Jellyfin's Next Up rules (NextUpService, TVSeriesManager): a show goes
 * on after the furthest episode the user watched, not the latest, and
 * leaves Next Up once they haven't played it for the account's
 * `nextUpDays`.
 */

const DAY_MS = 24 * 3_600_000

/**
 * The oldest last play that keeps a show in Next Up, for an account's
 * `nextUpDays`. 0 is no limit, as in jellyfin-web.
 */
export function nextUpSince(days: number, now: Date): Date {
  return days > 0 ? new Date(now.getTime() - days * DAY_MS) : new Date(0)
}

type Numbered = { seasonNumber: number | null; episodeNumber: number | null }

/** How far in a file is: season, then episode, a missing number least. */
function rank(file: Numbered, index: number): number[] {
  return [file.seasonNumber ?? -1, file.episodeNumber ?? -1, index]
}

function further(a: readonly number[], b: readonly number[]): boolean {
  for (const [i, value] of a.entries()) {
    const other = b[i] ?? value
    if (value !== other) return value > other
  }
  return false
}

/**
 * Of a title's `items`, each its versions in episode order, the index of
 * the watched one furthest in, by season and then episode, which Next Up
 * and Play go on after. Numbered files are further than ones without
 * numbers. Specials count only when they're all the user watched; then
 * they rank the same way among themselves. Undefined when nothing of
 * `watched` is left.
 */
export function furthestWatched(
  items: readonly (readonly Numbered[])[],
  watched: ReadonlySet<number>,
): number | undefined {
  let best: { key: number[]; special: boolean } | undefined
  for (const index of watched) {
    const file = items[index]?.[0]
    if (!file) continue
    const special = file.seasonNumber === 0
    const key = rank(file, index)
    if (
      !best ||
      (best.special && !special) ||
      (best.special === special && further(key, best.key))
    ) {
      best = { key, special }
    }
  }
  return best?.key[2]
}
