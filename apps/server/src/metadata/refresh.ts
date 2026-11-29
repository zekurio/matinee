import type {
  MetadataProviderId,
  TitleKind,
  TitleLockableField,
} from "@matinee/contracts"
import {
  credit,
  episode,
  type EpisodeRow,
  type ExternalIds,
  library,
  type LibraryRow,
  mediaItem,
  person,
  season,
  type SeasonRow,
  title,
  type TitleRow,
} from "@matinee/db"
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm"

import type { Tx } from "../auth/users"
import { lookupProvider, scoresProvider } from "../catalog/cache"
import { db } from "../db"
import { ShownError } from "../errors"
import { defineQueue } from "../jobs/queue"
import { reattachWatchState } from "../library/detached"
import { localName } from "../library/titles"
import { log } from "../log"
import { queueArtwork, saveArtwork } from "../media/artwork"
import { sortName } from "../media/title"
import { libraryChanged } from "../requests/arrival"
import {
  type Choices,
  EPISODE_LOCK_COLUMNS,
  episodeKey,
  keepLocked,
  readChoices,
  SEASON_LOCK_COLUMNS,
  TITLE_LOCK_COLUMNS,
} from "./choices"
import { bestMatch } from "./match"
import { sources } from "./sources"
import type { Scores } from "./tmdb/details"
import {
  type CreditDetails,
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
const BATCH_SIZE = 500

/** The library's provider, if it has one the server can use. */
export function sourceFor(lib: LibraryRow): MetadataSource | null {
  if (!lib.metadataProvider) return null
  return sources[lib.metadataProvider]
}

function lookupFor(row: TitleRow, lib: LibraryRow): Lookup {
  return {
    kind: row.kind,
    language: lib.metadataLanguage,
  }
}

// TheTVDB and TMDB number some shows, anime especially, differently, so an
// episode must air within this many days of TMDB's to take its score.
const MAX_AIR_DATE_DAYS = 2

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
  // Provider removed: put the folder names back.
  if (!source) return row.provider !== null
  // Without its API key, leave whatever the titles have alone.
  if (!source.configured()) return false
  if (row.provider !== source.id || !row.refreshedAt) return true
  const age = now - row.refreshedAt.getTime()
  if (!row.providerId) return age > RETRY_UNMATCHED_MS
  // New files, such as new episodes, may need names the last fetch lacked.
  return row.addedAt > row.refreshedAt || age > STALE_AFTER_MS
}

/** The title's columns a lock can keep, with the locks. */
type TitleValues = Pick<
  TitleRow,
  (typeof TITLE_LOCK_COLUMNS)[TitleLockableField] | "lockedFields"
>

/**
 * `values` with what the admin set on the title. A name they set sorts by
 * itself, unless they set the sort name too.
 */
function lockTitle(values: TitleValues, current: TitleRow): TitleValues {
  const kept = keepLocked(values, current, TITLE_LOCK_COLUMNS)
  return kept.lockedFields.includes("sortName")
    ? kept
    : { ...kept, sortName: sortName(kept.name) }
}

function blankSeason(titleId: string, number: number): SeasonRow {
  return {
    titleId,
    number,
    overview: null,
    rating: null,
    posterId: null,
    lockedFields: [],
  }
}

function blankEpisode(
  titleId: string,
  seasonNumber: number,
  episodeNumber: number,
): EpisodeRow {
  return {
    titleId,
    seasonNumber,
    episodeNumber,
    name: null,
    overview: null,
    airDate: null,
    runtimeMinutes: null,
    rating: null,
    stillId: null,
    lockedFields: [],
  }
}

/**
 * Rows for the seasons and episodes that hold only what an admin set:
 * those the provider doesn't list, or all of them without a provider.
 */
function lockedOnly(
  titleId: string,
  kept: Choices,
  listed: { seasons: Set<number>; episodes: Set<string> } = {
    seasons: new Set(),
    episodes: new Set(),
  },
) {
  const seasons = [...kept.seasons]
    .filter(([number]) => !listed.seasons.has(number))
    .map(([number, current]) =>
      keepLocked(blankSeason(titleId, number), current, SEASON_LOCK_COLUMNS),
    )
  const episodes = [...kept.episodes]
    .filter(([key]) => !listed.episodes.has(key))
    .map(([, current]) =>
      keepLocked(
        blankEpisode(titleId, current.seasonNumber, current.episodeNumber),
        current,
        EPISODE_LOCK_COLUMNS,
      ),
    )
  return { seasons, episodes }
}

type Person = { name: string; photoId: string | null }

/**
 * Each person in `credits` once, by `key`, with the first name and
 * portrait their credits give, in the key's order so that refreshes
 * writing the same people lock their rows in the same order.
 */
function distinctPeople(
  credits: CreditDetails[],
  key: (credit: CreditDetails) => string | null,
  photo: (url: string | null) => string | null,
): Map<string, Person> {
  const people = new Map<string, Person>()
  for (const c of credits) {
    const k = key(c)
    if (k === null) continue
    const known = people.get(k)
    if (known) known.photoId ??= photo(c.photo)
    else people.set(k, { name: c.name, photoId: photo(c.photo) })
  }
  return new Map([...people].toSorted(([a], [b]) => (a < b ? -1 : 1)))
}

/**
 * Replace the title's credits, keeping each person once: by their id at
 * the provider when it gives one, else by name. Returns the portraits.
 */
async function saveCredits(
  tx: Tx,
  titleId: string,
  provider: MetadataProviderId,
  credits: CreditDetails[],
  photo: (url: string | null) => string | null,
): Promise<(string | null)[]> {
  await tx.delete(credit).where(eq(credit.titleId, titleId))
  if (credits.length === 0) return []
  const known = distinctPeople(credits, (c) => c.personId, photo)
  const unknown = distinctPeople(
    credits,
    (c) => (c.personId === null ? c.name.toLowerCase() : null),
    photo,
  )
  const byProviderId = new Map<string, string>()
  const byName = new Map<string, string>()
  const knownRows = [...known].map(([providerId, p]) => ({
    provider,
    providerId,
    ...p,
  }))
  for (let i = 0; i < knownRows.length; i += BATCH_SIZE) {
    const rows = await tx
      .insert(person)
      .values(knownRows.slice(i, i + BATCH_SIZE))
      .onConflictDoUpdate({
        target: [person.provider, person.providerId],
        targetWhere: isNotNull(person.provider),
        set: {
          name: sql`excluded.name`,
          photoId: sql`coalesce(excluded.photo_id, ${person.photoId})`,
        },
      })
      .returning({ id: person.id, providerId: person.providerId })
    for (const row of rows) {
      if (row.providerId !== null) byProviderId.set(row.providerId, row.id)
    }
  }
  if (unknown.size > 0) {
    // Their unique index is on an expression, which Drizzle can't name as
    // a conflict target, so new names are inserted and all read back.
    const names = [...unknown.values()].map((p) => p.name)
    await tx
      .insert(person)
      .values(
        [...unknown.values()].map((p) => ({
          provider: null,
          providerId: null,
          ...p,
        })),
      )
      .onConflictDoNothing()
    const rows = await tx
      .select({
        id: person.id,
        name: person.name,
        photoId: person.photoId,
      })
      .from(person)
      .where(
        and(
          isNull(person.provider),
          sql`lower(${person.name}) in (select lower(n) from unnest(${sql.param(names)}::text[]) as n)`,
        ),
      )
    for (const row of rows) {
      const key = row.name.toLowerCase()
      byName.set(key, row.id)
      const photoId = unknown.get(key)?.photoId ?? null
      if (photoId !== null && photoId !== row.photoId) {
        await tx.update(person).set({ photoId }).where(eq(person.id, row.id))
      }
    }
  }
  const rows = credits.flatMap((c, position) => {
    const personId =
      c.personId === null
        ? byName.get(c.name.toLowerCase())
        : byProviderId.get(c.personId)
    if (personId === undefined) return []
    return [{ titleId, position, personId, kind: c.kind, role: c.role }]
  })
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    await tx.insert(credit).values(rows.slice(i, i + BATCH_SIZE))
  }
  return [...known.values(), ...unknown.values()].map((p) => p.photoId)
}

/**
 * Back to what the scanner read from the path, with no provider data.
 * Uploaded images and the other fields an admin set stay, as they belong
 * to no match.
 */
async function reset(
  row: TitleRow,
  provider: MetadataProviderId | null,
): Promise<void> {
  const local = localName(row.path, row.kind)
  const done = await db.transaction(async (tx) => {
    const kept = await readChoices(tx, row.id, { onlyUploads: true })
    // A scan regrouped its files meanwhile.
    if (!kept) return false
    const values = lockTitle(
      {
        name: local.name,
        sortName: sortName(local.name),
        originalName: null,
        originalLanguage: null,
        year: local.year,
        overview: null,
        tagline: null,
        genres: [],
        rating: null,
        contentRating: null,
        releaseDate: null,
        status: null,
        runtimeMinutes: null,
        studios: [],
        trailers: [],
        posterId: null,
        backdropId: null,
        logoId: null,
        lockedFields: [],
      },
      kept.title,
    )
    await tx
      .update(title)
      .set({
        ...values,
        provider,
        providerId: null,
        externalIds: local.ids,
        refreshedAt: new Date(),
      })
      .where(eq(title.id, row.id))
    await tx.delete(season).where(eq(season.titleId, row.id))
    await tx.delete(episode).where(eq(episode.titleId, row.id))
    await tx.delete(credit).where(eq(credit.titleId, row.id))
    const { seasons, episodes } = lockedOnly(row.id, kept)
    if (seasons.length > 0) await tx.insert(season).values(seasons)
    if (episodes.length > 0) await tx.insert(episode).values(episodes)
    return true
  })
  if (done) libraryChanged(row.libraryId)
}

/** Whether the title was still there to save to. */
async function save(
  row: TitleRow,
  provider: MetadataProviderId,
  details: TitleDetails,
  folderIds: ExternalIds,
): Promise<boolean> {
  const local = localName(row.path, row.kind)
  const name = details.name.trim() || local.name
  // Images picked from the provider show the old match after a new one.
  const rematched = row.provider !== provider || row.providerId !== details.id
  const downloads = await db.transaction(async (tx) => {
    const kept = await readChoices(tx, row.id, { onlyUploads: rematched })
    // A scan regrouped its files meanwhile, and its seasons, episodes,
    // and credits would have no title to belong to.
    if (!kept) return null
    const art = await saveArtwork(
      [
        details.images.poster,
        details.images.backdrop,
        details.images.logo,
        ...details.seasons.map((s) => s.poster),
        ...details.episodes.map((e) => e.still),
        ...details.credits.map((c) => c.photo),
      ],
      tx,
    )
    const id = (url: string | null) => (url ? (art.get(url) ?? null) : null)
    // The admin's value where they set one, else the provider's.
    const values = lockTitle(
      {
        name,
        sortName: sortName(name),
        originalName:
          details.originalName && details.originalName !== name
            ? details.originalName
            : null,
        originalLanguage: details.originalLanguage,
        year: details.year ?? local.year,
        overview: details.overview,
        tagline: details.tagline,
        genres: details.genres,
        rating: details.rating,
        contentRating: details.contentRating,
        releaseDate: details.releaseDate,
        status: details.status,
        runtimeMinutes: details.runtimeMinutes,
        studios: details.studios,
        trailers: details.trailers,
        posterId: id(details.images.poster),
        backdropId: id(details.images.backdrop),
        logoId: id(details.images.logo),
        lockedFields: [],
      },
      kept.title,
    )
    await tx
      .update(title)
      .set({
        ...values,
        provider,
        providerId: details.id,
        externalIds: { ...folderIds, ...details.externalIds },
        refreshedAt: new Date(),
      })
      .where(eq(title.id, row.id))

    await tx.delete(season).where(eq(season.titleId, row.id))
    const extra = lockedOnly(row.id, kept, {
      seasons: new Set(details.seasons.map((s) => s.number)),
      episodes: new Set(
        details.episodes.map((e) => episodeKey(e.season, e.episode)),
      ),
    })
    const seasons = [
      ...details.seasons.map((s) =>
        keepLocked(
          {
            ...blankSeason(row.id, s.number),
            overview: s.overview,
            rating: s.rating,
            posterId: id(s.poster),
          },
          kept.seasons.get(s.number),
          SEASON_LOCK_COLUMNS,
        ),
      ),
      ...extra.seasons,
    ]
    for (let i = 0; i < seasons.length; i += BATCH_SIZE) {
      await tx
        .insert(season)
        .values(seasons.slice(i, i + BATCH_SIZE))
        .onConflictDoNothing()
    }

    await tx.delete(episode).where(eq(episode.titleId, row.id))
    const episodes = [
      ...details.episodes.map((e) =>
        keepLocked(
          {
            ...blankEpisode(row.id, e.season, e.episode),
            name: e.name,
            overview: e.overview,
            airDate: e.airDate,
            runtimeMinutes: e.runtimeMinutes,
            rating: e.rating,
            stillId: id(e.still),
          },
          kept.episodes.get(episodeKey(e.season, e.episode)),
          EPISODE_LOCK_COLUMNS,
        ),
      ),
      ...extra.episodes,
    ]
    for (let i = 0; i < episodes.length; i += BATCH_SIZE) {
      await tx
        .insert(episode)
        .values(episodes.slice(i, i + BATCH_SIZE))
        // Providers occasionally list an episode twice.
        .onConflictDoNothing()
    }

    const photos = await saveCredits(tx, row.id, provider, details.credits, id)
    return {
      covers: [values.posterId, values.backdropId],
      rest: [
        values.logoId,
        ...seasons.map((s) => s.posterId),
        ...episodes.map((e) => e.stillId),
        ...photos,
      ],
    }
  })
  if (!downloads) return false
  // Every image downloads now, as in Jellyfin, so the placeholders are
  // there before anyone looks. Posters and backdrops go first, since the
  // library and Home show them.
  queueArtwork(downloads.covers, "normal")
  queueArtwork(downloads.rest, "low")
  return true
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

/** Shorter prefixes match too many unrelated titles to be worth a search. */
const MIN_PREFIX_WORDS = 3

/**
 * Match a title at its library's provider and store what it returns. The
 * id comes from, in order: the caller (a manual match), a `{tvdb-123}` tag
 * in the folder name, the earlier match, ids another provider found, and
 * last a search by the folder's name and year.
 */
async function refreshTitle(
  row: TitleRow,
  lib: LibraryRow,
  options: { providerId?: string } = {},
): Promise<void> {
  const source = sourceFor(lib)
  if (!source) {
    if (row.provider !== null) await reset(row, null)
    return
  }
  const lookup = lookupFor(row, lib)
  const local = localName(row.path, row.kind)
  const known: ExternalIds = { ...row.externalIds, ...local.ids }

  let id: string | null =
    options.providerId ??
    local.ids[source.id] ??
    (row.provider === source.id ? row.providerId : null)
  id ??= await source.lookup(known, lookup)
  id ??= await searchFor(source, lookup, local)
  if (!id) {
    log.info(`No ${source.name} match for ${row.path}`)
    await reset(row, source.id)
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
  if (!(await save(row, source.id, filled, local.ids))) return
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

async function runRefresh(job: RefreshJob): Promise<void> {
  const [row] = await db.select().from(title).where(eq(title.id, job.titleId))
  if (!row) return
  const [lib] = await db
    .select()
    .from(library)
    .where(eq(library.id, row.libraryId))
  if (!lib) return
  if (!job.force && !job.providerId && !needsRefresh(row, lib)) return
  try {
    await refreshTitle(row, lib, { providerId: job.providerId })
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
 *
 * Admins can't change the four. A title is a few requests, and the TMDB
 * and TheTVDB clients allow 6 and 4 in flight, so more titles at once
 * mostly wait on those limits. Staying under TMDB's leaves room for
 * searches from the identify dialog, which share it.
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
  }),
  joinsRunning: (running, incoming) =>
    incoming.providerId === undefined && (!incoming.force || running.force),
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
  options: { providerId?: string } = {},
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
  const libs = await db
    .select()
    .from(library)
    .where(options.libraryId ? eq(library.id, options.libraryId) : undefined)
  const now = Date.now()
  const jobs: RefreshJob[] = []
  for (const lib of libs) {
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
