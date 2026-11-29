/**
 * Pure release-date and waiting-for-release rules shared by the Radarr
 * and Sonarr adapters, request availability, and request lifecycle state.
 */

const ISO_DAY = /^(\d{4}-\d{2}-\d{2})/

/** Extracts a `YYYY-MM-DD` day from an ISO date or UTC timestamp, or null. */
export function isoDay(value: string | null | undefined): string | null {
  if (!value) return null
  const match = ISO_DAY.exec(value)
  return match?.[1] ?? null
}

/** Today in UTC as `YYYY-MM-DD`. */
export function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10)
}

/** Whether `releaseDate` names a day strictly after today (UTC). */
export function isReleaseAhead(
  releaseDate: string | null | undefined,
  now = Date.now(),
): boolean {
  const day = isoDay(releaseDate)
  return day !== null && day > utcDay(now)
}

/** Whether a request or season is still waiting for its release or air date. */
export function isWaitingForRelease(
  input: { waitingForRelease: boolean; releaseDate: string | null },
  now = Date.now(),
): boolean {
  return input.waitingForRelease || isReleaseAhead(input.releaseDate, now)
}

export type ReleaseWait = {
  waitingForRelease: boolean
  /** `YYYY-MM-DD` release or air date while waiting, or null when TBA. */
  releaseDate: string | null
}

/**
 * Whether a Radarr movie is waiting for release and which date to show.
 * Active transfers or a file on disk always end the release wait.
 */
export function radarrRelease(
  movie:
    | {
        isAvailable: boolean
        hasFile?: boolean
        inCinemas?: string | null
        digitalRelease?: string | null
        physicalRelease?: string | null
        releaseDate?: string | null
      }
    | null
    | undefined,
  activeDownloads: number,
  now = Date.now(),
): ReleaseWait {
  if (!movie || activeDownloads > 0 || movie.hasFile || movie.isAvailable) {
    return { waitingForRelease: false, releaseDate: null }
  }
  const today = utcDay(now)
  const homeDates = [
    isoDay(movie.digitalRelease),
    isoDay(movie.physicalRelease),
  ].filter((day): day is string => day !== null && day > today)
  homeDates.sort()
  const cinema = isoDay(movie.inCinemas)
  const fallback =
    isoDay(movie.digitalRelease) ??
    isoDay(movie.physicalRelease) ??
    cinema ??
    isoDay(movie.releaseDate)
  const releaseDate =
    homeDates[0] ?? (cinema && cinema > today ? cinema : fallback)
  return { waitingForRelease: true, releaseDate }
}

/**
 * Whether a Sonarr show or season is waiting for release and which date
 * to show. Handles dated future episodes, TBA episodes with no air date,
 * and announced seasons with no episodes listed yet.
 */
export function sonarrRelease(
  input: {
    status?: string | null
    firstAired?: string | null
    seriesNextAiring?: string | null
    seasonNumber: number | null
    stats?: {
      nextAiring?: string | null
      episodeFileCount?: number
      episodeCount?: number
      totalEpisodeCount?: number
    } | null
    /**
     * Missing (without file) episodes for this scope when already fetched.
     * Omit when evaluating from `GET series` summary stats alone.
     */
    missingEpisodes?: readonly { airDateUtc?: string | null }[]
    activeDownloads: number
  },
  now = Date.now(),
): ReleaseWait {
  if (input.activeDownloads > 0) {
    return { waitingForRelease: false, releaseDate: null }
  }
  const today = utcDay(now)
  const seriesFallback =
    input.seasonNumber === null || input.seasonNumber === 1
      ? (isoDay(input.seriesNextAiring) ?? isoDay(input.firstAired))
      : null
  const statNext = isoDay(input.stats?.nextAiring)
  const fallbackDate = (candidate: string | null) =>
    candidate && candidate >= today ? candidate : null

  if (input.missingEpisodes !== undefined) {
    const hasAiredMissing = input.missingEpisodes.some((ep) => {
      if (!ep.airDateUtc) return false
      const at = Date.parse(ep.airDateUtc)
      return Number.isFinite(at) && at <= now
    })
    if (hasAiredMissing) {
      return { waitingForRelease: false, releaseDate: null }
    }
    const futureTimes = input.missingEpisodes
      .flatMap((ep) => {
        if (!ep.airDateUtc) return []
        const at = Date.parse(ep.airDateUtc)
        return Number.isFinite(at) && at > now ? [ep.airDateUtc] : []
      })
      .sort()
    if (input.missingEpisodes.length > 0) {
      // Every missing episode is either in the future or TBA (no airDateUtc).
      const releaseDate =
        isoDay(futureTimes[0]) ??
        fallbackDate(statNext) ??
        fallbackDate(seriesFallback)
      return { waitingForRelease: true, releaseDate }
    }
    // No missing episodes: either files are already on disk, or this is an
    // announced season with 0 episodes listed in Sonarr yet.
    const files = input.stats?.episodeFileCount ?? 0
    if (files > 0) return { waitingForRelease: false, releaseDate: null }
    const aired = input.stats?.episodeCount
    if (input.status === "upcoming" || aired === 0) {
      return {
        waitingForRelease: true,
        releaseDate: fallbackDate(statNext) ?? fallbackDate(seriesFallback),
      }
    }
    return { waitingForRelease: false, releaseDate: null }
  }

  // Summary-only mode from `GET series` season statistics.
  const files = input.stats?.episodeFileCount ?? 0
  const aired = input.stats?.episodeCount ?? 0
  if (files === 0 && (aired === 0 || input.status === "upcoming")) {
    return {
      waitingForRelease: true,
      releaseDate: fallbackDate(statNext) ?? fallbackDate(seriesFallback),
    }
  }
  return { waitingForRelease: false, releaseDate: null }
}
