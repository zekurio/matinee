import {
  type HistoryImportFormat,
  PlayPrecision,
  TitleKind,
} from "@matinee/contracts"
import { type SchemaBoundaryInput, t } from "@matinee/contracts/schema"

import { ShownError } from "../errors"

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

export function cleanId(
  value: string | number | null | undefined,
): string | null {
  if (value === null || value === undefined) return null
  const text = String(value).trim()
  return text.length > 0 ? text : null
}

export function cleanImdb(
  value: string | number | null | undefined,
): string | null {
  const text = cleanId(value)
  return text ? text.toLowerCase() : null
}

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10)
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
