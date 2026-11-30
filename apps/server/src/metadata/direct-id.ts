/*
 * Parse direct provider IDs pasted into Fix Match, such as `tmdb:603`,
 * `tvdb:81189`, `imdb:tt0133093`, `tt0133093`, provider URLs, or bare numbers.
 */

export type DirectLookup =
  | { kind: "tmdb"; id: string; explicit: true }
  | { kind: "tvdb"; id: string; explicit: true }
  | { kind: "imdb"; id: string; explicit: true }
  | { kind: "numeric"; id: string; explicit: false }

const TMDB_URL = /^https?:\/\/(?:www\.)?themoviedb\.org\/(?:movie|tv)\/(\d+)/i
const IMDB_URL = /^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d{5,12})\b/i
const TVDB_URL =
  /^https?:\/\/(?:www\.)?thetvdb\.com\/dereferrer\/(?:series|movie)\/(\d+)/i
const PREFIXED_NUMERIC = /^[[{]?\s*(tmdb|tvdb)\s*[:-]\s*(\d{1,10})\s*[\]}]?$/i
const PREFIXED_IMDB = /^[[{]?\s*imdb\s*[:-]\s*(tt\d{5,12})\s*[\]}]?$/i
const BARE_IMDB = /^(tt\d{5,12})$/i
const BARE_NUMERIC = /^(\d{1,10})$/

/**
 * Detect whether `raw` is a direct provider ID (or URL) rather than a title
 * search query. Pure numeric queries return `explicit: false` so callers can
 * combine direct ID lookup with text search for numeric titles like "1917".
 */
export function parseDirectLookup(raw: string): DirectLookup | null {
  const query = raw.trim()
  if (!query) return null

  const tmdbUrl = TMDB_URL.exec(query)
  if (tmdbUrl?.[1]) return { kind: "tmdb", id: tmdbUrl[1], explicit: true }

  const imdbUrl = IMDB_URL.exec(query)
  if (imdbUrl?.[1]) {
    return { kind: "imdb", id: imdbUrl[1].toLowerCase(), explicit: true }
  }

  const tvdbUrl = TVDB_URL.exec(query)
  if (tvdbUrl?.[1]) return { kind: "tvdb", id: tvdbUrl[1], explicit: true }

  const prefixed = PREFIXED_NUMERIC.exec(query)
  if (prefixed?.[1] && prefixed[2]) {
    const kind = prefixed[1].toLowerCase() === "tmdb" ? "tmdb" : "tvdb"
    return { kind, id: prefixed[2], explicit: true }
  }

  const prefixedImdb = PREFIXED_IMDB.exec(query)
  if (prefixedImdb?.[1]) {
    return { kind: "imdb", id: prefixedImdb[1].toLowerCase(), explicit: true }
  }

  const bareImdb = BARE_IMDB.exec(query)
  if (bareImdb?.[1]) {
    return { kind: "imdb", id: bareImdb[1].toLowerCase(), explicit: true }
  }

  const bareNumeric = BARE_NUMERIC.exec(query)
  if (bareNumeric?.[1]) {
    return { kind: "numeric", id: bareNumeric[1], explicit: false }
  }

  return null
}
