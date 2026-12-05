import type {
  EpisodeLockableField,
  RefreshMode,
  TitleLockableField,
} from "@matinee/contracts"
import {
  episode,
  type EpisodeRow,
  libraryFolder,
  mediaItem,
  type MediaItemRow,
  type TitleRow,
} from "@matinee/db"
import { and, asc, eq } from "drizzle-orm"

import { db } from "../db"
import {
  discoverLocalArtwork,
  type ImportedLocalArtwork,
  importLocalArtwork,
  type LocalMediaFile,
} from "../library/local-artwork"
import { localArtworkSources, saveLocalArtwork } from "../media/artwork"
import { captureVideoFrame, extractAttachedPic } from "../media/frame-capture"
import { probeItem } from "../media/probe"
import { sortName } from "../media/title"
import { episodeKey, type TitleValues } from "./choices"
import {
  discoverEpisodeNfos,
  discoverTitleNfo,
  type NfoEpisode,
  type NfoTitle,
} from "./nfo"

export type TitleFile = { item: MediaItemRow; rootPath: string }

export type PreloadedLocal = { files: TitleFile[]; titleNfo: NfoTitle | null }

export type LocalSources = {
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
  "tags",
  "externalIds",
]

const EPISODE_NFO_LOCKDATA_FIELDS: readonly EpisodeLockableField[] = [
  "name",
  "overview",
  "airDate",
  "runtimeMinutes",
  "rating",
]

export function nfoTitleLocks(nfo: NfoTitle | null): TitleLockableField[] {
  if (!nfo) return []
  const set = new Set<TitleLockableField>(nfo.lockedFields)
  if (nfo.lockData) {
    for (const field of TITLE_NFO_LOCKDATA_FIELDS) set.add(field)
  }
  return [...set]
}

export function nfoEpisodeLocks(
  nfo: NfoEpisode | null,
): EpisodeLockableField[] {
  if (!nfo) return []
  const set = new Set<EpisodeLockableField>(nfo.lockedFields)
  if (nfo.lockData) {
    for (const field of EPISODE_NFO_LOCKDATA_FIELDS) set.add(field)
  }
  return [...set]
}

export function mergeLockLists<Field extends string>(
  base: readonly Field[],
  extra: readonly Field[],
): Field[] {
  if (extra.length === 0) return [...base]
  return [...new Set([...base, ...extra])]
}

export async function loadTitleFiles(titleId: string): Promise<TitleFile[]> {
  // ACCESS: Metadata refreshes read files of the title they were queued for.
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

export function toLocalFiles(files: readonly TitleFile[]): LocalMediaFile[] {
  return files.map(({ item, rootPath }) => ({
    rootPath,
    filePath: item.path,
    role: item.role,
    seasonNumber: item.seasonNumber,
    episodeNumber: item.episodeNumber,
  }))
}

export async function loadLocalSources(
  row: TitleRow,
  existing?: PreloadedLocal,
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

export function primaryMainFile(
  files: readonly TitleFile[],
): MediaItemRow | null {
  return (
    files.find((f) => f.item.role === "main")?.item ?? files[0]?.item ?? null
  )
}

export function episodeFilesMap(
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

export async function ensureProbe(item: MediaItemRow): Promise<MediaItemRow> {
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
export async function captureFallbackArtwork(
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
 * Resolve fallback episode stills for a full show, a single season, or a single
 * episode while honoring locked stills and reusing existing frame/embedded art
 * in `missing` and `unlocked` modes.
 */
export async function resolveFallbackEpisodeStills(options: {
  titleId: string
  mode: RefreshMode
  files: ReadonlyMap<string, MediaItemRow>
  sidecarStills: ReadonlyMap<string, string>
  providerStills?: ReadonlyMap<string, string | null>
  scope?: { season: number; episode?: number }
  probeAll?: boolean
}): Promise<{
  stills: Map<string, string>
  probed: Map<string, MediaItemRow>
}> {
  const stills = new Map<string, string>()
  const probed = new Map<string, MediaItemRow>()
  if (options.files.size === 0) return { stills, probed }

  const existingEps = await db
    .select({
      seasonNumber: episode.seasonNumber,
      episodeNumber: episode.episodeNumber,
      stillId: episode.stillId,
      lockedFields: episode.lockedFields,
    })
    .from(episode)
    .where(
      and(
        eq(episode.titleId, options.titleId),
        options.scope
          ? eq(episode.seasonNumber, options.scope.season)
          : undefined,
        options.scope?.episode !== undefined
          ? eq(episode.episodeNumber, options.scope.episode)
          : undefined,
      ),
    )
  const existingByKey = new Map(
    existingEps.map((e) => [episodeKey(e.seasonNumber, e.episodeNumber), e]),
  )
  const existingKinds = await localArtworkSources(
    existingEps.map((e) => e.stillId),
  )

  for (const [key, file] of options.files) {
    if (
      options.scope &&
      (file.seasonNumber !== options.scope.season ||
        (options.scope.episode !== undefined &&
          file.episodeNumber !== options.scope.episode))
    ) {
      continue
    }
    const current = existingByKey.get(key)
    const item = options.probeAll ? await ensureProbe(file) : file
    if (options.probeAll) probed.set(key, item)
    if (options.sidecarStills.has(key)) continue
    if (options.providerStills?.get(key)) continue
    if (current?.lockedFields.includes("still")) continue
    const existingKind = current?.stillId
      ? existingKinds.get(current.stillId)
      : undefined
    if (
      current?.stillId &&
      (options.mode === "missing" ||
        (options.mode === "unlocked" &&
          (existingKind === "embedded" || existingKind === "frame")))
    ) {
      stills.set(key, current.stillId)
      continue
    }
    const captured = await captureFallbackArtwork(item)
    if (captured) stills.set(key, captured)
  }
  return { stills, probed }
}

/**
 * Overlay `.nfo` values onto provider `fresh` title metadata: fields locked by
 * the NFO (`<lockdata>true</lockdata>` or `<lockedfields>`) override provider
 * values, and non-empty NFO values fill any empty provider fields.
 */
export function applyNfoToFreshTitle(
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
    tags: pickList("tags", nfo.tags, fresh.tags),
    externalIds: locked.has("externalIds")
      ? { ...fresh.externalIds, ...nfo.externalIds }
      : { ...nfo.externalIds, ...fresh.externalIds },
  }
}

/** Overlay episode `.nfo` fields onto provider `fresh` episode metadata. */
export function applyNfoToFreshEpisode(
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
