import { randomUUID } from "node:crypto"

import {
  type HistoryExportFormat,
  type HistoryExportResponse,
  type HistoryImportFormat,
  type HistoryImportResult,
  PlayPrecision,
  TitleKind,
} from "@matinee/contracts"
import { type SchemaBoundaryInput, t } from "@matinee/contracts/schema"
import {
  episode,
  mediaItem,
  playbackSession,
  title,
  watchProgress,
} from "@matinee/db"
import { and, desc, eq, inArray, sql } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import { visibleItems, visibleTitles } from "../access/visible"
import { db } from "../db"
import { ShownError } from "../errors"
import { episodeOrder, isMainFile } from "../media/items"
import { playbackRules } from "../media/playback-rules"
import { events } from "../realtime/events"
import { queueRecommendations } from "../recommendations/enqueue"
import { fileDuration, isPlayFor } from "./sql"

const INSERT_BATCH = 500
const DEDUPE_WINDOW_MS = 5 * 60_000

const NullableId = t.union([t.string(), t.number()]).nullable().optional()

/** One row in a Matinee watch-history JSON or CSV export. */
export const ExportedHistoryRow = t.object({
  title: t.string(),
  year: t.number().int().nullable(),
  kind: TitleKind,
  season: t.number().int().nullable(),
  episode: t.number().int().nullable(),
  episodeTitle: t.string().nullable(),
  tmdb: t.string().nullable(),
  tvdb: t.string().nullable(),
  imdb: t.string().nullable(),
  watchedAt: t.string().nullable(),
  precision: PlayPrecision,
  watchedSeconds: t.number(),
  completed: t.boolean(),
  marked: t.boolean(),
  playCount: t.number().int(),
})
export type ExportedHistoryRow = t.infer<typeof ExportedHistoryRow>

const MatineeImportRow = t.object({
  title: t.string().min(1),
  year: t.number().int().nullable().optional(),
  kind: TitleKind.nullable().optional(),
  season: t.number().int().nullable().optional(),
  episode: t.number().int().nullable().optional(),
  episodeTitle: t.string().nullable().optional(),
  tmdb: NullableId,
  tvdb: NullableId,
  imdb: NullableId,
  watchedAt: t.string().nullable().optional(),
  precision: PlayPrecision.optional(),
  watchedSeconds: t.number().min(0).nullable().optional(),
  completed: t.boolean().optional(),
  marked: t.boolean().optional(),
  playCount: t.number().int().min(1).optional(),
})

const MatineeEnvelope = t.object({
  source: t.literal("matinee").optional(),
  version: t.number().optional(),
  entries: t.array(MatineeImportRow),
})
const MatineeRowList = t.array(MatineeImportRow)

const TraktIds = t.object({
  tmdb: NullableId,
  tvdb: NullableId,
  imdb: NullableId,
})

const TraktMediaRef = t.object({
  title: t.string().min(1),
  year: t.number().int().nullable().optional(),
  ids: TraktIds.optional(),
})

const TraktEpisodeRef = t.object({
  season: t.number().int().min(0),
  number: t.number().int().min(0),
  title: t.string().nullable().optional(),
  ids: TraktIds.optional(),
})

const TraktHistoryItem = t.object({
  watched_at: t.string().nullable().optional(),
  type: t.enum(["movie", "episode"]).optional(),
  movie: TraktMediaRef.optional(),
  show: TraktMediaRef.optional(),
  episode: TraktEpisodeRef.optional(),
})

const TraktWatchedMovie = t.object({
  plays: t.number().int().min(0).optional(),
  last_watched_at: t.string().nullable().optional(),
  movie: TraktMediaRef,
})

const TraktWatchedShow = t.object({
  plays: t.number().int().min(0).optional(),
  last_watched_at: t.string().nullable().optional(),
  show: TraktMediaRef,
  seasons: t.array(
    t.object({
      number: t.number().int().min(0),
      episodes: t.array(
        t.object({
          number: t.number().int().min(0),
          plays: t.number().int().min(0).optional(),
          last_watched_at: t.string().nullable().optional(),
        }),
      ),
    }),
  ),
})

const TraktEnvelope = t.object({
  movies: t.array(TraktWatchedMovie).optional(),
  shows: t.array(TraktWatchedShow).optional(),
  history: t.array(TraktHistoryItem).optional(),
})

const JellyfinProviderIds = t.object({
  Tmdb: NullableId,
  tmdb: NullableId,
  Tvdb: NullableId,
  tvdb: NullableId,
  Imdb: NullableId,
  imdb: NullableId,
})

const JellyfinUserData = t.object({
  Played: t.boolean().optional(),
  PlayCount: t.number().int().min(0).optional(),
  LastPlayedDate: t.string().nullable().optional(),
  PlaybackPositionTicks: t.number().min(0).optional(),
})

const JellyfinItem = t.object({
  Name: t.string().optional(),
  SeriesName: t.string().nullable().optional(),
  Type: t.string().optional(),
  ProductionYear: t.number().int().nullable().optional(),
  ParentIndexNumber: t.number().int().nullable().optional(),
  IndexNumber: t.number().int().nullable().optional(),
  ProviderIds: JellyfinProviderIds.optional(),
  SeriesProviderIds: JellyfinProviderIds.optional(),
  UserData: JellyfinUserData.optional(),
  Played: t.boolean().optional(),
  PlayCount: t.number().int().min(0).optional(),
  LastPlayedDate: t.string().nullable().optional(),
  TmdbId: NullableId,
  TvdbId: NullableId,
  ImdbId: NullableId,
})

const JellyfinEnvelope = t.object({
  Items: t.array(JellyfinItem),
})
const JellyfinList = t.array(JellyfinItem)

/** Normalized watch-history entry ready for library matching and deduplication. */
export type NormalizedImportEntry = {
  title: string
  year: number | null
  kind: "movie" | "show" | null
  season: number | null
  episode: number | null
  tmdb: string | null
  tvdb: string | null
  imdb: string | null
  watchedAt: Date | null
  precision: PlayPrecision
  watchedSeconds: number | null
  completed: boolean
}

function cleanId(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

function cleanImdb(value: string | number | null | undefined): string | null {
  const text = cleanId(value)
  return text ? text.toLowerCase() : null
}

type ParsedTimestamp = {
  date: Date | null
  precision: PlayPrecision
}

function parseTimestamp(value: string | null | undefined): ParsedTimestamp {
  if (!value) return { date: null, precision: "none" }
  const trimmed = value.trim()
  if (!trimmed) return { date: null, precision: "none" }
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const day = new Date(`${trimmed}T12:00:00Z`)
    return Number.isNaN(day.getTime())
      ? { date: null, precision: "none" }
      : { date: day, precision: "day" }
  }
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) return { date: null, precision: "none" }
  return { date, precision: "time" }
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

const CSV_HEADERS = [
  "title",
  "year",
  "kind",
  "season",
  "episode",
  "episodeTitle",
  "tmdb",
  "tvdb",
  "imdb",
  "watchedAt",
  "precision",
  "watchedSeconds",
  "completed",
  "marked",
  "playCount",
] as const

function csvEscape(value: string | number | boolean | null): string {
  if (value === null) return ""
  const text = String(value)
  if (/[",\r\n]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`
  }
  return text
}

/** Serialize watch-history rows to RFC 4180 CSV. */
export function serializeHistoryCsv(
  rows: readonly ExportedHistoryRow[],
): string {
  const lines = [CSV_HEADERS.join(",")]
  for (const row of rows) {
    lines.push(
      [
        row.title,
        row.year,
        row.kind,
        row.season,
        row.episode,
        row.episodeTitle,
        row.tmdb,
        row.tvdb,
        row.imdb,
        row.watchedAt,
        row.precision,
        Math.round(row.watchedSeconds),
        row.completed,
        row.marked,
        row.playCount,
      ]
        .map(csvEscape)
        .join(","),
    )
  }
  return `${lines.join("\n")}\n`
}

/** Serialize watch-history rows to versioned Matinee JSON. */
export function serializeHistoryJson(
  rows: readonly ExportedHistoryRow[],
  exportedAt = new Date(),
): string {
  return `${JSON.stringify(
    {
      version: 1,
      source: "matinee",
      exportedAt: exportedAt.toISOString(),
      entries: rows,
    },
    null,
    2,
  )}\n`
}

/** Minimal RFC 4180 CSV parser supporting quoted fields and escaped quotes. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ""
  let inQuotes = false
  const cleaned = text.replace(/^\uFEFF/, "")

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        cell += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
    } else if (ch === ",") {
      row.push(cell)
      cell = ""
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleaned[i + 1] === "\n") i++
      row.push(cell)
      cell = ""
      if (row.some((part) => part.length > 0)) rows.push(row)
      row = []
    } else {
      cell += ch
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell)
    if (row.some((part) => part.length > 0)) rows.push(row)
  }
  return rows
}

function parseOptionalInt(value: string | undefined): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (!trimmed) return null
  const num = Number(trimmed)
  return Number.isInteger(num) ? num : null
}

function parseMatineeCsv(text: string): NormalizedImportEntry[] | null {
  const table = parseCsv(text)
  const header = table[0]?.map((col) => col.trim().toLowerCase())
  if (!header || !header.includes("title")) return null
  const col = (name: string) => header.indexOf(name.toLowerCase())
  const iTitle = col("title")
  const iYear = col("year")
  const iKind = col("kind")
  const iSeason = col("season")
  const iEpisode = col("episode")
  const iTmdb = col("tmdb")
  const iTvdb = col("tvdb")
  const iImdb = col("imdb")
  const iWatchedAt = col("watchedat")
  const iPrecision = col("precision")
  const iSeconds = col("watchedseconds")
  const iCompleted = col("completed")

  const entries: NormalizedImportEntry[] = []
  for (const row of table.slice(1)) {
    const name = row[iTitle]?.trim()
    if (!name) continue
    const rawKind = iKind >= 0 ? row[iKind]?.trim().toLowerCase() : ""
    const kind =
      rawKind === "movie" ? "movie" : rawKind === "show" ? "show" : null
    const season = iSeason >= 0 ? parseOptionalInt(row[iSeason]) : null
    const episodeNum = iEpisode >= 0 ? parseOptionalInt(row[iEpisode]) : null
    const parsedTime = parseTimestamp(
      iWatchedAt >= 0 ? row[iWatchedAt] : undefined,
    )
    const rawPrecision =
      iPrecision >= 0 ? row[iPrecision]?.trim().toLowerCase() : ""
    const precision: PlayPrecision =
      rawPrecision === "time" ||
      rawPrecision === "day" ||
      rawPrecision === "none"
        ? rawPrecision
        : parsedTime.precision
    const rawSeconds =
      iSeconds >= 0 && row[iSeconds]?.trim() ? Number(row[iSeconds]) : null
    const rawCompleted =
      iCompleted >= 0 ? row[iCompleted]?.trim().toLowerCase() : ""
    entries.push({
      title: name,
      year: iYear >= 0 ? parseOptionalInt(row[iYear]) : null,
      kind: kind ?? (season !== null && episodeNum !== null ? "show" : null),
      season,
      episode: episodeNum,
      tmdb: iTmdb >= 0 ? cleanId(row[iTmdb]) : null,
      tvdb: iTvdb >= 0 ? cleanId(row[iTvdb]) : null,
      imdb: iImdb >= 0 ? cleanImdb(row[iImdb]) : null,
      watchedAt: precision === "none" ? null : parsedTime.date,
      precision,
      watchedSeconds:
        rawSeconds !== null && Number.isFinite(rawSeconds) && rawSeconds >= 0
          ? rawSeconds
          : null,
      completed: rawCompleted !== "false",
    })
  }
  return entries
}

function fromMatineeRows(
  rows: readonly t.infer<typeof MatineeImportRow>[],
): NormalizedImportEntry[] {
  return rows.map((row) => {
    const parsedTime = parseTimestamp(row.watchedAt)
    const precision = row.precision ?? parsedTime.precision
    const season = row.season ?? null
    const episodeNum = row.episode ?? null
    return {
      title: row.title.trim(),
      year: row.year ?? null,
      kind:
        row.kind ?? (season !== null && episodeNum !== null ? "show" : null),
      season,
      episode: episodeNum,
      tmdb: cleanId(row.tmdb),
      tvdb: cleanId(row.tvdb),
      imdb: cleanImdb(row.imdb),
      watchedAt: precision === "none" ? null : parsedTime.date,
      precision,
      watchedSeconds: row.watchedSeconds ?? null,
      completed: row.completed ?? true,
    }
  })
}

function fromJellyfinItems(
  items: readonly t.infer<typeof JellyfinItem>[],
): NormalizedImportEntry[] {
  const entries: NormalizedImportEntry[] = []
  for (const item of items) {
    const userData = item.UserData
    const played = userData?.Played ?? item.Played ?? false
    const playCount = userData?.PlayCount ?? item.PlayCount ?? 0
    const lastPlayed = userData?.LastPlayedDate ?? item.LastPlayedDate ?? null
    if (!played && playCount <= 0 && !lastPlayed) continue

    const rawType = item.Type?.toLowerCase() ?? ""
    const isEpisode =
      rawType === "episode" ||
      (item.SeriesName !== undefined &&
        item.SeriesName !== null &&
        item.SeriesName.trim().length > 0 &&
        item.IndexNumber !== undefined &&
        item.IndexNumber !== null)
    const isMovie = rawType === "movie"
    // Skip container rows like Series or Season that aren't playable entries.
    if (rawType === "series" || rawType === "season") continue

    const name = isEpisode
      ? item.SeriesName?.trim() || item.Name?.trim() || ""
      : item.Name?.trim() || ""
    if (!name) continue

    const providerIds = isEpisode
      ? (item.SeriesProviderIds ?? item.ProviderIds)
      : item.ProviderIds
    const tmdb = cleanId(providerIds?.Tmdb ?? providerIds?.tmdb ?? item.TmdbId)
    const tvdb = cleanId(providerIds?.Tvdb ?? providerIds?.tvdb ?? item.TvdbId)
    const imdb = cleanImdb(
      providerIds?.Imdb ?? providerIds?.imdb ?? item.ImdbId,
    )
    const parsedTime = parseTimestamp(lastPlayed)

    entries.push({
      title: name,
      year: item.ProductionYear ?? null,
      kind: isEpisode ? "show" : isMovie ? "movie" : null,
      season: isEpisode ? (item.ParentIndexNumber ?? 1) : null,
      episode: isEpisode ? (item.IndexNumber ?? null) : null,
      tmdb,
      tvdb,
      imdb,
      watchedAt: parsedTime.date,
      precision: parsedTime.precision,
      watchedSeconds: null,
      completed: true,
    })
  }
  return entries
}

function fromTraktHistory(
  items: readonly t.infer<typeof TraktHistoryItem>[],
): NormalizedImportEntry[] {
  const entries: NormalizedImportEntry[] = []
  for (const item of items) {
    const parsedTime = parseTimestamp(item.watched_at)
    if (item.movie) {
      entries.push({
        title: item.movie.title.trim(),
        year: item.movie.year ?? null,
        kind: "movie",
        season: null,
        episode: null,
        tmdb: cleanId(item.movie.ids?.tmdb),
        tvdb: cleanId(item.movie.ids?.tvdb),
        imdb: cleanImdb(item.movie.ids?.imdb),
        watchedAt: parsedTime.date,
        precision: parsedTime.precision,
        watchedSeconds: null,
        completed: true,
      })
    } else if (item.show && item.episode) {
      entries.push({
        title: item.show.title.trim(),
        year: item.show.year ?? null,
        kind: "show",
        season: item.episode.season,
        episode: item.episode.number,
        tmdb: cleanId(item.show.ids?.tmdb),
        tvdb: cleanId(item.show.ids?.tvdb),
        imdb: cleanImdb(item.show.ids?.imdb),
        watchedAt: parsedTime.date,
        precision: parsedTime.precision,
        watchedSeconds: null,
        completed: true,
      })
    }
  }
  return entries
}

function fromTraktWatchedMovies(
  items: readonly t.infer<typeof TraktWatchedMovie>[],
): NormalizedImportEntry[] {
  return items
    .filter((item) => (item.plays ?? 1) > 0)
    .map((item) => {
      const parsedTime = parseTimestamp(item.last_watched_at)
      return {
        title: item.movie.title.trim(),
        year: item.movie.year ?? null,
        kind: "movie" as const,
        season: null,
        episode: null,
        tmdb: cleanId(item.movie.ids?.tmdb),
        tvdb: cleanId(item.movie.ids?.tvdb),
        imdb: cleanImdb(item.movie.ids?.imdb),
        watchedAt: parsedTime.date,
        precision: parsedTime.precision,
        watchedSeconds: null,
        completed: true,
      }
    })
}

function fromTraktWatchedShows(
  items: readonly t.infer<typeof TraktWatchedShow>[],
): NormalizedImportEntry[] {
  const entries: NormalizedImportEntry[] = []
  for (const item of items) {
    const tmdb = cleanId(item.show.ids?.tmdb)
    const tvdb = cleanId(item.show.ids?.tvdb)
    const imdb = cleanImdb(item.show.ids?.imdb)
    for (const season of item.seasons) {
      for (const ep of season.episodes) {
        if ((ep.plays ?? 1) <= 0) continue
        const parsedTime = parseTimestamp(
          ep.last_watched_at ?? item.last_watched_at,
        )
        entries.push({
          title: item.show.title.trim(),
          year: item.show.year ?? null,
          kind: "show",
          season: season.number,
          episode: ep.number,
          tmdb,
          tvdb,
          imdb,
          watchedAt: parsedTime.date,
          precision: parsedTime.precision,
          watchedSeconds: null,
          completed: true,
        })
      }
    }
  }
  return entries
}

function parseTraktJson(
  raw: SchemaBoundaryInput,
): NormalizedImportEntry[] | null {
  const env = TraktEnvelope.safeParse(raw)
  if (
    env.success &&
    (env.data.movies !== undefined ||
      env.data.shows !== undefined ||
      env.data.history !== undefined)
  ) {
    return [
      ...(env.data.movies ? fromTraktWatchedMovies(env.data.movies) : []),
      ...(env.data.shows ? fromTraktWatchedShows(env.data.shows) : []),
      ...(env.data.history ? fromTraktHistory(env.data.history) : []),
    ]
  }
  const shows = t.array(TraktWatchedShow).safeParse(raw)
  if (shows.success && shows.data.length > 0) {
    return fromTraktWatchedShows(shows.data)
  }
  const history = t.array(TraktHistoryItem).safeParse(raw)
  if (
    history.success &&
    history.data.length > 0 &&
    history.data.some(
      (entry) => entry.movie !== undefined || entry.show !== undefined,
    )
  ) {
    return fromTraktHistory(history.data)
  }
  const movies = t.array(TraktWatchedMovie).safeParse(raw)
  if (movies.success && movies.data.length > 0) {
    return fromTraktWatchedMovies(movies.data)
  }
  if (Array.isArray(raw) && raw.length === 0) return []
  return null
}

function looksLikeJellyfin(
  items: readonly t.infer<typeof JellyfinItem>[],
): boolean {
  return items.some(
    (item) =>
      item.Name !== undefined ||
      item.SeriesName !== undefined ||
      item.UserData !== undefined ||
      item.ProviderIds !== undefined ||
      item.Played !== undefined ||
      item.LastPlayedDate !== undefined,
  )
}

function parseJellyfinJson(
  raw: SchemaBoundaryInput,
): NormalizedImportEntry[] | null {
  const env = JellyfinEnvelope.safeParse(raw)
  if (env.success) return fromJellyfinItems(env.data.Items)
  const list = JellyfinList.safeParse(raw)
  if (
    list.success &&
    (list.data.length === 0 || looksLikeJellyfin(list.data))
  ) {
    return fromJellyfinItems(list.data)
  }
  return null
}

function parseMatineeJson(
  raw: SchemaBoundaryInput,
): NormalizedImportEntry[] | null {
  const env = MatineeEnvelope.safeParse(raw)
  if (env.success) return fromMatineeRows(env.data.entries)
  const list = MatineeRowList.safeParse(raw)
  if (list.success) return fromMatineeRows(list.data)
  return null
}

/**
 * Parse a Matinee JSON/CSV, Jellyfin UserData/export JSON, or Trakt watched /
 * history JSON payload into normalized entries.
 */
export function parseHistoryImport(
  data: string,
  format: HistoryImportFormat = "auto",
): NormalizedImportEntry[] {
  const trimmed = data.trim()
  if (!trimmed) {
    throw new ShownError("Choose an export file to import.")
  }

  const looksJson = trimmed.startsWith("{") || trimmed.startsWith("[")
  if (!looksJson) {
    if (format === "auto" || format === "matinee") {
      const csv = parseMatineeCsv(trimmed)
      if (csv !== null) return csv
    }
    throw new ShownError(
      "Couldn't read that watch history export. Use Matinee JSON/CSV, Jellyfin JSON, or Trakt JSON.",
    )
  }

  let parsed: SchemaBoundaryInput
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    throw new ShownError(
      "Couldn't read that watch history export. Use Matinee JSON/CSV, Jellyfin JSON, or Trakt JSON.",
    )
  }

  if (format === "matinee") {
    const entries = parseMatineeJson(parsed)
    if (entries !== null) return entries
  } else if (format === "jellyfin") {
    const entries = parseJellyfinJson(parsed)
    if (entries !== null) return entries
  } else if (format === "trakt") {
    const entries = parseTraktJson(parsed)
    if (entries !== null) return entries
  } else {
    // Auto-detect: Matinee envelope first, then Jellyfin envelope, then Trakt
    // (unambiguous movie/show/seasons shapes), then Jellyfin array, then Matinee array.
    const matineeEnv = MatineeEnvelope.safeParse(parsed)
    if (matineeEnv.success) return fromMatineeRows(matineeEnv.data.entries)

    const jellyfinEnv = JellyfinEnvelope.safeParse(parsed)
    if (jellyfinEnv.success) return fromJellyfinItems(jellyfinEnv.data.Items)

    const trakt = parseTraktJson(parsed)
    if (trakt !== null) return trakt

    const jellyfinList = parseJellyfinJson(parsed)
    if (jellyfinList !== null) return jellyfinList

    const matineeList = parseMatineeJson(parsed)
    if (matineeList !== null) return matineeList
  }

  throw new ShownError(
    "Couldn't read that watch history export. Use Matinee JSON/CSV, Jellyfin JSON, or Trakt JSON.",
  )
}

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

  const findTitle = (
    entry: NormalizedImportEntry,
  ): LibraryMatchTitle | undefined => {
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

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10)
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

export type DedupeImportResult = {
  toImport: MatchedImportEntry[]
  skipped: number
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

/** Export the signed-in user's watch history as JSON or CSV. */
export async function exportWatchHistory(
  viewer: Viewer,
  format: HistoryExportFormat,
): Promise<HistoryExportResponse> {
  const { playMinSeconds } = await playbackRules()
  const rows = await db
    .select({
      session: playbackSession,
      item: {
        id: mediaItem.id,
        seasonNumber: mediaItem.seasonNumber,
        episodeNumber: mediaItem.episodeNumber,
      },
      title: {
        id: title.id,
        name: title.name,
        year: title.year,
        kind: title.kind,
        provider: title.provider,
        providerId: title.providerId,
        externalIds: title.externalIds,
      },
      episodeName: episode.name,
    })
    .from(playbackSession)
    .innerJoin(mediaItem, eq(mediaItem.id, playbackSession.mediaItemId))
    .innerJoin(title, eq(title.id, mediaItem.titleId))
    .leftJoin(
      episode,
      and(
        eq(episode.titleId, mediaItem.titleId),
        eq(episode.seasonNumber, mediaItem.seasonNumber),
        eq(episode.episodeNumber, mediaItem.episodeNumber),
      ),
    )
    .where(
      and(
        visibleItems(viewer),
        visibleTitles(viewer),
        eq(playbackSession.profileId, viewer.profile.id),
        isPlayFor(playMinSeconds),
      ),
    )
    .orderBy(desc(playbackSession.startedAt), desc(playbackSession.id))

  const playCounts = new Map<string, number>()
  for (const row of rows) {
    playCounts.set(row.item.id, (playCounts.get(row.item.id) ?? 0) + 1)
  }

  const exported: ExportedHistoryRow[] = rows.map((row) => {
    const ext = row.title.externalIds
    const tmdb =
      cleanId(ext.tmdb) ??
      (row.title.provider === "tmdb" ? cleanId(row.title.providerId) : null)
    const tvdb =
      cleanId(ext.tvdb) ??
      (row.title.provider === "tvdb" ? cleanId(row.title.providerId) : null)
    const imdb = cleanImdb(ext.imdb)
    const at = row.session.endedAt ?? row.session.startedAt
    const watchedAt =
      row.session.precision === "none"
        ? null
        : row.session.precision === "day"
          ? utcDay(at)
          : at.toISOString()
    return {
      title: row.title.name,
      year: row.title.year,
      kind: row.title.kind,
      season: row.item.seasonNumber,
      episode: row.item.episodeNumber,
      episodeTitle: row.episodeName,
      tmdb,
      tvdb,
      imdb,
      watchedAt,
      precision: row.session.precision,
      watchedSeconds: row.session.watchedSeconds,
      completed: row.session.completed,
      marked: row.session.marked,
      playCount: playCounts.get(row.item.id) ?? 1,
    }
  })

  const stamp = utcDay(new Date())
  const content =
    format === "csv"
      ? serializeHistoryCsv(exported)
      : serializeHistoryJson(exported)
  return {
    format,
    filename: `matinee-watch-history-${stamp}.${format}`,
    mimeType:
      format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/json; charset=utf-8",
    content,
    count: exported.length,
  }
}

/** Import watch history from Matinee JSON/CSV, Jellyfin JSON, or Trakt JSON. */
export async function importWatchHistory(
  viewer: Viewer,
  data: string,
  format: HistoryImportFormat,
): Promise<HistoryImportResult> {
  const parsed = parseHistoryImport(data, format)
  if (parsed.length === 0) {
    return { matched: 0, imported: 0, skipped: 0, unmatched: [] }
  }

  const runtime =
    sql<number>`coalesce(${fileDuration}, ${episode.runtimeMinutes} * 60, ${title.runtimeMinutes} * 60, 0)`.mapWith(
      Number,
    )

  const [visibleTitleRows, visibleItemRows] = await Promise.all([
    db
      .select({
        id: title.id,
        kind: title.kind,
        name: title.name,
        originalName: title.originalName,
        year: title.year,
        provider: title.provider,
        providerId: title.providerId,
        externalIds: title.externalIds,
      })
      .from(title)
      .where(visibleTitles(viewer)),
    db
      .select({
        id: mediaItem.id,
        titleId: mediaItem.titleId,
        seasonNumber: mediaItem.seasonNumber,
        episodeNumber: mediaItem.episodeNumber,
        runtimeSeconds: runtime,
      })
      .from(mediaItem)
      .leftJoin(title, eq(title.id, mediaItem.titleId))
      .leftJoin(
        episode,
        and(
          eq(episode.titleId, mediaItem.titleId),
          eq(episode.seasonNumber, mediaItem.seasonNumber),
          eq(episode.episodeNumber, mediaItem.episodeNumber),
        ),
      )
      .where(and(visibleItems(viewer), isMainFile))
      .orderBy(...episodeOrder),
  ])

  const { matched, unmatched } = matchImportEntries(
    parsed,
    visibleTitleRows,
    visibleItemRows,
  )
  if (matched.length === 0) {
    return { matched: 0, imported: 0, skipped: 0, unmatched }
  }

  const matchedItemIds = [...new Set(matched.map((entry) => entry.item.id))]
  const existingRows = await db
    .select({
      mediaItemId: playbackSession.mediaItemId,
      startedAt: playbackSession.startedAt,
      endedAt: playbackSession.endedAt,
      precision: playbackSession.precision,
      completed: playbackSession.completed,
    })
    .from(playbackSession)
    .where(
      and(
        eq(playbackSession.profileId, viewer.profile.id),
        inArray(playbackSession.mediaItemId, matchedItemIds),
      ),
    )

  const existing: ExistingSessionKey[] = existingRows.flatMap((row) =>
    row.mediaItemId
      ? [
          {
            mediaItemId: row.mediaItemId,
            at: row.endedAt ?? row.startedAt,
            precision: row.precision,
            completed: row.completed,
          },
        ]
      : [],
  )

  const now = new Date()
  const { toImport, skipped } = dedupeImportEntries(matched, existing, now)
  if (toImport.length === 0) {
    return { matched: matched.length, imported: 0, skipped, unmatched }
  }

  const sessions = toImport.map(({ entry, title: targetTitle, item }) => {
    const at = entry.watchedAt && entry.watchedAt <= now ? entry.watchedAt : now
    const precision: PlayPrecision =
      entry.watchedAt && entry.watchedAt <= now
        ? entry.precision
        : entry.watchedAt
          ? "time"
          : "none"
    const seconds = Math.max(0, entry.watchedSeconds ?? item.runtimeSeconds)
    return {
      id: randomUUID(),
      userId: viewer.id,
      profileId: viewer.profile.id,
      mediaItemId: item.id,
      titleId: targetTitle.id,
      titleKind: targetTitle.kind,
      positionSeconds: item.runtimeSeconds,
      watchedSeconds: seconds,
      completed: entry.completed,
      marked: true,
      precision,
      startedAt: new Date(at.getTime() - seconds * 1000),
      updatedAt: at,
      endedAt: at,
    }
  })

  // Track newest completed timestamp per item to update watch_progress once per item.
  const latestProgress = new Map<string, Date>()
  for (const session of sessions) {
    if (!session.completed) continue
    const prev = latestProgress.get(session.mediaItemId)
    if (!prev || session.endedAt.getTime() > prev.getTime()) {
      latestProgress.set(session.mediaItemId, session.endedAt)
    }
  }

  await db.transaction(async (tx) => {
    for (let start = 0; start < sessions.length; start += INSERT_BATCH) {
      await tx
        .insert(playbackSession)
        .values(sessions.slice(start, start + INSERT_BATCH))
    }

    const progressRows = [...latestProgress].map(
      ([mediaItemId, updatedAt]) => ({
        profileId: viewer.profile.id,
        mediaItemId,
        positionSeconds: 0,
        completed: true,
        updatedAt,
      }),
    )
    for (let start = 0; start < progressRows.length; start += INSERT_BATCH) {
      await tx
        .insert(watchProgress)
        .values(progressRows.slice(start, start + INSERT_BATCH))
        .onConflictDoUpdate({
          target: [watchProgress.profileId, watchProgress.mediaItemId],
          set: {
            completed: true,
            positionSeconds: sql`case when excluded.updated_at >= ${watchProgress.updatedAt} then 0 else ${watchProgress.positionSeconds} end`,
            updatedAt: sql`greatest(${watchProgress.updatedAt}, excluded.updated_at)`,
          },
        })
    }
  })

  queueRecommendations(viewer.profile.id)
  events.publish("playback", undefined)

  return {
    matched: matched.length,
    imported: sessions.length,
    skipped,
    unmatched,
  }
}
