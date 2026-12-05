import {
  type ImageSlot,
  type ImageTarget,
  type ItemImage,
  type MetadataProviderId,
  type RemoteImage,
  TITLE_IMAGE_SLOTS,
  type TitleImageSlot,
} from "@matinee/contracts"
import {
  artwork,
  episode,
  type ExternalIds,
  type LibraryRow,
  season,
  title,
  type TitleRow,
} from "@matinee/db"
import { and, eq, type SQL, sql } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"

import { db } from "../db"
import { localName } from "../library/titles"
import { log } from "../log"
import {
  artworkId,
  placeholders,
  prepareArtwork,
  saveArtwork,
  saveUpload,
  toArtwork,
  uploadedArtwork,
} from "../media/artwork"
import { dropUnusedUploads } from "../media/artwork-sweep"
import { TITLE_IMAGE_COLUMNS } from "../metadata/choices"
import { refreshTitleNow, sourceFor } from "../metadata/refresh"
import { loadMetadataSettings } from "../metadata/settings"
import { sources } from "../metadata/sources"
import type {
  ImageCandidate,
  ImageScope,
  Lookup,
  MetadataSource,
} from "../metadata/types"
import { authed, badRequest, notFound } from "./base"
import { loadRow, providerFailure, withLibrary } from "./titles"

// Enough to scroll through. Popular titles have hundreds in all languages.
const MAX_REMOTE_IMAGES = 120

/** The slots a title, season, and episode have. */
const SLOTS = {
  title: TITLE_IMAGE_SLOTS,
  season: ["poster"],
  episode: ["still"],
} satisfies Record<ImageScope["kind"], readonly ImageSlot[]>

function scopeOf(row: TitleRow, input: ImageTarget): ImageScope {
  if (input.season === undefined) {
    if (input.episode !== undefined) {
      throw badRequest("Give the episode's season too.")
    }
    return { kind: "title" }
  }
  if (row.kind !== "show") {
    throw badRequest("Only shows have seasons and episodes.")
  }
  return input.episode === undefined
    ? { kind: "season", season: input.season }
    : { kind: "episode", season: input.season, episode: input.episode }
}

/** The scope, once it's sure to have `slot`. */
function slotScope(row: TitleRow, input: ImageTarget & { slot: ImageSlot }) {
  const scope = scopeOf(row, input)
  const slots: readonly ImageSlot[] = SLOTS[scope.kind]
  if (!slots.includes(input.slot)) {
    throw badRequest(
      "Movies and shows take a poster, backdrop, or logo, seasons a poster, and episodes a still.",
    )
  }
  return scope
}

function isTitleSlot(slot: ImageSlot): slot is TitleImageSlot {
  return TITLE_IMAGE_SLOTS.some((s) => s === slot)
}

type Current = { slot: ImageSlot; id: string | null; chosen: boolean }

async function currentImages(
  titleId: string,
  scope: ImageScope,
): Promise<Current[]> {
  if (scope.kind === "title") {
    // ACCESS: The title its procedure loaded for the viewer.
    const [row] = await db.select().from(title).where(eq(title.id, titleId))
    if (!row) throw notFound("This title isn't in any library.")
    return TITLE_IMAGE_SLOTS.map((slot) => ({
      slot,
      id: row[TITLE_IMAGE_COLUMNS[slot]],
      chosen: row.lockedFields.includes(slot),
    }))
  }
  if (scope.kind === "season") {
    const [row] = await db
      .select({ id: season.posterId, locked: season.lockedFields })
      .from(season)
      .where(and(eq(season.titleId, titleId), eq(season.number, scope.season)))
    return [
      {
        slot: "poster",
        id: row?.id ?? null,
        chosen: row?.locked.includes("poster") ?? false,
      },
    ]
  }
  const [row] = await db
    .select({ id: episode.stillId, locked: episode.lockedFields })
    .from(episode)
    .where(
      and(
        eq(episode.titleId, titleId),
        eq(episode.seasonNumber, scope.season),
        eq(episode.episodeNumber, scope.episode),
      ),
    )
  return [
    {
      slot: "still",
      id: row?.id ?? null,
      chosen: row?.locked.includes("still") ?? false,
    },
  ]
}

async function itemImages(
  titleId: string,
  scope: ImageScope,
): Promise<ItemImage[]> {
  const current = await currentImages(titleId, scope)
  const ids = current.map((c) => c.id)
  const [art, uploads] = await Promise.all([
    placeholders(ids),
    uploadedArtwork(ids),
  ])
  return current.map((c) => ({
    slot: c.slot,
    image: toArtwork(c.id, art),
    chosen: c.chosen,
    uploaded: c.id !== null && uploads.has(c.id),
  }))
}

/** `column`'s locks with `field` added, or taken out, and the others kept. */
function setLock<Field extends string>(
  column: AnyPgColumn,
  field: Field,
  locked: boolean,
): SQL<Field[]> {
  const without = sql<Field[]>`array_remove(${column}, ${field}::text)`
  return locked
    ? sql<Field[]>`array_append(${without}, ${field}::text)`
    : without
}

/**
 * Put an image in a slot and mark whether someone chose it. Without `id`
 * the image stays as it is. A season or episode the provider doesn't list
 * gets a row for it. Returns the image the slot had.
 */
async function setSlot(
  titleId: string,
  scope: ImageScope,
  slot: ImageSlot,
  change: { id?: string | null; chosen: boolean },
): Promise<string | null> {
  return db.transaction(async (tx) => {
    // A refresh locks the row too, so the two don't overwrite each other.
    // ACCESS: Only image procedures call setSlot, with the title they loaded for the viewer.
    const [row] = await tx
      .select()
      .from(title)
      .where(eq(title.id, titleId))
      .for("update")
    if (!row) throw notFound("This title isn't in any library.")
    if (scope.kind === "title") {
      if (!isTitleSlot(slot)) return null
      const column = TITLE_IMAGE_COLUMNS[slot]
      const others = row.lockedFields.filter((field) => field !== slot)
      const set: Partial<Pick<TitleRow, typeof column>> &
        Pick<TitleRow, "lockedFields"> = {
        lockedFields: change.chosen ? [...others, slot] : others,
      }
      if (change.id !== undefined) set[column] = change.id
      await tx.update(title).set(set).where(eq(title.id, titleId))
      return row[column]
    }
    if (scope.kind === "season") {
      const where = and(
        eq(season.titleId, titleId),
        eq(season.number, scope.season),
      )
      const [before] = await tx
        .select({ id: season.posterId })
        .from(season)
        .where(where)
      const poster = change.id === undefined ? {} : { posterId: change.id }
      await tx
        .insert(season)
        .values({
          titleId,
          number: scope.season,
          ...poster,
          lockedFields: change.chosen ? ["poster"] : [],
        })
        .onConflictDoUpdate({
          target: [season.titleId, season.number],
          set: {
            ...poster,
            lockedFields: setLock(season.lockedFields, "poster", change.chosen),
          },
        })
      return before?.id ?? null
    }
    const where = and(
      eq(episode.titleId, titleId),
      eq(episode.seasonNumber, scope.season),
      eq(episode.episodeNumber, scope.episode),
    )
    const [before] = await tx
      .select({ id: episode.stillId })
      .from(episode)
      .where(where)
    const still = change.id === undefined ? {} : { stillId: change.id }
    await tx
      .insert(episode)
      .values({
        titleId,
        seasonNumber: scope.season,
        episodeNumber: scope.episode,
        ...still,
        lockedFields: change.chosen ? ["still"] : [],
      })
      .onConflictDoUpdate({
        target: [episode.titleId, episode.seasonNumber, episode.episodeNumber],
        set: {
          ...still,
          lockedFields: setLock(episode.lockedFields, "still", change.chosen),
        },
      })
    return before?.id ?? null
  })
}

function baseLanguage(tag: string): string {
  try {
    return new Intl.Locale(tag).language
  } catch {
    return tag.toLowerCase()
  }
}

/** A remote candidate annotated with its provider and whether it came from the parent series. */
export type TaggedImageCandidate = ImageCandidate & {
  provider: MetadataProviderId
  fromParent?: boolean
}

export type RemoteImageFilterOptions = {
  slot: ImageSlot
  libraryLanguage: string
  allLanguages: boolean
  primaryProvider: MetadataProviderId | null
  provider?: MetadataProviderId
  language?: string
  minWidth?: number
  limit?: number
}

/**
 * Deduplicate, filter, and rank remote image candidates across one or more
 * providers. Season-specific images come before parent-series posters, then
 * language preference (library language, English, textless; backdrops prefer
 * textless first), then each provider's own top-ranked choices interleaved so
 * providers with different score scales (e.g. TVDB's 100k vs TMDB's 0-10)
 * stay balanced.
 */
export function filterAndRankRemoteImages(
  images: readonly TaggedImageCandidate[],
  options: RemoteImageFilterOptions,
): TaggedImageCandidate[] {
  const {
    slot,
    libraryLanguage,
    allLanguages,
    primaryProvider,
    provider,
    language,
    minWidth,
    limit = MAX_REMOTE_IMAGES,
  } = options

  const wanted = baseLanguage(libraryLanguage)
  const languageFilter = language?.trim()
  const filterTextless = languageFilter?.toLowerCase() === "null"
  const filterBaseLang =
    languageFilter && !filterTextless ? baseLanguage(languageFilter) : null

  const languageGroup = (image: TaggedImageCandidate) => {
    const lang = image.language === null ? null : baseLanguage(image.language)
    const groups =
      image.slot === "backdrop" ? [null, wanted, "en"] : [wanted, "en", null]
    const group = groups.indexOf(lang)
    return group === -1 ? groups.length : group
  }

  // Deduplicate by URL, keeping the first occurrence (primary provider / season-own first).
  const byUrl = new Map<string, TaggedImageCandidate>()
  for (const image of images) {
    if (image.slot !== slot) continue
    if (provider && image.provider !== provider) continue
    if (
      minWidth !== undefined &&
      (image.width === null || image.width < minWidth)
    ) {
      continue
    }
    if (filterTextless) {
      if (image.language !== null) continue
    } else if (filterBaseLang !== null) {
      if (
        image.language === null ||
        baseLanguage(image.language) !== filterBaseLang
      ) {
        continue
      }
    } else if (!allLanguages && languageGroup(image) >= 3) {
      continue
    }
    if (!byUrl.has(image.url)) byUrl.set(image.url, image)
  }

  const uniqueList = [...byUrl.values()]
  // Rank within each (fromParent, languageGroup, provider) bucket by the provider's own score/votes.
  const buckets = new Map<string, TaggedImageCandidate[]>()
  for (const image of uniqueList) {
    const key = `${image.fromParent ? 1 : 0}:${languageGroup(image)}:${image.provider}`
    const bucket = buckets.get(key)
    if (bucket) bucket.push(image)
    else buckets.set(key, [image])
  }
  const rankInProvider = new Map<TaggedImageCandidate, number>()
  for (const bucket of buckets.values()) {
    bucket.sort((a, b) => b.score - a.score || b.votes - a.votes)
    bucket.forEach((image, idx) => rankInProvider.set(image, idx))
  }

  const isSecondary = (p: MetadataProviderId) =>
    primaryProvider !== null && p !== primaryProvider ? 1 : 0

  return uniqueList
    .toSorted(
      (a, b) =>
        Number(Boolean(a.fromParent)) - Number(Boolean(b.fromParent)) ||
        languageGroup(a) - languageGroup(b) ||
        (rankInProvider.get(a) ?? 0) - (rankInProvider.get(b) ?? 0) ||
        isSecondary(a.provider) - isSecondary(b.provider) ||
        b.score - a.score ||
        b.votes - a.votes,
    )
    .slice(0, limit)
}

/** The match's provider, if the title has a match it can list images for. */
function matchedSource(row: TitleRow, lib: LibraryRow) {
  const source = sourceFor(lib)
  if (!source?.configured() || row.provider !== source.id) return null
  return row.providerId ? { source, providerId: row.providerId } : null
}

/**
 * Resolve every configured provider (or just `onlyProvider`) that has an id
 * for `row` via `row.providerId`, `row.externalIds`, folder tags, or a
 * cross-provider external-id lookup.
 */
async function resolveImageSources(
  row: TitleRow,
  lib: LibraryRow,
  lookup: Lookup,
  onlyProvider?: MetadataProviderId,
): Promise<{ source: MetadataSource; providerId: string; primary: boolean }[]> {
  const local = localName(row.path, row.kind)
  const allIds: ExternalIds = { ...row.externalIds, ...local.ids }
  if (row.provider && row.providerId) allIds[row.provider] = row.providerId

  const primaryId = lib.metadataProvider
  const ordered: MetadataSource[] = onlyProvider
    ? [sources[onlyProvider]]
    : [
        ...(primaryId ? [sources[primaryId]] : []),
        ...Object.values(sources).filter((s) => s.id !== primaryId),
      ]
  const configured = ordered.filter((source) => source.configured())
  const hasKnownIds = Object.keys(allIds).length > 0

  const resolved = await Promise.all(
    configured.map(async (source) => {
      const primary = source.id === primaryId
      const direct =
        (row.provider === source.id ? row.providerId : null) ??
        allIds[source.id] ??
        null
      if (direct) return { source, providerId: direct, primary }
      if (!hasKnownIds) return null
      const lookedUp = await source
        .lookup(allIds, lookup)
        .catch((cause: unknown) => {
          log.debug(`Couldn't look up ${source.name} id for ${row.path}`, cause)
          return null
        })
      return lookedUp ? { source, providerId: lookedUp, primary } : null
    }),
  )
  return resolved.filter(
    (
      entry,
    ): entry is {
      source: MetadataSource
      providerId: string
      primary: boolean
    } => entry !== null,
  )
}

export const titleImages = {
  images: authed.titles.images.handler(async ({ context, input }) => {
    const row = await loadRow(context.user, input.id)
    return itemImages(row.id, scopeOf(row, input))
  }),

  remoteImages: authed.titles.remoteImages.handler(
    async ({ context, input }) => {
      await loadMetadataSettings()
      const { row, lib } = await withLibrary(context.user, input.id)
      const scope = slotScope(row, input)
      const lookup: Lookup = { kind: row.kind, language: lib.metadataLanguage }
      const targets = await resolveImageSources(
        row,
        lib,
        lookup,
        input.provider,
      )
      if (targets.length === 0) return []

      const wantsParent =
        scope.kind === "season" &&
        input.slot === "poster" &&
        input.includeParent

      const failures: { name: string; cause: unknown }[] = []
      const fetched = await Promise.all(
        targets.map(
          async ({ source, providerId }): Promise<TaggedImageCandidate[]> => {
            try {
              const own = await source.images(providerId, lookup, scope)
              const tagged: TaggedImageCandidate[] = own.map((candidate) => ({
                ...candidate,
                provider: source.id,
                fromParent: false,
              }))
              if (wantsParent) {
                const parent = await source
                  .images(providerId, lookup, { kind: "title" })
                  .catch((cause: unknown) => {
                    log.debug(
                      `Couldn't fetch parent series images from ${source.name}`,
                      cause,
                    )
                    return []
                  })
                for (const candidate of parent) {
                  if (candidate.slot !== "poster") continue
                  tagged.push({
                    ...candidate,
                    provider: source.id,
                    fromParent: true,
                  })
                }
              }
              return tagged
            } catch (cause) {
              failures.push({ name: source.name, cause })
              log.warn(
                `Couldn't fetch remote images from ${source.name} for ${row.path}`,
                cause,
              )
              return []
            }
          },
        ),
      )

      const combined = fetched.flat()
      if (
        combined.length === 0 &&
        failures.length === targets.length &&
        failures[0]
      ) {
        providerFailure(failures[0].name, failures[0].cause)
      }

      const shown = filterAndRankRemoteImages(combined, {
        slot: input.slot,
        libraryLanguage: lib.metadataLanguage,
        allLanguages: input.allLanguages,
        primaryProvider: lib.metadataProvider,
        provider: input.provider,
        language: input.language,
        minWidth: input.minWidth,
        limit: MAX_REMOTE_IMAGES,
      })

      await saveArtwork(shown.flatMap((image) => [image.url, image.preview]))
      const previews = shown.map((image) =>
        artworkId(image.preview ?? image.url),
      )
      // Choices seen before have a placeholder.
      const art = await placeholders(previews)
      return shown.map((image, i): RemoteImage => {
        const preview = previews[i] ?? artworkId(image.url)
        return {
          id: artworkId(image.url),
          preview: { id: preview, placeholder: art.get(preview) ?? null },
          width: image.width,
          height: image.height,
          language: image.language,
          provider: image.provider,
          voteAverage:
            image.voteAverage !== undefined
              ? image.voteAverage
              : image.score > 0
                ? image.score
                : null,
          voteCount:
            image.voteCount !== undefined
              ? image.voteCount
              : image.votes > 0
                ? image.votes
                : null,
        }
      })
    },
  ),

  setImage: authed.titles.setImage.handler(async ({ context, input }) => {
    const row = await loadRow(context.user, input.id)
    const scope = slotScope(row, input)
    if (input.imageId !== null) {
      const [known] = await db
        .select({ id: artwork.id })
        .from(artwork)
        .where(eq(artwork.id, input.imageId))
      if (!known) {
        throw notFound("That image isn't available any more. Search again.")
      }
      // Ready, with its placeholder, before the page shows it.
      await prepareArtwork(known.id)
    }
    const before = await setSlot(row.id, scope, input.slot, {
      id: input.imageId,
      chosen: true,
    })
    await dropUnusedUploads([before])
    return itemImages(row.id, scope)
  }),

  uploadImage: authed.titles.uploadImage.handler(async ({ context, input }) => {
    const row = await loadRow(context.user, input.id)
    const scope = slotScope(row, input)
    const id = await saveUpload(new Uint8Array(await input.file.arrayBuffer()))
    if (!id) throw badRequest("Pick a JPEG, PNG, or WebP image.")
    const before = await setSlot(row.id, scope, input.slot, {
      id,
      chosen: true,
    })
    await dropUnusedUploads([before])
    return itemImages(row.id, scope)
  }),

  resetImage: authed.titles.resetImage.handler(async ({ context, input }) => {
    await loadMetadataSettings()
    const { row, lib } = await withLibrary(context.user, input.id)
    const scope = slotScope(row, input)
    const match = matchedSource(row, lib)
    // Without a match there is no provider image to go back to. With one,
    // the image stays until the refresh puts the provider's in.
    const before = await setSlot(row.id, scope, input.slot, {
      id: match ? undefined : null,
      chosen: false,
    })
    if (match) {
      const refreshScope: Parameters<typeof refreshTitleNow>[2] =
        scope.kind === "season"
          ? { mode: "images", season: scope.season }
          : scope.kind === "episode"
            ? { mode: "images", season: scope.season, episode: scope.episode }
            : { mode: "images" }
      await refreshTitleNow(row, lib, refreshScope).catch((cause: unknown) =>
        providerFailure(match.source.name, cause),
      )
    }
    await dropUnusedUploads([before])
    return itemImages(row.id, scope)
  }),
}
