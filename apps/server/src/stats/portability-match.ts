import type { PlayPrecision } from "@matinee/contracts"

import {
  cleanId,
  cleanImdb,
  type NormalizedImportEntry,
  utcDay,
} from "./portability-parsers"

const DEDUPE_WINDOW_MS = 5 * 60_000

/** Library catalog snapshot used for matching imported watch history entries. */
export type LibraryMatchTitle = {
  id: string
  kind: "movie" | "show"
  name: string
  originalName: string | null
  year: number | null
  provider: string | null
  providerId: string | null
  externalIds: Record<string, string>
}

export type LibraryMatchItem = {
  id: string
  titleId: string | null
  seasonNumber: number | null
  episodeNumber: number | null
  runtimeSeconds: number
}

export type ExistingSessionKey = {
  mediaItemId: string
  at: Date
  precision: PlayPrecision
  completed: boolean
}

export type MatchedImportEntry = {
  entry: NormalizedImportEntry
  title: LibraryMatchTitle
  item: LibraryMatchItem
}

export type MatchImportResult = {
  matched: MatchedImportEntry[]
  unmatched: string[]
}

export type DedupeImportResult = {
  toImport: MatchedImportEntry[]
  skipped: number
}

function entryLabel(entry: NormalizedImportEntry): string {
  if (entry.season !== null && entry.episode !== null) {
    const s = String(entry.season).padStart(2, "0")
    const e = String(entry.episode).padStart(2, "0")
    return `${entry.title} S${s}E${e}`
  }
  return entry.year ? `${entry.title} (${entry.year})` : entry.title
}

/** Normalize a title for fallback matching when external IDs are missing. */
export function normalizeTitleName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function buildTitleMatcher(titles: readonly LibraryMatchTitle[]) {
  const byExternal = new Map<string, LibraryMatchTitle>()
  const byTitleYear = new Map<string, LibraryMatchTitle>()
  const byTitleOnly = new Map<string, LibraryMatchTitle[]>()

  const registerExternal = (key: string, row: LibraryMatchTitle) => {
    if (!byExternal.has(key)) byExternal.set(key, row)
  }
  const registerName = (rawName: string | null, row: LibraryMatchTitle) => {
    if (!rawName) return
    const norm = normalizeTitleName(rawName)
    if (!norm) return
    if (row.year !== null) {
      byTitleYear.set(`${row.kind}:${norm}:${row.year}`, row)
      if (!byTitleYear.has(`any:${norm}:${row.year}`)) {
        byTitleYear.set(`any:${norm}:${row.year}`, row)
      }
    }
    const kindKey = `${row.kind}:${norm}`
    byTitleOnly.set(kindKey, [...(byTitleOnly.get(kindKey) ?? []), row])
    const anyKey = `any:${norm}`
    byTitleOnly.set(anyKey, [...(byTitleOnly.get(anyKey) ?? []), row])
  }

  for (const row of titles) {
    const tmdb =
      cleanId(row.externalIds.tmdb) ??
      (row.provider === "tmdb" ? cleanId(row.providerId) : null)
    const tvdb =
      cleanId(row.externalIds.tvdb) ??
      (row.provider === "tvdb" ? cleanId(row.providerId) : null)
    const imdb = cleanImdb(row.externalIds.imdb)
    if (tmdb) {
      registerExternal(`tmdb:${row.kind}:${tmdb}`, row)
      registerExternal(`tmdb:any:${tmdb}`, row)
    }
    if (tvdb) {
      registerExternal(`tvdb:${row.kind}:${tvdb}`, row)
      registerExternal(`tvdb:any:${tvdb}`, row)
    }
    if (imdb) {
      registerExternal(`imdb:${row.kind}:${imdb}`, row)
      registerExternal(`imdb:any:${imdb}`, row)
    }
    registerName(row.name, row)
    registerName(row.originalName, row)
  }

  return (entry: NormalizedImportEntry): LibraryMatchTitle | undefined => {
    const kind =
      entry.kind ??
      (entry.season !== null && entry.episode !== null ? "show" : null)
    const kinds: readonly string[] = kind ? [kind, "any"] : ["any"]
    for (const scope of kinds) {
      if (entry.tmdb) {
        const hit = byExternal.get(`tmdb:${scope}:${entry.tmdb}`)
        if (hit) return hit
      }
      if (entry.tvdb) {
        const hit = byExternal.get(`tvdb:${scope}:${entry.tvdb}`)
        if (hit) return hit
      }
      if (entry.imdb) {
        const hit = byExternal.get(`imdb:${scope}:${entry.imdb}`)
        if (hit) return hit
      }
    }
    const norm = normalizeTitleName(entry.title)
    if (!norm) return undefined
    if (entry.year !== null) {
      for (const scope of kinds) {
        const hit = byTitleYear.get(`${scope}:${norm}:${entry.year}`)
        if (hit) return hit
      }
    }
    for (const scope of kinds) {
      const candidates = byTitleOnly.get(`${scope}:${norm}`)
      if (candidates && candidates.length === 1) return candidates[0]
    }
    return undefined
  }
}

/** Identify the subset of visible titles referenced by `entries` before loading items. */
export function matchedTitleIds(
  entries: readonly NormalizedImportEntry[],
  titles: readonly LibraryMatchTitle[],
): string[] {
  const findTitle = buildTitleMatcher(titles)
  const ids = new Set<string>()
  for (const entry of entries) {
    const hit = findTitle(entry)
    if (hit) ids.add(hit.id)
  }
  return [...ids]
}

/**
 * Match normalized import entries against visible library titles and main
 * media items by external IDs (TMDB, TVDB, IMDb) first, falling back to
 * normalized title + year.
 */
export function matchImportEntries(
  entries: readonly NormalizedImportEntry[],
  titles: readonly LibraryMatchTitle[],
  items: readonly LibraryMatchItem[],
): MatchImportResult {
  const findTitle = buildTitleMatcher(titles)
  const movieItemByTitle = new Map<string, LibraryMatchItem>()
  const episodeItemByKey = new Map<string, LibraryMatchItem>()
  for (const item of items) {
    if (!item.titleId) continue
    if (!movieItemByTitle.has(item.titleId)) {
      movieItemByTitle.set(item.titleId, item)
    }
    if (item.seasonNumber !== null && item.episodeNumber !== null) {
      const epKey = `${item.titleId}:${item.seasonNumber}x${item.episodeNumber}`
      if (!episodeItemByKey.has(epKey)) episodeItemByKey.set(epKey, item)
    }
  }

  const matched: MatchedImportEntry[] = []
  const unmatchedSet = new Set<string>()

  for (const entry of entries) {
    const foundTitle = findTitle(entry)
    if (!foundTitle) {
      unmatchedSet.add(entryLabel(entry))
      continue
    }
    const foundItem =
      foundTitle.kind === "show"
        ? entry.season !== null && entry.episode !== null
          ? episodeItemByKey.get(
              `${foundTitle.id}:${entry.season}x${entry.episode}`,
            )
          : undefined
        : movieItemByTitle.get(foundTitle.id)

    if (!foundItem) {
      unmatchedSet.add(entryLabel(entry))
      continue
    }
    matched.push({ entry, title: foundTitle, item: foundItem })
  }

  return { matched, unmatched: [...unmatchedSet] }
}

function isDuplicateSession(
  incoming: NormalizedImportEntry,
  existing: readonly ExistingSessionKey[],
): boolean {
  if (incoming.precision === "none" || incoming.watchedAt === null) {
    return existing.some((row) => row.completed)
  }
  const incomingDay = utcDay(incoming.watchedAt)
  for (const row of existing) {
    if (row.precision === "none") continue
    if (incoming.precision === "day" || row.precision === "day") {
      if (utcDay(row.at) === incomingDay) return true
    } else if (
      Math.abs(row.at.getTime() - incoming.watchedAt.getTime()) <=
      DEDUPE_WINDOW_MS
    ) {
      return true
    }
  }
  return false
}

/**
 * Filter matched import entries against existing sessions (and earlier entries
 * in the same batch) to prevent duplicate playback sessions.
 */
export function dedupeImportEntries(
  matched: readonly MatchedImportEntry[],
  existing: readonly ExistingSessionKey[],
  now = new Date(),
): DedupeImportResult {
  const byItem = new Map<string, ExistingSessionKey[]>()
  for (const row of existing) {
    const list = byItem.get(row.mediaItemId)
    if (list) list.push(row)
    else byItem.set(row.mediaItemId, [row])
  }

  const toImport: MatchedImportEntry[] = []
  let skipped = 0

  for (const match of matched) {
    const list = byItem.get(match.item.id) ?? []
    if (isDuplicateSession(match.entry, list)) {
      skipped++
      continue
    }
    toImport.push(match)
    const recorded: ExistingSessionKey = {
      mediaItemId: match.item.id,
      at: match.entry.watchedAt ?? now,
      precision: match.entry.precision,
      completed: match.entry.completed,
    }
    list.push(recorded)
    byItem.set(match.item.id, list)
  }

  return { toImport, skipped }
}
