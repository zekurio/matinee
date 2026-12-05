import {
  EPISODE_LOCKABLE_FIELDS,
  type MetadataProviderId,
  type RefreshMode,
  SEASON_LOCKABLE_FIELDS,
} from "@matinee/contracts"
import {
  artwork,
  collection,
  collectionItem,
  credit,
  episode,
  type EpisodeRow,
  type ExternalIds,
  type MediaItemRow,
  person,
  season,
  type SeasonRow,
  title,
  type TitleRow,
} from "@matinee/db"
import { and, count, eq, isNotNull, isNull, sql } from "drizzle-orm"

import { db, type Tx } from "../db"
import { localName } from "../library/titles"
import {
  localArtworkSources,
  queueArtwork,
  saveArtwork,
  uploadedArtwork,
} from "../media/artwork"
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
import type { NfoEpisode } from "./nfo"
import { pickContentRating } from "./ratings"
import {
  applyNfoToFreshEpisode,
  applyNfoToFreshTitle,
  captureFallbackArtwork,
  ensureProbe,
  episodeFilesMap,
  loadLocalSources,
  mergeLockLists,
  nfoEpisodeLocks,
  nfoTitleLocks,
  type PreloadedLocal,
  primaryMainFile,
  resolveFallbackEpisodeStills,
} from "./refresh-local"
import type { CreditDetails, TitleDetails } from "./types"

const BATCH_SIZE = 500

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

function mergeSeasonRow(options: {
  titleId: string
  number: number
  overview: string | null
  rating: number | null
  posterId: string | null
  current: SeasonRow | undefined
  mode: RefreshMode
  uploads: Set<string> | undefined
}): SeasonRow {
  if (options.mode === "images" && !options.current) {
    return {
      ...blankSeason(options.titleId, options.number),
      posterId: options.posterId,
    }
  }
  return mergeRow({
    mode: options.mode,
    fresh: {
      ...blankSeason(options.titleId, options.number),
      overview: options.overview,
      rating: options.rating,
      posterId: options.posterId,
    },
    current: options.current,
    columns: SEASON_LOCK_COLUMNS,
    fields: SEASON_LOCKABLE_FIELDS,
    images: SEASON_IMAGE_COLUMNS,
    uploads: options.uploads,
  })
}

function mergeEpisodeRow(options: {
  titleId: string
  seasonNumber: number
  episodeNumber: number
  name: string | null
  overview: string | null
  airDate: string | null
  runtimeMinutes: number | null
  rating: number | null
  stillId: string | null
  current: EpisodeRow | undefined
  nfo: NfoEpisode | undefined
  mode: RefreshMode
  uploads: Set<string> | undefined
}): EpisodeRow {
  if (options.mode === "images" && !options.current) {
    return {
      ...blankEpisode(
        options.titleId,
        options.seasonNumber,
        options.episodeNumber,
      ),
      stillId: options.stillId,
    }
  }
  const merged = mergeRow({
    mode: options.mode,
    fresh: applyNfoToFreshEpisode(
      {
        ...blankEpisode(
          options.titleId,
          options.seasonNumber,
          options.episodeNumber,
        ),
        name: options.name,
        overview: options.overview,
        airDate: options.airDate,
        runtimeMinutes: options.runtimeMinutes,
        rating: options.rating,
        stillId: options.stillId,
      },
      options.nfo,
    ),
    current: options.current,
    columns: EPISODE_LOCK_COLUMNS,
    fields: EPISODE_LOCKABLE_FIELDS,
    images: EPISODE_IMAGE_COLUMNS,
    uploads: options.uploads,
  })
  return {
    ...merged,
    lockedFields:
      options.mode === "all"
        ? merged.lockedFields
        : mergeLockLists(
            merged.lockedFields,
            nfoEpisodeLocks(options.nfo ?? null),
          ),
  }
}

function keepUnlistedEpisode(
  titleId: string,
  current: EpisodeRow,
  mode: RefreshMode,
  uploads: Set<string> | undefined,
): EpisodeRow | null {
  if (mode === "missing" || mode === "images") return current
  if (mode === "all") {
    const kept = mergeRow({
      mode: "all",
      fresh: blankEpisode(titleId, current.seasonNumber, current.episodeNumber),
      current,
      columns: EPISODE_LOCK_COLUMNS,
      fields: EPISODE_LOCKABLE_FIELDS,
      images: EPISODE_IMAGE_COLUMNS,
      uploads,
    })
    return kept.lockedFields.length > 0 ? kept : null
  }
  return current.lockedFields.length > 0
    ? keepLocked(
        blankEpisode(titleId, current.seasonNumber, current.episodeNumber),
        current,
        EPISODE_LOCK_COLUMNS,
      )
    : null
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

async function syncTmdbCollection(
  tx: Tx,
  titleId: string,
  tmdbCol: NonNullable<TitleDetails["tmdbCollection"]>,
  id: (url: string | null) => string | null,
): Promise<void> {
  const [colRow] = await tx
    .insert(collection)
    .values({
      name: tmdbCol.name,
      sortName: sortName(tmdbCol.name),
      posterId: id(tmdbCol.poster),
      backdropId: id(tmdbCol.backdrop),
      provider: "tmdb",
      providerId: String(tmdbCol.id),
    })
    .onConflictDoUpdate({
      target: [collection.provider, collection.providerId],
      targetWhere: isNotNull(collection.provider),
      set: {
        posterId: sql`coalesce(${collection.posterId}, excluded.poster_id)`,
        backdropId: sql`coalesce(${collection.backdropId}, excluded.backdrop_id)`,
      },
    })
    .returning({ id: collection.id })
  if (!colRow) return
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
      titleId,
      position: (posRow?.maxPos ?? -1) + 1,
    })
    .onConflictDoNothing()
}

/**
 * Back to local metadata (`.nfo`, embedded container tags, folder names) and
 * local artwork (sidecars, embedded cover art, 10% frame capture), with no
 * provider data. Uploaded images and locked admin fields stay.
 */
export async function resetTitleToLocal(
  row: TitleRow,
  provider: MetadataProviderId | null,
  mode: RefreshMode = "unlocked",
  existing?: PreloadedLocal,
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

  const epFiles =
    row.kind === "show"
      ? episodeFilesMap(sources.files)
      : new Map<string, MediaItemRow>()
  const { stills: fallbackEpisodeStills, probed: probedEpFiles } =
    await resolveFallbackEpisodeStills({
      titleId: row.id,
      mode,
      files: epFiles,
      sidecarStills: sources.artwork.episodes,
      probeAll: true,
    })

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
    tags: nfo?.tags.length ? nfo.tags : mode === "all" ? [] : row.tags,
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

/** Whether the title was still there to save to. */
export async function saveTitleDetails(
  row: TitleRow,
  provider: MetadataProviderId,
  details: TitleDetails,
  folderIds: ExternalIds,
  ratingCountry: string,
  mode: RefreshMode = "unlocked",
  existingLocal?: PreloadedLocal,
): Promise<boolean> {
  const local = localName(row.path, row.kind)
  const localSources = await loadLocalSources(row, existingLocal)
  const name = details.name.trim() || local.name
  // Images picked from the provider show the old match after a new one.
  const rematched = row.provider !== provider || row.providerId !== details.id
  const allRows = mode === "missing" || mode === "images"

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
  const { stills: fallbackEpisodeStills } = await resolveFallbackEpisodeStills({
    titleId: row.id,
    mode,
    files: epFiles,
    sidecarStills: localSources.artwork.episodes,
    providerStills: providerStillByKey,
  })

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
      await syncTmdbCollection(tx, row.id, details.tmdbCollection, id)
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

    const extraEpisodes: EpisodeRow[] = [...kept.episodes]
      .filter(([key]) => !listedEpisodes.has(key))
      .flatMap(([, current]) => {
        const keptEp = keepUnlistedEpisode(row.id, current, mode, uploads)
        return keptEp ? [keptEp] : []
      })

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
      ...details.seasons.map((s) =>
        mergeSeasonRow({
          titleId: row.id,
          number: s.number,
          overview: s.overview,
          rating: s.rating,
          posterId: localSources.artwork.seasons.get(s.number) ?? id(s.poster),
          current: kept.seasons.get(s.number),
          mode,
          uploads,
        }),
      ),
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
        return mergeEpisodeRow({
          titleId: row.id,
          seasonNumber: e.season,
          episodeNumber: e.episode,
          name: e.name,
          overview: e.overview,
          airDate: e.airDate,
          runtimeMinutes: e.runtimeMinutes,
          rating: e.rating,
          stillId:
            localSources.artwork.episodes.get(key) ??
            id(e.still) ??
            fallbackEpisodeStills.get(key) ??
            null,
          current: kept.episodes.get(key),
          nfo: localSources.episodeNfos.get(key),
          mode,
          uploads,
        })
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
  queueArtwork(downloads.covers, "normal")
  queueArtwork(downloads.rest, "low")
  return true
}

/** Refresh only one season and its episodes without rewriting the rest of the show. */
export async function saveScopedSeason(
  row: TitleRow,
  details: TitleDetails,
  targetSeason: number,
  mode: RefreshMode,
  existingLocal?: PreloadedLocal,
): Promise<boolean> {
  const localSources = await loadLocalSources(row, existingLocal)
  const providerSeason = details.seasons.find((s) => s.number === targetSeason)
  const providerEpisodes = details.episodes.filter(
    (e) => e.season === targetSeason,
  )
  const providerStillByKey = new Map(
    providerEpisodes.map((e) => [episodeKey(e.season, e.episode), e.still]),
  )
  const { stills: fallbackEpisodeStills } = await resolveFallbackEpisodeStills({
    titleId: row.id,
    mode,
    files: episodeFilesMap(localSources.files),
    sidecarStills: localSources.artwork.episodes,
    providerStills: providerStillByKey,
    scope: { season: targetSeason },
  })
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
      const mergedSeason = mergeSeasonRow({
        titleId: row.id,
        number: targetSeason,
        overview: providerSeason?.overview ?? null,
        rating: providerSeason?.rating ?? null,
        posterId: localSeasonPoster ?? id(providerSeason?.poster ?? null),
        current: existingSeason,
        mode,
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
      return mergeEpisodeRow({
        titleId: row.id,
        seasonNumber: e.season,
        episodeNumber: e.episode,
        name: e.name,
        overview: e.overview,
        airDate: e.airDate,
        runtimeMinutes: e.runtimeMinutes,
        rating: e.rating,
        stillId:
          localSources.artwork.episodes.get(key) ??
          id(e.still) ??
          fallbackEpisodeStills.get(key) ??
          null,
        current: existingByNumber.get(e.episode),
        nfo: localSources.episodeNfos.get(key),
        mode,
        uploads,
      })
    })
    const extraEpisodes: EpisodeRow[] = existingEpisodes
      .filter((e) => !listedNumbers.has(e.episodeNumber))
      .flatMap((current) => {
        const kept = keepUnlistedEpisode(row.id, current, mode, uploads)
        return kept ? [kept] : []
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
export async function saveScopedEpisode(
  row: TitleRow,
  details: TitleDetails,
  targetSeason: number,
  targetEpisode: number,
  mode: RefreshMode,
  existingLocal?: PreloadedLocal,
): Promise<boolean> {
  const localSources = await loadLocalSources(row, existingLocal)
  const providerEpisode = details.episodes.find(
    (e) => e.season === targetSeason && e.episode === targetEpisode,
  )
  const key = episodeKey(targetSeason, targetEpisode)
  const epNfo = localSources.episodeNfos.get(key)
  const localStill = localSources.artwork.episodes.get(key) ?? null
  const { stills: fallbackStills } = await resolveFallbackEpisodeStills({
    titleId: row.id,
    mode,
    files: episodeFilesMap(localSources.files),
    sidecarStills: localSources.artwork.episodes,
    providerStills: new Map([[key, providerEpisode?.still ?? null]]),
    scope: { season: targetSeason, episode: targetEpisode },
  })
  const fallbackStill = fallbackStills.get(key) ?? null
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
    const finalEp = mergeEpisodeRow({
      titleId: row.id,
      seasonNumber: targetSeason,
      episodeNumber: targetEpisode,
      name: providerEpisode?.name ?? null,
      overview: providerEpisode?.overview ?? null,
      airDate: providerEpisode?.airDate ?? null,
      runtimeMinutes: providerEpisode?.runtimeMinutes ?? null,
      rating: providerEpisode?.rating ?? null,
      stillId: localStill ?? providerStill ?? fallbackStill,
      current: existing,
      nfo: epNfo,
      mode,
      uploads,
    })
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
