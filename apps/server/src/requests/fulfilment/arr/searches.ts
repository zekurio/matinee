/**
 * How long after asking a connection to search for a title Matinee leaves
 * that title alone. A search asks every indexer, and Radarr and Sonarr
 * keep looking on their own through RSS sync after it, so a delivery sent
 * again soon after (a retry after a timeout, a connection that came back,
 * another ask for the same title) has nothing to add by searching again.
 */
export const SEARCH_COOLDOWN_MS = 30 * 60_000

/** Remembers when each key last searched, for `ms`. */
export function searchCooldown(ms: number, now: () => number = Date.now) {
  const last = new Map<string, number>()
  return {
    /** Whether `key` may search now. If it may, it counts as searched from now. */
    claim(key: string): boolean {
      const time = now()
      for (const [other, at] of last) if (time - at >= ms) last.delete(other)
      if (last.has(key)) return false
      last.set(key, time)
      return true
    },
  }
}
