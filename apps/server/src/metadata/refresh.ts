import {
  EPISODE_LOCKABLE_FIELDS,
  type EpisodeLockableField,
  type MetadataProviderId,
  type RefreshMode,
  SEASON_LOCKABLE_FIELDS,
  type TitleKind,
  type TitleLockableField,
} from "@matinee/contracts"
import {
  artwork,
  collection,
  collectionItem,
  credit,
  episode,
  type EpisodeRow,
  type ExternalIds,
  library,
  libraryFolder,
  type LibraryRow,
  mediaItem,
  type MediaItemRow,
  person,
  season,
  type SeasonRow,
  title,
  type TitleRow,
} from "@matinee/db"
import { and, asc, count, eq, isNotNull, isNull, sql } from "drizzle-orm"

import type { Tx } from "../auth/users"
import { lookupProvider, scoresProvider } from "../catalog/cache"
import { db } from "../db"
import { ShownError } from "../errors"
import { defineQueue } from "../jobs/queue"
import { reattachWatchState } from "../library/detached"
import {
  discoverLocalArtwork,
  type ImportedLocalArtwork,
  importLocalArtwork,
  type LocalMediaFile,
} from "../library/local-artwork"
import { localName, remapShowAbsoluteItems } from "../library/titles"
import { log } from "../log"
import {
  localArtworkSources,
  queueArtwork,
  saveArtwork,
  saveLocalArtwork,
  uploadedArtwork,
} from "../media/artwork"
import { captureVideoFrame, extractAttachedPic } from "../media/frame-capture"
import { probeItem } from "../media/probe"
import { sortName } from "../media/title"
import { libraryChanged } from "../requests/arrival"
import {
  type Choices,
  EPISODE_IMAGE_COLUMNS,
  EPISODE_LOCK_COLUMNS,
  episodeKey,
  keepLocked,
  mergeRow,
  mergeTitle,
  readChoices,
  SEASON_IMAGE_COLUMNS,
  SEASON_LOCK_COLUMNS,
  shouldReplaceCredits,
  type TitleValues,
} from "./choices"
import { bestMatch } from "./match"
import {
  discoverEpisodeNfos,
  discoverTitleNfo,
  type NfoEpisode,
  type NfoTitle,
} from "./nfo"
import { pickContentRating, ratingCountryOf } from "./ratings"
import { loadMetadataSettings, onMetadataSettingsChange } from "./settings"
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
    episodeOrder: row.kind === "show" ? row.episodeOrder : null,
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

type TitleFile = { item: MediaItemRow; rootPath: string }

type LocalSources = {
  files: TitleFile[]
  localFiles: LocalMediaFile[]
  artwork: ImportedLocalArtwork
  titleNfo: NfoTitle | null
  episodeNfos: Map<string, NfoEpisode>
}

const TITLE_NFO_LOCKDATA_FIELDS: readonly TitleLockableField[] = [
  "name",
  "sortName",
  "originalName",
  "year",
  "overview",
  "tagline",
  "genres",
  "rating",
  "contentRating",
  "releaseDate",
  "status",
  "runtimeMinutes",
  "studios",
  "externalIds",
]

const EPISODE_NFO_LOCKDATA_FIELDS: readonly EpisodeLockableField[] = [
  "name",
  "overview",
  "airDate",
  "runtimeMinutes",
  "rating",
]

function nfoTitleLocks(nfo: NfoTitle | null): TitleLockableField[] {
  if (!nfo) return []
  const set = new Set<TitleLockableField>(nfo.lockedFields)
  if (nfo.lockData) {
    for (const field of TITLE_NFO_LOCKDATA_FIELDS) set.add(field)
  }
  return [...set]
}

function nfoEpisodeLocks(nfo: NfoEpisode | null): EpisodeLockableField[] {
  if (!nfo) return []
  const set = new Set<EpisodeLockableField>(nfo.lockedFields)
  if (nfo.lockData) {
    for (const field of EPISODE_NFO_LOCKDATA_FIELDS) set.add(field)
  }
  return [...set]
}

function mergeLockLists<Field extends string>(
  base: readonly Field[],
  extra: readonly Field[],
): Field[] {
  if (extra.length === 0) return [...base]
  return [...new Set([...base, ...extra])]
}

async function loadTitleFiles(titleId: string): Promise<TitleFile[]> {
  return db
    .select({ item: mediaItem, rootPath: libraryFolder.path })
    .from(mediaItem)
    .innerJoin(libraryFolder, eq(libraryFolder.id, mediaItem.folderId))
    .where(eq(mediaItem.titleId, titleId))
    .orderBy(
      asc(mediaItem.seasonNumber),
      asc(mediaItem.episodeNumber),
      asc(mediaItem.path),
    )
}

function toLocalFiles(files: readonly TitleFile[]): LocalMediaFile[] {
  return files.map(({ item, rootPath }) => ({
    rootPath,
    filePath: item.path,
    role: item.role,
    seasonNumber: item.seasonNumber,
    episodeNumber: item.episodeNumber,
  }))
}

async function loadLocalSources(
  row: TitleRow,
  existing?: { files: TitleFile[]; titleNfo: NfoTitle | null },
): Promise<LocalSources> {
  const files = existing?.files ?? (await loadTitleFiles(row.id))
  const localFiles = toLocalFiles(files)
  const [discovered, titleNfo, episodeNfos] = await Promise.all([
    discoverLocalArtwork({
      kind: row.kind,
      titlePath: row.path,
      files: localFiles,
    }),
    existing !== undefined
      ? Promise.resolve(existing.titleNfo)
      : discoverTitleNfo({
          kind: row.kind,
          titlePath: row.path,
          files: localFiles,
        }),
    row.kind === "show"
      ? discoverEpisodeNfos(localFiles)
      : Promise.resolve(new Map<string, NfoEpisode>()),
  ])
  const imported = await importLocalArtwork(discovered, (bytes) =>
    saveLocalArtwork(bytes, "sidecar"),
  )
  return {
    files,
    localFiles,
    artwork: imported,
    titleNfo,
    episodeNfos,
  }
}

function primaryMainFile(files: readonly TitleFile[]): MediaItemRow | null {
  return (
    files.find((f) => f.item.role === "main")?.item ?? files[0]?.item ?? null
  )
}

function episodeFilesMap(
  files: readonly TitleFile[],
): Map<string, MediaItemRow> {
  const byEpisode = new Map<string, MediaItemRow>()
  for (const { item } of files) {
    if (
      item.role !== "main" ||
      item.seasonNumber === null ||
      item.episodeNumber === null
    ) {
      continue
    }
    const key = episodeKey(item.seasonNumber, item.episodeNumber)
    if (!byEpisode.has(key)) byEpisode.set(key, item)
  }
  return byEpisode
}

async function ensureProbe(item: MediaItemRow): Promise<MediaItemRow> {
  if (item.probedAt !== null) return item
  const probe = await probeItem(item).catch(() => null)
  if (!probe) return item
  return {
    ...item,
    probe,
    durationSeconds: probe.format.durationSeconds ?? item.durationSeconds,
    probedAt: new Date(),
  }
}

/** Extract embedded cover art (`attached_pic === 1`) or grab a 10% video frame. */
async function captureFallbackArtwork(
  item: MediaItemRow,
): Promise<string | null> {
  const probed = await ensureProbe(item)
  const picIndex = probed.probe?.attachedPicIndex
  if (picIndex !== undefined && picIndex !== null) {
    const embedded = await extractAttachedPic(probed.path, picIndex)
    if (embedded) return embedded
  }
  return captureVideoFrame(probed.path, probed.durationSeconds)
}

/**
 * Overlay `.nfo` values onto provider `fresh` title metadata: fields locked by
 * the NFO (`<lockdata>true</lockdata>` or `<lockedfields>`) override provider
 * values, and non-empty NFO values fill any empty provider fields.
 */
function applyNfoToFreshTitle(
  fresh: TitleValues,
  nfo: NfoTitle | null,
): TitleValues {
  if (!nfo) return fresh
  const locked = new Set(nfoTitleLocks(nfo))
  const pick = <T>(
    field: TitleLockableField,
    nfoValue: T | null,
    providerValue: T | null,
  ): T | null => {
    if (nfoValue === null) return providerValue
    return locked.has(field) ? nfoValue : (providerValue ?? nfoValue)
  }
  const pickList = (
    field: TitleLockableField,
    nfoValue: string[],
    providerValue: string[],
  ): string[] => {
    if (nfoValue.length === 0) return providerValue
    if (locked.has(field)) return nfoValue
    return providerValue.length > 0 ? providerValue : nfoValue
  }

  const nextName =
    nfo.title !== null && locked.has("name")
      ? nfo.title
      : fresh.name || (nfo.title ?? "")
  const nextSortName =
    nfo.sortTitle !== null && locked.has("sortName")
      ? nfo.sortTitle.toLowerCase()
      : nextName !== fresh.name
        ? sortName(nextName)
        : fresh.sortName
  const originalCandidate = pick(
    "originalName",
    nfo.originalTitle,
    fresh.originalName,
  )

  return {
    ...fresh,
    name: nextName,
    sortName: nextSortName,
    originalName:
      originalCandidate && originalCandidate !== nextName
        ? originalCandidate
        : null,
    year: pick("year", nfo.year, fresh.year),
    overview: pick("overview", nfo.overview, fresh.overview),
    tagline: pick("tagline", nfo.tagline, fresh.tagline),
    genres: pickList("genres", nfo.genres, fresh.genres),
    rating: pick("rating", nfo.rating, fresh.rating),
    contentRating: pick(
      "contentRating",
      nfo.contentRating,
      fresh.contentRating,
    ),
    releaseDate: pick("releaseDate", nfo.releaseDate, fresh.releaseDate),
    status: pick("status", nfo.status, fresh.status),
    runtimeMinutes: pick(
      "runtimeMinutes",
      nfo.runtimeMinutes,
      fresh.runtimeMinutes,
    ),
    studios: pickList("studios", nfo.studios, fresh.studios),
    externalIds: locked.has("externalIds")
      ? { ...fresh.externalIds, ...nfo.externalIds }
      : { ...nfo.externalIds, ...fresh.externalIds },
  }
}

/** Overlay episode `.nfo` fields onto provider `fresh` episode metadata. */
function applyNfoToFreshEpisode(
  fresh: EpisodeRow,
  nfo: NfoEpisode | undefined,
): EpisodeRow {
  if (!nfo) return fresh
  const locked = new Set(nfoEpisodeLocks(nfo))
  const pick = <T>(
    field: EpisodeLockableField,
    nfoValue: T | null,
    providerValue: T | null,
  ): T | null => {
    if (nfoValue === null) return providerValue
    return locked.has(field) ? nfoValue : (providerValue ?? nfoValue)
  }
  return {
    ...fresh,
    name: pick("name", nfo.title, fresh.name),
    overview: pick("overview", nfo.overview, fresh.overview),
    airDate: pick("airDate", nfo.airDate, fresh.airDate),
    runtimeMinutes: pick(
      "runtimeMinutes",
      nfo.runtimeMinutes,
      fresh.runtimeMinutes,
    ),
    rating: pick("rating", nfo.rating, fresh.rating),
  }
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
          // Preserve admin-uploaded portraits (`artwork.url is null`).
          photoId: sql`case when exists (select 1 from ${artwork} where ${artwork.id} = ${person.photoId} and ${artwork.url} is null) then ${person.photoId} else coalesce(excluded.photo_id, ${person.photoId}) end`,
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
    const uploadedPhotos = await uploadedArtwork(rows.map((r) => r.photoId))
    for (const row of rows) {
      const key = row.name.toLowerCase()
      byName.set(key, row.id)
      if (row.photoId !== null && uploadedPhotos.has(row.photoId)) continue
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
 * Back to local metadata (`.nfo`, embedded container tags, folder names) and
 * local artwork (sidecars, embedded cover art, 10% frame capture), with no
 * provider data. Uploaded images and locked admin fields stay.
 */
async function reset(
  row: TitleRow,
  provider: MetadataProviderId | null,
  mode: RefreshMode = "unlocked",
  existing?: { files: TitleFile[]; titleNfo: NfoTitle | null },
): Promise<void> {
  const local = localName(row.path, row.kind)
  const sources = await loadLocalSources(row, existing)
  const nfo = sources.titleNfo
  const primary = primaryMainFile(sources.files)
  const probedPrimary = primary ? await ensureProbe(primary) : null
  const containerTags =
    row.kind === "movie" ? (probedPrimary?.probe?.tags ?? null) : null

  const existingLocalKinds = await localArtworkSources([row.posterId])
  const keepExistingFallbackPoster =
    row.posterId !== null &&
    (mode === "missing" ||
      (mode === "unlocked" &&
        (existingLocalKinds.get(row.posterId) === "embedded" ||
          existingLocalKinds.get(row.posterId) === "frame")))

  let fallbackPosterId: string | null = null
  if (
    !sources.artwork.posterId &&
    !row.lockedFields.includes("poster") &&
    probedPrimary
  ) {
    fallbackPosterId = keepExistingFallbackPoster
      ? row.posterId
      : await captureFallbackArtwork(probedPrimary)
  }

  // Fallback episode stills for shows with local files lacking sidecar stills.
  const epFiles =
    row.kind === "show"
      ? episodeFilesMap(sources.files)
      : new Map<string, MediaItemRow>()
  const existingEpisodes =
    row.kind === "show"
      ? await db.select().from(episode).where(eq(episode.titleId, row.id))
      : []
  const existingEpisodeByKey = new Map(
    existingEpisodes.map((e) => [
      episodeKey(e.seasonNumber, e.episodeNumber),
      e,
    ]),
  )
  const existingEpKinds = await localArtworkSources(
    existingEpisodes.map((e) => e.stillId),
  )

  const probedEpFiles = new Map<string, MediaItemRow>()
  const fallbackEpisodeStills = new Map<string, string>()
  for (const [key, file] of epFiles) {
    const existingEp = existingEpisodeByKey.get(key)
    const probed = await ensureProbe(file)
    probedEpFiles.set(key, probed)
    if (sources.artwork.episodes.has(key)) continue
    if (existingEp?.lockedFields.includes("still")) continue
    const existingKind = existingEp?.stillId
      ? existingEpKinds.get(existingEp.stillId)
      : undefined
    if (
      existingEp?.stillId &&
      (mode === "missing" ||
        (mode === "unlocked" &&
          (existingKind === "embedded" || existingKind === "frame")))
    ) {
      fallbackEpisodeStills.set(key, existingEp.stillId)
      continue
    }
    const captured = await captureFallbackArtwork(probed)
    if (captured) fallbackEpisodeStills.set(key, captured)
  }

  const name = nfo?.title ?? containerTags?.title ?? local.name
  const freshTitle: TitleValues = {
    name,
    sortName: nfo?.sortTitle ? nfo.sortTitle.toLowerCase() : sortName(name),
    originalName:
      nfo?.originalTitle && nfo.originalTitle !== name
        ? nfo.originalTitle
        : null,
    originalLanguage: null,
    year: nfo?.year ?? containerTags?.year ?? local.year,
    overview: nfo?.overview ?? containerTags?.overview ?? null,
    tagline: nfo?.tagline ?? null,
    genres: nfo?.genres ?? [],
    rating: nfo?.rating ?? null,
    contentRating: nfo?.contentRating ?? null,
    contentRatings: {},
    releaseDate: nfo?.releaseDate ?? null,
    status: nfo?.status ?? null,
    runtimeMinutes: nfo?.runtimeMinutes ?? null,
    studios: nfo?.studios ?? [],
    tags: mode === "all" ? [] : row.tags,
    trailers: [],
    externalIds: { ...nfo?.externalIds, ...local.ids },
    posterId: sources.artwork.posterId ?? fallbackPosterId,
    backdropId: sources.artwork.backdropId,
    logoId: sources.artwork.logoId,
    lockedFields: [],
  }
  const titleNfoLocks = mode === "all" ? [] : nfoTitleLocks(nfo)

  const downloads = await db.transaction(async (tx) => {
    const kept = await readChoices(tx, row.id, {
      onlyUploads: true,
      allRows: mode === "missing" || mode === "images",
    })
    // A scan regrouped its files meanwhile.
    if (!kept) return null
    const uploads =
      mode === "all"
        ? await uploadedArtwork([
            kept.title.posterId,
            kept.title.backdropId,
            kept.title.logoId,
            ...[...kept.seasons.values()].map((s) => s.posterId),
            ...[...kept.episodes.values()].map((e) => e.stillId),
          ])
        : undefined
    const mergedTitle = mergeTitle({
      mode,
      fresh: freshTitle,
      current: kept.title,
      uploads,
    })
    const values: TitleValues = {
      ...mergedTitle,
      lockedFields: mergeLockLists(mergedTitle.lockedFields, titleNfoLocks),
    }
    await tx
      .update(title)
      .set({
        ...values,
        provider,
        providerId: null,
        refreshedAt: new Date(),
      })
      .where(eq(title.id, row.id))

    const seasonNumbers = new Set<number>([
      ...sources.artwork.seasons.keys(),
      ...kept.seasons.keys(),
    ])
    const nextSeasons: SeasonRow[] = []
    for (const number of seasonNumbers) {
      const current = kept.seasons.get(number)
      const localPoster = sources.artwork.seasons.get(number) ?? null
      if (!localPoster && !current) continue
      const merged = mergeRow({
        mode,
        fresh: { ...blankSeason(row.id, number), posterId: localPoster },
        current,
        columns: SEASON_LOCK_COLUMNS,
        fields: SEASON_LOCKABLE_FIELDS,
        images: SEASON_IMAGE_COLUMNS,
        uploads,
      })
      if (
        merged.posterId !== null ||
        merged.overview !== null ||
        merged.rating !== null ||
        merged.lockedFields.length > 0
      ) {
        nextSeasons.push(merged)
      }
    }

    const epKeys = new Set<string>([
      ...epFiles.keys(),
      ...sources.artwork.episodes.keys(),
      ...sources.episodeNfos.keys(),
      ...kept.episodes.keys(),
    ])
    const nextEpisodes: EpisodeRow[] = []
    for (const key of epKeys) {
      const current = kept.episodes.get(key)
      const epNfo = sources.episodeNfos.get(key)
      const probed = probedEpFiles.get(key)
      const epTags = probed?.probe?.tags ?? null
      const stillId =
        sources.artwork.episodes.get(key) ??
        fallbackEpisodeStills.get(key) ??
        null
      const seasonNumber =
        probed?.seasonNumber ?? current?.seasonNumber ?? epNfo?.season ?? null
      const episodeNumber =
        probed?.episodeNumber ??
        current?.episodeNumber ??
        epNfo?.episode ??
        null
      if (seasonNumber === null || episodeNumber === null) continue
      const freshEp: EpisodeRow = {
        ...blankEpisode(row.id, seasonNumber, episodeNumber),
        name: epNfo?.title ?? epTags?.title ?? null,
        overview: epNfo?.overview ?? epTags?.overview ?? null,
        airDate: epNfo?.airDate ?? null,
        runtimeMinutes: epNfo?.runtimeMinutes ?? null,
        rating: epNfo?.rating ?? null,
        stillId,
      }
      const mergedEp = mergeRow({
        mode,
        fresh: freshEp,
        current,
        columns: EPISODE_LOCK_COLUMNS,
        fields: EPISODE_LOCKABLE_FIELDS,
        images: EPISODE_IMAGE_COLUMNS,
        uploads,
      })
      const withLocks: EpisodeRow = {
        ...mergedEp,
        lockedFields:
          mode === "all"
            ? mergedEp.lockedFields
            : mergeLockLists(
                mergedEp.lockedFields,
                nfoEpisodeLocks(epNfo ?? null),
              ),
      }
      if (
        withLocks.name !== null ||
        withLocks.overview !== null ||
        withLocks.airDate !== null ||
        withLocks.runtimeMinutes !== null ||
        withLocks.rating !== null ||
        withLocks.stillId !== null ||
        withLocks.lockedFields.length > 0
      ) {
        nextEpisodes.push(withLocks)
      }
    }

    await tx.delete(season).where(eq(season.titleId, row.id))
    await tx.delete(episode).where(eq(episode.titleId, row.id))
    if (!kept.title.lockedFields.includes("credits")) {
      await tx.delete(credit).where(eq(credit.titleId, row.id))
    }
    for (let i = 0; i < nextSeasons.length; i += BATCH_SIZE) {
      await tx
        .insert(season)
        .values(nextSeasons.slice(i, i + BATCH_SIZE))
        .onConflictDoNothing()
    }
    for (let i = 0; i < nextEpisodes.length; i += BATCH_SIZE) {
      await tx
        .insert(episode)
        .values(nextEpisodes.slice(i, i + BATCH_SIZE))
        .onConflictDoNothing()
    }
    return {
      covers: [values.posterId, values.backdropId],
      rest: [
        values.logoId,
        ...nextSeasons.map((s) => s.posterId),
        ...nextEpisodes.map((e) => e.stillId),
      ],
    }
  })
  if (!downloads) return
  queueArtwork(downloads.covers, "normal")
  queueArtwork(downloads.rest, "low")
  libraryChanged(row.libraryId)
}

/**
 * Unmatch a title back to local-only, clearing provider metadata and
 * provider-picked images while keeping uploaded images and locked fields.
 */
export async function unmatchTitle(row: TitleRow): Promise<void> {
  await reset(row, null)
}

/** Whether the title was still there to save to. */
async function save(
  row: TitleRow,
  provider: MetadataProviderId,
  details: TitleDetails,
  folderIds: ExternalIds,
  ratingCountry: string,
  mode: RefreshMode = "unlocked",
  existingLocal?: { files: TitleFile[]; titleNfo: NfoTitle | null },
): Promise<boolean> {
  const local = localName(row.path, row.kind)
  const localSources = await loadLocalSources(row, existingLocal)
  const name = details.name.trim() || local.name
  // Images picked from the provider show the old match after a new one.
  const rematched = row.provider !== provider || row.providerId !== details.id
  const allRows = mode === "missing" || mode === "images"

  // Fallback embedded art / frame capture when neither local sidecar nor provider has artwork.
  let fallbackPosterId: string | null = null
  if (
    row.kind === "movie" &&
    !localSources.artwork.posterId &&
    !details.images.poster &&
    !row.lockedFields.includes("poster")
  ) {
    const primary = primaryMainFile(localSources.files)
    if (primary) fallbackPosterId = await captureFallbackArtwork(primary)
  }

  const epFiles =
    row.kind === "show"
      ? episodeFilesMap(localSources.files)
      : new Map<string, MediaItemRow>()
  const providerStillByKey = new Map(
    details.episodes.map((e) => [episodeKey(e.season, e.episode), e.still]),
  )
  const fallbackEpisodeStills = new Map<string, string>()
  if (row.kind === "show" && epFiles.size > 0) {
    const existingEps = await db
      .select({
        seasonNumber: episode.seasonNumber,
        episodeNumber: episode.episodeNumber,
        stillId: episode.stillId,
        lockedFields: episode.lockedFields,
      })
      .from(episode)
      .where(eq(episode.titleId, row.id))
    const existingByKey = new Map(
      existingEps.map((e) => [episodeKey(e.seasonNumber, e.episodeNumber), e]),
    )
    const existingKinds = await localArtworkSources(
      existingEps.map((e) => e.stillId),
    )
    for (const [key, file] of epFiles) {
      if (localSources.artwork.episodes.has(key)) continue
      if (providerStillByKey.get(key)) continue
      const current = existingByKey.get(key)
      if (current?.lockedFields.includes("still")) continue
      const existingKind = current?.stillId
        ? existingKinds.get(current.stillId)
        : undefined
      if (
        current?.stillId &&
        (mode === "missing" ||
          (mode === "unlocked" &&
            (existingKind === "embedded" || existingKind === "frame")))
      ) {
        fallbackEpisodeStills.set(key, current.stillId)
        continue
      }
      const captured = await captureFallbackArtwork(file)
      if (captured) fallbackEpisodeStills.set(key, captured)
    }
  }

  const downloads = await db.transaction(async (tx) => {
    const kept = await readChoices(tx, row.id, {
      onlyUploads: rematched,
      allRows,
    })
    // A scan regrouped its files meanwhile, and its seasons, episodes,
    // and credits would have no title to belong to.
    if (!kept) return null
    const uploads =
      mode === "all"
        ? await uploadedArtwork([
            kept.title.posterId,
            kept.title.backdropId,
            kept.title.logoId,
            ...[...kept.seasons.values()].map((s) => s.posterId),
            ...[...kept.episodes.values()].map((e) => e.stillId),
          ])
        : undefined
    const art = await saveArtwork(
      [
        details.images.poster,
        details.images.backdrop,
        details.images.logo,
        ...details.seasons.map((s) => s.poster),
        ...details.episodes.map((e) => e.still),
        ...(mode === "images" ? [] : details.credits.map((c) => c.photo)),
        details.tmdbCollection?.poster ?? null,
        details.tmdbCollection?.backdrop ?? null,
      ],
      tx,
    )
    const id = (url: string | null) => (url ? (art.get(url) ?? null) : null)
    const freshTitle = applyNfoToFreshTitle(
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
        contentRating:
          pickContentRating(details.contentRatings, ratingCountry) ??
          details.contentRating,
        contentRatings: details.contentRatings,
        releaseDate: details.releaseDate,
        status: details.status,
        runtimeMinutes: details.runtimeMinutes,
        studios: details.studios,
        tags: mode === "all" ? [] : kept.title.tags,
        trailers: details.trailers,
        externalIds: { ...folderIds, ...details.externalIds },
        // Local sidecar art wins over remote provider art when unlocked; locked UI uploads/picks still win in mergeTitle.
        posterId:
          localSources.artwork.posterId ??
          id(details.images.poster) ??
          fallbackPosterId,
        backdropId:
          localSources.artwork.backdropId ?? id(details.images.backdrop),
        logoId: localSources.artwork.logoId ?? id(details.images.logo),
        lockedFields: [],
      },
      localSources.titleNfo,
    )
    const mergedTitle = mergeTitle({
      mode,
      fresh: freshTitle,
      current: kept.title,
      uploads,
    })
    const values: TitleValues = {
      ...mergedTitle,
      lockedFields:
        mode === "all"
          ? mergedTitle.lockedFields
          : mergeLockLists(
              mergedTitle.lockedFields,
              nfoTitleLocks(localSources.titleNfo),
            ),
    }
    await tx
      .update(title)
      .set({
        ...values,
        provider,
        providerId: details.id,
        refreshedAt: new Date(),
      })
      .where(eq(title.id, row.id))

    if (row.kind === "movie" && details.tmdbCollection) {
      const tmdbCol = details.tmdbCollection
      const colPoster = id(tmdbCol.poster)
      const colBackdrop = id(tmdbCol.backdrop)
      const [colRow] = await tx
        .insert(collection)
        .values({
          name: tmdbCol.name,
          sortName: sortName(tmdbCol.name),
          posterId: colPoster,
          backdropId: colBackdrop,
          tmdbCollectionId: tmdbCol.id,
          autoGenerated: true,
        })
        .onConflictDoUpdate({
          target: collection.tmdbCollectionId,
          set: {
            posterId: sql`coalesce(${collection.posterId}, excluded.poster_id)`,
            backdropId: sql`coalesce(${collection.backdropId}, excluded.backdrop_id)`,
          },
        })
        .returning({ id: collection.id })
      if (colRow) {
        const [posRow] = await tx
          .select({
            maxPos: sql<number>`coalesce(max(${collectionItem.position}), -1)`,
          })
          .from(collectionItem)
          .where(eq(collectionItem.collectionId, colRow.id))
        await tx
          .insert(collectionItem)
          .values({
            collectionId: colRow.id,
            titleId: row.id,
            position: (posRow?.maxPos ?? -1) + 1,
          })
          .onConflictDoNothing()
      }
    }

    const listedSeasons = new Set(details.seasons.map((s) => s.number))
    const listedEpisodes = new Set(
      details.episodes.map((e) => episodeKey(e.season, e.episode)),
    )
    const extraSeasons: SeasonRow[] = allRows
      ? [...kept.seasons]
          .filter(([number]) => !listedSeasons.has(number))
          .map(([, current]) => current)
      : mode === "all"
        ? [...kept.seasons]
            .filter(([number]) => !listedSeasons.has(number))
            .map(([number, current]) =>
              mergeRow({
                mode: "all",
                fresh: blankSeason(row.id, number),
                current,
                columns: SEASON_LOCK_COLUMNS,
                fields: SEASON_LOCKABLE_FIELDS,
                images: SEASON_IMAGE_COLUMNS,
                uploads,
              }),
            )
            .filter((s) => s.lockedFields.length > 0)
        : lockedOnly(row.id, kept, {
            seasons: listedSeasons,
            episodes: listedEpisodes,
          }).seasons

    // Local season posters for seasons not listed by the provider.
    const extraSeasonNumbers = new Set(extraSeasons.map((s) => s.number))
    for (const [number, posterId] of localSources.artwork.seasons) {
      if (listedSeasons.has(number)) continue
      if (extraSeasonNumbers.has(number)) {
        const idx = extraSeasons.findIndex((s) => s.number === number)
        const existing = extraSeasons[idx]
        if (existing && !existing.lockedFields.includes("poster")) {
          extraSeasons[idx] = { ...existing, posterId }
        }
      } else {
        extraSeasons.push({ ...blankSeason(row.id, number), posterId })
      }
    }

    const extraEpisodes: EpisodeRow[] = allRows
      ? [...kept.episodes]
          .filter(([key]) => !listedEpisodes.has(key))
          .map(([, current]) => current)
      : mode === "all"
        ? [...kept.episodes]
            .filter(([key]) => !listedEpisodes.has(key))
            .map(([, current]) =>
              mergeRow({
                mode: "all",
                fresh: blankEpisode(
                  row.id,
                  current.seasonNumber,
                  current.episodeNumber,
                ),
                current,
                columns: EPISODE_LOCK_COLUMNS,
                fields: EPISODE_LOCKABLE_FIELDS,
                images: EPISODE_IMAGE_COLUMNS,
                uploads,
              }),
            )
            .filter((e) => e.lockedFields.length > 0)
        : lockedOnly(row.id, kept, {
            seasons: listedSeasons,
            episodes: listedEpisodes,
          }).episodes

    // Local episode NFOs / sidecar stills / frame captures for unlisted episodes.
    const extraEpByKey = new Map(
      extraEpisodes.map((e) => [
        episodeKey(e.seasonNumber, e.episodeNumber),
        e,
      ]),
    )
    const localExtraEpKeys = new Set<string>([
      ...localSources.artwork.episodes.keys(),
      ...fallbackEpisodeStills.keys(),
      ...localSources.episodeNfos.keys(),
    ])
    for (const key of localExtraEpKeys) {
      if (listedEpisodes.has(key)) continue
      const file = epFiles.get(key)
      const epNfo = localSources.episodeNfos.get(key)
      const existing = extraEpByKey.get(key)
      const seasonNumber =
        file?.seasonNumber ?? existing?.seasonNumber ?? epNfo?.season ?? null
      const episodeNumber =
        file?.episodeNumber ?? existing?.episodeNumber ?? epNfo?.episode ?? null
      if (seasonNumber === null || episodeNumber === null) continue
      const stillId =
        localSources.artwork.episodes.get(key) ??
        fallbackEpisodeStills.get(key) ??
        null
      const freshEp = applyNfoToFreshEpisode(
        { ...blankEpisode(row.id, seasonNumber, episodeNumber), stillId },
        epNfo,
      )
      const mergedEp = mergeRow({
        mode,
        fresh: freshEp,
        current: existing,
        columns: EPISODE_LOCK_COLUMNS,
        fields: EPISODE_LOCKABLE_FIELDS,
        images: EPISODE_IMAGE_COLUMNS,
        uploads,
      })
      extraEpByKey.set(key, {
        ...mergedEp,
        lockedFields:
          mode === "all"
            ? mergedEp.lockedFields
            : mergeLockLists(
                mergedEp.lockedFields,
                nfoEpisodeLocks(epNfo ?? null),
              ),
      })
    }

    await tx.delete(season).where(eq(season.titleId, row.id))
    const seasons = [
      ...details.seasons.map((s) => {
        const current = kept.seasons.get(s.number)
        const posterId =
          localSources.artwork.seasons.get(s.number) ?? id(s.poster)
        if (mode === "images" && !current) {
          return { ...blankSeason(row.id, s.number), posterId }
        }
        return mergeRow({
          mode,
          fresh: {
            ...blankSeason(row.id, s.number),
            overview: s.overview,
            rating: s.rating,
            posterId,
          },
          current,
          columns: SEASON_LOCK_COLUMNS,
          fields: SEASON_LOCKABLE_FIELDS,
          images: SEASON_IMAGE_COLUMNS,
          uploads,
        })
      }),
      ...extraSeasons,
    ]
    for (let i = 0; i < seasons.length; i += BATCH_SIZE) {
      await tx
        .insert(season)
        .values(seasons.slice(i, i + BATCH_SIZE))
        .onConflictDoNothing()
    }

    await tx.delete(episode).where(eq(episode.titleId, row.id))
    const episodes = [
      ...details.episodes.map((e) => {
        const key = episodeKey(e.season, e.episode)
        const current = kept.episodes.get(key)
        const epNfo = localSources.episodeNfos.get(key)
        const stillId =
          localSources.artwork.episodes.get(key) ??
          id(e.still) ??
          fallbackEpisodeStills.get(key) ??
          null
        if (mode === "images" && !current) {
          return {
            ...blankEpisode(row.id, e.season, e.episode),
            stillId,
          }
        }
        const freshEp = applyNfoToFreshEpisode(
          {
            ...blankEpisode(row.id, e.season, e.episode),
            name: e.name,
            overview: e.overview,
            airDate: e.airDate,
            runtimeMinutes: e.runtimeMinutes,
            rating: e.rating,
            stillId,
          },
          epNfo,
        )
        const mergedEp = mergeRow({
          mode,
          fresh: freshEp,
          current,
          columns: EPISODE_LOCK_COLUMNS,
          fields: EPISODE_LOCKABLE_FIELDS,
          images: EPISODE_IMAGE_COLUMNS,
          uploads,
        })
        return {
          ...mergedEp,
          lockedFields:
            mode === "all"
              ? mergedEp.lockedFields
              : mergeLockLists(
                  mergedEp.lockedFields,
                  nfoEpisodeLocks(epNfo ?? null),
                ),
        }
      }),
      ...extraEpByKey.values(),
    ]
    for (let i = 0; i < episodes.length; i += BATCH_SIZE) {
      await tx
        .insert(episode)
        .values(episodes.slice(i, i + BATCH_SIZE))
        // Providers occasionally list an episode twice.
        .onConflictDoNothing()
    }

    let existingCredits = 0
    if (mode === "missing") {
      const [rowCount] = await tx
        .select({ n: count() })
        .from(credit)
        .where(eq(credit.titleId, row.id))
      existingCredits = rowCount?.n ?? 0
    }
    const photos = shouldReplaceCredits(
      mode,
      values.lockedFields,
      existingCredits,
    )
      ? await saveCredits(tx, row.id, provider, details.credits, id)
      : []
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

/** Refresh only one season and its episodes without rewriting the rest of the show. */
async function saveScopedSeason(
  row: TitleRow,
  details: TitleDetails,
  targetSeason: number,
  mode: RefreshMode,
  existingLocal?: { files: TitleFile[]; titleNfo: NfoTitle | null },
): Promise<boolean> {
  const localSources = await loadLocalSources(row, existingLocal)
  const providerSeason = details.seasons.find((s) => s.number === targetSeason)
  const providerEpisodes = details.episodes.filter(
    (e) => e.season === targetSeason,
  )
  const epFiles = episodeFilesMap(localSources.files)
  const fallbackEpisodeStills = new Map<string, string>()
  for (const e of providerEpisodes) {
    const key = episodeKey(e.season, e.episode)
    if (localSources.artwork.episodes.has(key) || e.still) continue
    const file = epFiles.get(key)
    if (!file) continue
    const captured = await captureFallbackArtwork(file)
    if (captured) fallbackEpisodeStills.set(key, captured)
  }
  const allRows = mode === "missing" || mode === "images"
  const imagesToQueue = await db.transaction(async (tx) => {
    // ACCESS: Metadata refreshes read the title they were queued for.
    const [locked] = await tx
      .select({ id: title.id })
      .from(title)
      .where(eq(title.id, row.id))
      .for("update")
    if (!locked) return null

    const [[existingSeason], existingEpisodes] = await Promise.all([
      tx
        .select()
        .from(season)
        .where(
          and(eq(season.titleId, row.id), eq(season.number, targetSeason)),
        ),
      tx
        .select()
        .from(episode)
        .where(
          and(
            eq(episode.titleId, row.id),
            eq(episode.seasonNumber, targetSeason),
          ),
        ),
    ])

    const uploads =
      mode === "all"
        ? await uploadedArtwork([
            existingSeason?.posterId ?? null,
            ...existingEpisodes.map((e) => e.stillId),
          ])
        : undefined
    const art = await saveArtwork(
      [providerSeason?.poster ?? null, ...providerEpisodes.map((e) => e.still)],
      tx,
    )
    const id = (url: string | null) => (url ? (art.get(url) ?? null) : null)

    const queued: (string | null)[] = []
    const localSeasonPoster =
      localSources.artwork.seasons.get(targetSeason) ?? null
    if (providerSeason || localSeasonPoster) {
      const posterId = localSeasonPoster ?? id(providerSeason?.poster ?? null)
      const mergedSeason =
        mode === "images" && !existingSeason
          ? {
              ...blankSeason(row.id, targetSeason),
              posterId,
            }
          : mergeRow({
              mode,
              fresh: {
                ...blankSeason(row.id, targetSeason),
                overview: providerSeason?.overview ?? null,
                rating: providerSeason?.rating ?? null,
                posterId,
              },
              current: existingSeason,
              columns: SEASON_LOCK_COLUMNS,
              fields: SEASON_LOCKABLE_FIELDS,
              images: SEASON_IMAGE_COLUMNS,
              uploads,
            })
      await tx
        .insert(season)
        .values(mergedSeason)
        .onConflictDoUpdate({
          target: [season.titleId, season.number],
          set: {
            overview: mergedSeason.overview,
            rating: mergedSeason.rating,
            posterId: mergedSeason.posterId,
            lockedFields: mergedSeason.lockedFields,
          },
        })
      queued.push(mergedSeason.posterId)
    }

    const existingByNumber = new Map(
      existingEpisodes.map((e) => [e.episodeNumber, e]),
    )
    const listedNumbers = new Set(providerEpisodes.map((e) => e.episode))
    const mergedEpisodes = providerEpisodes.map((e) => {
      const key = episodeKey(e.season, e.episode)
      const current = existingByNumber.get(e.episode)
      const epNfo = localSources.episodeNfos.get(key)
      const stillId =
        localSources.artwork.episodes.get(key) ??
        id(e.still) ??
        fallbackEpisodeStills.get(key) ??
        null
      if (mode === "images" && !current) {
        return {
          ...blankEpisode(row.id, e.season, e.episode),
          stillId,
        }
      }
      const merged = mergeRow({
        mode,
        fresh: applyNfoToFreshEpisode(
          {
            ...blankEpisode(row.id, e.season, e.episode),
            name: e.name,
            overview: e.overview,
            airDate: e.airDate,
            runtimeMinutes: e.runtimeMinutes,
            rating: e.rating,
            stillId,
          },
          epNfo,
        ),
        current,
        columns: EPISODE_LOCK_COLUMNS,
        fields: EPISODE_LOCKABLE_FIELDS,
        images: EPISODE_IMAGE_COLUMNS,
        uploads,
      })
      return {
        ...merged,
        lockedFields:
          mode === "all"
            ? merged.lockedFields
            : mergeLockLists(
                merged.lockedFields,
                nfoEpisodeLocks(epNfo ?? null),
              ),
      }
    })
    const extraEpisodes: EpisodeRow[] = existingEpisodes
      .filter((e) => !listedNumbers.has(e.episodeNumber))
      .flatMap((current) => {
        if (allRows) return [current]
        if (mode === "all") {
          const kept = mergeRow({
            mode: "all",
            fresh: blankEpisode(
              row.id,
              current.seasonNumber,
              current.episodeNumber,
            ),
            current,
            columns: EPISODE_LOCK_COLUMNS,
            fields: EPISODE_LOCKABLE_FIELDS,
            images: EPISODE_IMAGE_COLUMNS,
            uploads,
          })
          return kept.lockedFields.length > 0 ? [kept] : []
        }
        return current.lockedFields.length > 0
          ? [
              keepLocked(
                blankEpisode(
                  row.id,
                  current.seasonNumber,
                  current.episodeNumber,
                ),
                current,
                EPISODE_LOCK_COLUMNS,
              ),
            ]
          : []
      })

    const nextEpisodes = [...mergedEpisodes, ...extraEpisodes]
    await tx
      .delete(episode)
      .where(
        and(
          eq(episode.titleId, row.id),
          eq(episode.seasonNumber, targetSeason),
        ),
      )
    for (let i = 0; i < nextEpisodes.length; i += BATCH_SIZE) {
      await tx
        .insert(episode)
        .values(nextEpisodes.slice(i, i + BATCH_SIZE))
        .onConflictDoNothing()
    }
    queued.push(...nextEpisodes.map((e) => e.stillId))
    return queued
  })
  if (!imagesToQueue) return false
  queueArtwork(imagesToQueue, "low")
  return true
}

/** Refresh only one episode without rewriting the rest of the show. */
async function saveScopedEpisode(
  row: TitleRow,
  details: TitleDetails,
  targetSeason: number,
  targetEpisode: number,
  mode: RefreshMode,
  existingLocal?: { files: TitleFile[]; titleNfo: NfoTitle | null },
): Promise<boolean> {
  const localSources = await loadLocalSources(row, existingLocal)
  const providerEpisode = details.episodes.find(
    (e) => e.season === targetSeason && e.episode === targetEpisode,
  )
  const key = episodeKey(targetSeason, targetEpisode)
  const epNfo = localSources.episodeNfos.get(key)
  const localStill = localSources.artwork.episodes.get(key) ?? null
  let fallbackStill: string | null = null
  if (!localStill && !providerEpisode?.still) {
    const file = episodeFilesMap(localSources.files).get(key)
    if (file) fallbackStill = await captureFallbackArtwork(file)
  }
  const stillId = await db.transaction(async (tx) => {
    // ACCESS: Metadata refreshes read the title they were queued for.
    const [locked] = await tx
      .select({ id: title.id })
      .from(title)
      .where(eq(title.id, row.id))
      .for("update")
    if (!locked) return null
    if (!providerEpisode && !epNfo && !localStill && !fallbackStill) {
      return undefined
    }

    const [existing] = await tx
      .select()
      .from(episode)
      .where(
        and(
          eq(episode.titleId, row.id),
          eq(episode.seasonNumber, targetSeason),
          eq(episode.episodeNumber, targetEpisode),
        ),
      )
    const uploads =
      mode === "all"
        ? await uploadedArtwork([existing?.stillId ?? null])
        : undefined
    const art = await saveArtwork([providerEpisode?.still ?? null], tx)
    const providerStill = providerEpisode?.still
      ? (art.get(providerEpisode.still) ?? null)
      : null
    const still = localStill ?? providerStill ?? fallbackStill
    const merged =
      mode === "images" && !existing
        ? {
            ...blankEpisode(row.id, targetSeason, targetEpisode),
            stillId: still,
          }
        : mergeRow({
            mode,
            fresh: applyNfoToFreshEpisode(
              {
                ...blankEpisode(row.id, targetSeason, targetEpisode),
                name: providerEpisode?.name ?? null,
                overview: providerEpisode?.overview ?? null,
                airDate: providerEpisode?.airDate ?? null,
                runtimeMinutes: providerEpisode?.runtimeMinutes ?? null,
                rating: providerEpisode?.rating ?? null,
                stillId: still,
              },
              epNfo,
            ),
            current: existing,
            columns: EPISODE_LOCK_COLUMNS,
            fields: EPISODE_LOCKABLE_FIELDS,
            images: EPISODE_IMAGE_COLUMNS,
            uploads,
          })
    const finalEp: EpisodeRow = {
      ...merged,
      lockedFields:
        mode === "all"
          ? merged.lockedFields
          : mergeLockLists(merged.lockedFields, nfoEpisodeLocks(epNfo ?? null)),
    }
    await tx
      .insert(episode)
      .values(finalEp)
      .onConflictDoUpdate({
        target: [episode.titleId, episode.seasonNumber, episode.episodeNumber],
        set: {
          name: finalEp.name,
          overview: finalEp.overview,
          airDate: finalEp.airDate,
          runtimeMinutes: finalEp.runtimeMinutes,
          rating: finalEp.rating,
          stillId: finalEp.stillId,
          lockedFields: finalEp.lockedFields,
        },
      })
    return finalEp.stillId
  })
  if (stillId === null) return false
  if (stillId) queueArtwork([stillId], "low")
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
      await reset(row, null, mode, preloaded)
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
      await reset(row, null, mode, preloaded)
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
      await reset(row, source.id, mode, preloaded)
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
    !(await save(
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
