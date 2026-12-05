import type {
  MetadataProviderId,
  RefreshMode,
  TitleKind,
} from "@matinee/contracts"
import {
  type ExternalIds,
  library,
  type LibraryRow,
  mediaItem,
  title,
  type TitleRow,
} from "@matinee/db"
import { eq } from "drizzle-orm"

import { lookupProvider, scoresProvider } from "../catalog/cache"
import { db } from "../db"
import { ShownError } from "../errors"
import { defineQueue } from "../jobs/queue"
import { reattachWatchState } from "../library/detached"
import { localName, remapShowAbsoluteItems } from "../library/titles"
import { log } from "../log"
import { libraryChanged } from "../requests/arrival"
import { episodeKey } from "./choices"
import { bestMatch } from "./match"
import { discoverTitleNfo } from "./nfo"
import { ratingCountryOf } from "./ratings"
import { loadTitleFiles, toLocalFiles } from "./refresh-local"
import {
  resetTitleToLocal,
  saveScopedEpisode,
  saveScopedSeason,
  saveTitleDetails,
} from "./refresh-persist"
import { loadMetadataSettings, onMetadataSettingsChange } from "./settings"
import { sources } from "./sources"
import type { Scores } from "./tmdb/details"
import {
  type Lookup,
  type MetadataSource,
  ProviderError,
  type TitleDetails,
} from "./types"

const DAY = 24 * 60 * 60 * 1000
// Matched titles are fetched again after this, for new art and episodes.
const STALE_AFTER_MS = 30 * DAY
// Unmatched titles are searched again after this.
const RETRY_UNMATCHED_MS = DAY
// Consecutive failures that stop the waiting fetches: the provider is down.
const MAX_FAILURES_IN_A_ROW = 5
// TheTVDB and TMDB number some shows, anime especially, differently, so an
// episode must air within this many days of TMDB's to take its score.
const MAX_AIR_DATE_DAYS = 2
/** Shorter prefixes match too many unrelated titles to be worth a search. */
const MIN_PREFIX_WORDS = 3

/** The library's provider, if it has one the server can use. */
export function sourceFor(lib: LibraryRow): MetadataSource | null {
  if (!lib.metadataProvider) return null
  return sources[lib.metadataProvider]
}

function lookupFor(row: TitleRow, lib: LibraryRow): Lookup {
  return {
    kind: row.kind,
    language: lib.metadataLanguage,
    episodeOrder: row.kind === "show" ? row.episodeOrder : null,
  }
}

/** Whole days between two `YYYY-MM-DD` dates, or null without both. */
function daysApart(a: string | null, b: string | null): number | null {
  if (!a || !b) return null
  const days = Math.abs(Date.parse(a) - Date.parse(b)) / DAY
  return Number.isFinite(days) ? days : null
}

/** The lowest episode number each season has, by number. */
function lowestEpisodes(details: TitleDetails): Map<number, number> {
  const lowest = new Map<number, number>()
  for (const episode of details.episodes) {
    const number = lowest.get(episode.season)
    if (number === undefined || episode.episode < number) {
      lowest.set(episode.season, episode.episode)
    }
  }
  return lowest
}

/**
 * Fills the scores a provider left empty from TMDB's, as Jellyfin does. A
 * season takes its score only when its first episode matched, since TMDB
 * may number that season's episodes another way.
 */
function fillScores(details: TitleDetails, scores: Scores): TitleDetails {
  const byNumber = new Map(
    scores.episodes.map((episode) => [
      episodeKey(episode.season, episode.episode),
      episode,
    ]),
  )
  const matched = new Set<string>()
  const episodes = details.episodes.map((episode) => {
    if (episode.rating !== null) return episode
    const found = byNumber.get(episodeKey(episode.season, episode.episode))
    if (!found || found.rating === null) return episode
    const apart = daysApart(episode.airDate, found.airDate)
    if (apart === null || apart > MAX_AIR_DATE_DAYS) return episode
    matched.add(episodeKey(episode.season, episode.episode))
    return { ...episode, rating: found.rating }
  })
  const ratings = new Map(
    scores.seasons.map((season) => [season.number, season.rating]),
  )
  const lowest = lowestEpisodes(details)
  return {
    ...details,
    rating: details.rating ?? scores.rating,
    seasons: details.seasons.map((season) => {
      if (season.rating !== null) return season
      const first = lowest.get(season.number)
      if (first === undefined) return season
      if (!matched.has(episodeKey(season.number, first))) return season
      const rating = ratings.get(season.number)
      return rating === undefined || rating === null
        ? season
        : { ...season, rating }
    }),
    episodes,
  }
}

/**
 * TMDB's scores for a title whose library uses another provider, by its
 * TMDB id: the one the provider gave, one in the folder name, or a lookup
 * by the ids both know.
 */
async function tmdbScores(
  kind: TitleKind,
  details: TitleDetails,
  known: ExternalIds,
): Promise<Scores | null> {
  const ids = { ...known, ...details.externalIds }
  const id =
    details.externalIds.tmdb ??
    known.tmdb ??
    (Object.keys(ids).length > 0
      ? (await lookupProvider({ provider: "tmdb", kind }, "en-US", ids)).value
      : null)
  if (!id) return null
  return (await scoresProvider(kind, id)).value
}

function needsRefresh(
  row: TitleRow,
  lib: LibraryRow,
  now = Date.now(),
): boolean {
  const source = sourceFor(lib)
  // Local-only library: clear old provider data, or ingest NFO / local artwork for new titles.
  if (!source) {
    return (
      row.provider !== null || !row.refreshedAt || row.addedAt > row.refreshedAt
    )
  }
  // Without its API key, leave whatever the titles have alone.
  if (!source.configured()) return false
  // Explicitly unmatched by an admin: stay local-only until manually matched or refreshed.
  if (row.provider === null && row.providerId === null && row.refreshedAt) {
    return false
  }
  if (row.provider !== source.id || !row.refreshedAt) return true
  const age = now - row.refreshedAt.getTime()
  if (!row.providerId) return age > RETRY_UNMATCHED_MS
  // New files, such as new episodes, may need names the last fetch lacked.
  return row.addedAt > row.refreshedAt || age > STALE_AFTER_MS
}

/**
 * Unmatch a title back to local-only, clearing provider metadata and
 * provider-picked images while keeping uploaded images and locked fields.
 */
export async function unmatchTitle(row: TitleRow): Promise<void> {
  await resetTitleToLocal(row, null)
}

/**
 * Search by the folder's name and year. Sonarr often strips apostrophes
 * ("Returners Magic"), which word-based searches can miss, so a failed
 * search tries once more with them put back.
 *
 * TheTVDB's search finds nothing for some long names it lists, such as
 * "The Exiled Heavy Knight Knows How to Game the System", while a prefix
 * of the name finds them. So the last resort drops words from the end,
 * accepting only a result that has the full name as its name or an alias.
 */
async function searchFor(
  source: MetadataSource,
  lookup: Lookup,
  local: { name: string; year: number | null },
): Promise<string | null> {
  const names = [local.name]
  const possessive = local.name.replace(/\b(\w{2,}[^\s's])s\b/g, "$1's")
  if (possessive !== local.name) names.push(possessive)
  const search = (name: string) =>
    source.search({ ...lookup, name, year: local.year })
  for (const name of names) {
    const match = bestMatch(await search(name), local)
    if (match) return match.id
  }
  const words = local.name.split(/\s+/)
  for (let count = words.length - 1; count >= MIN_PREFIX_WORDS; count--) {
    const candidates = await search(words.slice(0, count).join(" "))
    const match = bestMatch(candidates, local, { exact: true })
    if (match) return match.id
  }
  return null
}

/**
 * Match a title at its library's provider and store what it returns. The
 * id comes from, in order: the caller (a manual match), a `{tvdb-123}` tag
 * in the folder name, an external id in a local `.nfo` file, the earlier
 * match, ids another provider found, and last a search by name and year.
 */
async function refreshTitle(
  row: TitleRow,
  lib: LibraryRow,
  options: {
    providerId?: string
    mode?: RefreshMode
    season?: number
    episode?: number
  } = {},
): Promise<void> {
  const source = sourceFor(lib)
  const mode = options.mode ?? "unlocked"
  const files = await loadTitleFiles(row.id)
  const titleNfo = await discoverTitleNfo({
    kind: row.kind,
    titlePath: row.path,
    files: toLocalFiles(files),
  })
  const preloaded = { files, titleNfo }

  if (!source) {
    if (options.season === undefined) {
      await resetTitleToLocal(row, null, mode, preloaded)
    }
    return
  }
  const lookup = lookupFor(row, lib)
  const local = localName(row.path, row.kind)
  const nfoIds = titleNfo?.externalIds ?? {}
  const known: ExternalIds = { ...row.externalIds, ...nfoIds, ...local.ids }

  // When a local `.nfo` sets `<lockdata>true</lockdata>` without any provider
  // id or manual match, keep it local-only from the NFO instead of guessing.
  const hasExplicitId = Boolean(
    options.providerId ||
    local.ids[source.id] ||
    nfoIds[source.id] ||
    (row.provider === source.id && row.providerId) ||
    Object.keys(known).length > 0,
  )
  if (titleNfo?.lockData && !hasExplicitId && mode !== "all") {
    if (options.season === undefined) {
      await resetTitleToLocal(row, null, mode, preloaded)
    }
    return
  }

  let id: string | null =
    options.providerId ??
    local.ids[source.id] ??
    nfoIds[source.id] ??
    (row.provider === source.id ? row.providerId : null)
  id ??= await source.lookup(known, lookup)
  if (!id && titleNfo?.title && titleNfo.title !== local.name) {
    id = await searchFor(source, lookup, {
      name: titleNfo.title,
      year: titleNfo.year ?? local.year,
    })
  }
  id ??= await searchFor(source, lookup, local)
  if (!id) {
    log.info(`No ${source.name} match for ${row.path}`)
    if (options.season === undefined) {
      await resetTitleToLocal(row, source.id, mode, preloaded)
    }
    return
  }
  const details = await source.details(id, lookup)
  let filled = details
  // TheTVDB has no scores of its own, so TMDB fills the empty ones. Its
  // failure leaves the title without them, never fails the refresh.
  if (source.id !== "tmdb" && sources.tmdb.configured()) {
    try {
      const scores = await tmdbScores(row.kind, details, known)
      if (scores) filled = fillScores(details, scores)
    } catch (cause) {
      log.debug(`Couldn't read TMDB scores for ${row.path}`, cause)
    }
  }
  if (options.season !== undefined) {
    const saved =
      options.episode !== undefined
        ? await saveScopedEpisode(
            row,
            filled,
            options.season,
            options.episode,
            mode,
            preloaded,
          )
        : await saveScopedSeason(row, filled, options.season, mode, preloaded)
    if (saved) libraryChanged(row.libraryId)
    return
  }
  if (
    !(await saveTitleDetails(
      row,
      source.id,
      filled,
      local.ids,
      ratingCountryOf(lib),
      mode,
      preloaded,
    ))
  ) {
    return
  }
  if (row.kind === "show") await remapShowAbsoluteItems(row)
  // Files that replaced others take back what users had on those.
  await reattachWatchState(eq(mediaItem.titleId, row.id))
  libraryChanged(row.libraryId)
}

type RefreshJob = {
  titleId: string
  libraryId: string
  /** The title's folder, for logs. */
  path: string
  /** The library's provider, so a rejected key stops only its fetches. */
  provider: MetadataProviderId | null
  /** Fetch even when the stored metadata is fresh. */
  force: boolean
  /** Match to this id, as a manual match does. */
  providerId?: string
  mode?: RefreshMode
  season?: number
  episode?: number
}

/** A provider failure that makes the waiting fetches from it pointless. */
class ProviderStopped extends ShownError {
  constructor(
    message: string,
    readonly provider: MetadataProviderId | null,
    cause: unknown,
  ) {
    super(message, { cause })
    this.name = "ProviderStopped"
  }
}

const failuresInARow = new Map<MetadataProviderId | null, number>()
onMetadataSettingsChange(() => failuresInARow.clear())

async function runRefresh(job: RefreshJob): Promise<void> {
  await loadMetadataSettings()
  // ACCESS: Metadata jobs refresh titles queued by scans or authorized actions.
  const [row] = await db.select().from(title).where(eq(title.id, job.titleId))
  if (!row) return
  const [lib] = await db
    .select()
    .from(library)
    .where(eq(library.id, row.libraryId))
  if (!lib) return
  if (!job.force && !job.providerId && !needsRefresh(row, lib)) return
  try {
    await refreshTitle(row, lib, {
      providerId: job.providerId,
      mode: job.mode,
      season: job.season,
      episode: job.episode,
    })
    failuresInARow.set(job.provider, 0)
  } catch (cause) {
    const source = sourceFor(lib)
    const failures = (failuresInARow.get(job.provider) ?? 0) + 1
    failuresInARow.set(job.provider, failures)
    const status = cause instanceof ProviderError ? cause.status : null
    if (status === 401 || status === 403) {
      throw new ProviderStopped(
        `${source?.name} rejected the API key. ${source?.setup ?? ""}`,
        job.provider,
        cause,
      )
    }
    if (failures >= MAX_FAILURES_IN_A_ROW) {
      failuresInARow.set(job.provider, 0)
      throw new ProviderStopped(
        `${source?.name} keeps failing, stopping for now.`,
        job.provider,
        cause,
      )
    }
    throw cause
  }
}

/**
 * Metadata fetches, one job per title. A forced fetch or a manual match
 * during a fetch of the same title runs after it.
 */
const metadataJobs = defineQueue<RefreshJob, void>({
  id: "metadata",
  name: "Metadata",
  description: "Fetch details, artwork, and episodes from TMDB or TheTVDB.",
  concurrency: 4,
  key: (job) => job.titleId,
  label: (job) => job.path,
  group: (job) => job.libraryId,
  merge: (waiting, incoming) => ({
    ...waiting,
    force: waiting.force || incoming.force,
    providerId: incoming.providerId ?? waiting.providerId,
    mode: incoming.mode ?? waiting.mode,
    season:
      waiting.season === undefined || incoming.season === undefined
        ? undefined
        : incoming.season,
    episode:
      waiting.season === undefined || incoming.season === undefined
        ? undefined
        : incoming.episode,
  }),
  joinsRunning: (running, incoming) =>
    incoming.providerId === undefined &&
    incoming.mode === running.mode &&
    incoming.season === running.season &&
    incoming.episode === running.episode &&
    (!incoming.force || running.force),
  failure: (job) => `Couldn't fetch metadata for ${job.path}`,
  fatal: (cause) =>
    cause instanceof ProviderStopped
      ? {
          message: `Metadata fetches stopped: ${cause.message}`,
          drop: (job) => job.provider === cause.provider,
        }
      : null,
  summary: ({ completed, failed, ms }) =>
    completed + failed > 1
      ? `Fetched metadata for ${completed} title${completed === 1 ? "" : "s"} in ${ms} ms${failed > 0 ? `, ${failed} failed` : ""}`
      : null,
  run: (job) => runRefresh(job),
})

export function isRefreshing(libraryId: string): boolean {
  return metadataJobs.busy(libraryId)
}

/**
 * Fetch one title's metadata now, ahead of the background fetches, and
 * match it to `providerId` if given. Rejects with the provider's error.
 */
export async function refreshTitleNow(
  row: TitleRow,
  lib: LibraryRow,
  options: {
    providerId?: string
    mode?: RefreshMode
    season?: number
    episode?: number
  } = {},
): Promise<void> {
  try {
    await metadataJobs.run(
      {
        titleId: row.id,
        libraryId: lib.id,
        path: row.path,
        provider: lib.metadataProvider,
        force: true,
        providerId: options.providerId,
        mode: options.mode,
        season: options.season,
        episode: options.episode,
      },
      { priority: "high" },
    )
  } catch (cause) {
    throw cause instanceof ProviderStopped ? cause.cause : cause
  }
}

/**
 * Queue a fetch for the library's titles that need one, or for all of them
 * with `force`, or for every library without `libraryId`. Resolves once
 * those fetches are done.
 */
export async function refreshMetadata(
  options: { libraryId?: string; force?: boolean; signal?: AbortSignal } = {},
): Promise<void> {
  await loadMetadataSettings()
  // ACCESS: Scheduled metadata maintenance covers every library.
  const libs = await db
    .select()
    .from(library)
    .where(options.libraryId ? eq(library.id, options.libraryId) : undefined)
  const now = Date.now()
  const jobs: RefreshJob[] = []
  for (const lib of libs) {
    // ACCESS: Scheduled metadata maintenance covers every title in the library.
    const rows = await db
      .select()
      .from(title)
      .where(eq(title.libraryId, lib.id))
    const due = rows.filter(
      (row) => options.force || needsRefresh(row, lib, now),
    )
    if (due.length === 0) continue
    log.info(
      `Fetching ${sourceFor(lib)?.name ?? "no"} metadata for ${due.length} titles in ${lib.name}`,
    )
    for (const row of due) {
      jobs.push({
        titleId: row.id,
        libraryId: lib.id,
        path: row.path,
        provider: lib.metadataProvider,
        force: options.force ?? false,
      })
    }
  }
  const done = jobs.map((job) => metadataJobs.run(job))
  options.signal?.addEventListener("abort", () => {
    for (const job of jobs) metadataJobs.cancel(job.titleId)
  })
  await Promise.allSettled(done)
}

/** Queue the fetches a library needs and leave them to the queue. */
export function queueRefresh(libraryId: string, force = false): void {
  refreshMetadata({ libraryId, force }).catch((cause: unknown) =>
    log.error(
      `Couldn't queue metadata fetches for library ${libraryId}`,
      cause,
    ),
  )
}
