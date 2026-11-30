import {
  type Credit,
  EPISODE_LOCKABLE_FIELDS,
  type EpisodeInfo,
  type EpisodeLockableField,
  type MediaItem,
  SEASON_LOCKABLE_FIELDS,
  type Season,
  type SeasonLockableField,
  TITLE_LOCKABLE_FIELDS,
  type Title,
  type TitleLockableField,
} from "@matinee/contracts"
import {
  credit,
  episode,
  favorite,
  favoriteSeason,
  library,
  mediaItem,
  person,
  season,
  title,
  type TitleRow,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, asc, count, eq, inArray, sql } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import {
  libraryFor,
  type Seer,
  titleFor,
  visibleItems,
  visibleTitles,
} from "../access/visible"
import { db } from "../db"
import { localName, remapShowAbsoluteItems } from "../library/titles"
import { log } from "../log"
import { placeholders, saveArtwork, toArtwork } from "../media/artwork"
import {
  fileDisplayOrder,
  inSeason,
  isExtraFile,
  isMainFile,
  nextItem,
  notSpecial,
  publicItems,
  titleArtwork,
  toSummaries,
  toSummary,
  viewerStates,
} from "../media/items"
import { seasonsByTitle } from "../media/seasons"
import { sortName } from "../media/title"
import { parseDirectLookup } from "../metadata/direct-id"
import {
  cleanExternalIds,
  cleanNullableText,
  cleanTagList,
  InvalidTrailerError,
  parseTrailerInputs,
  resolveLocks,
  saveManualCredits,
} from "../metadata/edit"
import {
  cleanContentRatings,
  pickContentRating,
  ratingCountryOf,
} from "../metadata/ratings"
import { refreshTitleNow, sourceFor, unmatchTitle } from "../metadata/refresh"
import { loadMetadataSettings } from "../metadata/settings"
import { youTubeUrl } from "../metadata/trailers"
import {
  type Candidate,
  type Lookup,
  type MetadataSource,
  ProviderError,
} from "../metadata/types"
import { libraryChanged } from "../requests/arrival"
import { ExternalIds } from "../requests/availability"
import { loadRouting } from "../requests/fulfilment/connections"
import {
  findTrackedForViewer,
  hasTracked,
  toTitleTracking,
} from "../requests/fulfilment/tracked"
import { authed, badRequest, notFound } from "./base"
import { tagCounts, titleOrder, titleWhere } from "./browse"
import { filterOptions, ratingLimits } from "./title-filters"

/**
 * The title for the procedures that fix its match and its images, if the
 * viewer sees its library. Whoever holds `title.update` through a group
 * changes only what they can open.
 */
export async function loadRow(viewer: Seer, id: string): Promise<TitleRow> {
  const row = await titleFor(viewer, id)
  if (!row) throw notFound("This title isn't in any library.")
  return row
}

async function creditsOf(row: TitleRow): Promise<Credit[]> {
  const rows = await db
    .select({
      kind: credit.kind,
      name: person.name,
      role: credit.role,
      photo: person.photoId,
      provider: person.provider,
      providerId: person.providerId,
    })
    .from(credit)
    .innerJoin(person, eq(person.id, credit.personId))
    .where(eq(credit.titleId, row.id))
    .orderBy(asc(credit.position))
  const art = await placeholders(rows.map((c) => c.photo))
  return rows.map(({ provider, providerId, ...c }) => ({
    ...c,
    photo: toArtwork(c.photo, art),
    tmdbId: provider === "tmdb" ? providerId : null,
  }))
}

/** Attach `lockedFields` from the `season` table onto a show's seasons. */
async function withSeasonLocks(
  titleId: string,
  seasons: Season[],
): Promise<Season[]> {
  if (seasons.length === 0) return seasons
  const rows = await db
    .select({ number: season.number, lockedFields: season.lockedFields })
    .from(season)
    .where(eq(season.titleId, titleId))
  const locks = new Map(rows.map((row) => [row.number, row.lockedFields]))
  return seasons.map((entry) => ({
    ...entry,
    lockedFields: entry.number === null ? [] : (locks.get(entry.number) ?? []),
  }))
}

/** Attach `lockedFields` from the `episode` table onto items with episode details. */
export async function withEpisodeLocks(
  items: MediaItem[],
): Promise<MediaItem[]> {
  const targets = items.filter(
    (item) =>
      item.episode !== null &&
      item.title !== null &&
      item.seasonNumber !== null &&
      item.episodeNumber !== null,
  )
  if (targets.length === 0) return items
  const rows = await db
    .select({
      titleId: episode.titleId,
      seasonNumber: episode.seasonNumber,
      episodeNumber: episode.episodeNumber,
      lockedFields: episode.lockedFields,
    })
    .from(episode)
    .where(
      sql`(${episode.titleId}, ${episode.seasonNumber}, ${episode.episodeNumber}) in (select * from unnest(${sql.param(targets.map((i) => i.title!.id))}::uuid[], ${sql.param(targets.map((i) => i.seasonNumber!))}::int[], ${sql.param(targets.map((i) => i.episodeNumber!))}::int[]))`,
    )
  const locks = new Map(
    rows.map((row) => [
      `${row.titleId}/${row.seasonNumber}/${row.episodeNumber}`,
      row.lockedFields,
    ]),
  )
  return items.map((item) => {
    if (
      !item.episode ||
      !item.title ||
      item.seasonNumber === null ||
      item.episodeNumber === null
    ) {
      return item
    }
    const lockedFields =
      locks.get(
        `${item.title.id}/${item.seasonNumber}/${item.episodeNumber}`,
      ) ?? []
    return { ...item, episode: { ...item.episode, lockedFields } }
  })
}

/**
 * What Play should start: the file the user is in the middle of, else the
 * first unwatched one after the last they finished, else the first.
 */
async function toTitle(row: TitleRow, viewer: Viewer): Promise<Title> {
  const userId = viewer.id
  const [rawSeasons, rawNext, credits, states, art, tracking] =
    await Promise.all([
      row.kind === "show"
        ? seasonsByTitle([row.id], userId).then((by) => by.get(row.id) ?? [])
        : [],
      nextItem(row, viewer),
      creditsOf(row),
      viewerStates([row.id], userId),
      placeholders(titleArtwork(row)),
      hasTracked()
        ? loadRouting().then((routing) => {
            const ids: [string, string][] = Object.entries(
              ExternalIds.parse(row.externalIds),
            )
            if (row.provider && row.providerId)
              ids.push([row.provider, row.providerId])
            const found = findTrackedForViewer(viewer, routing, {
              kind: row.kind,
              externalIds: Object.fromEntries(ids),
              libraryId: row.libraryId,
            })
            return found ? toTitleTracking(viewer, found.tracked) : null
          })
        : Promise.resolve(null),
    ])
  const [all, nextList] = await Promise.all([
    row.kind === "show" ? withSeasonLocks(row.id, rawSeasons) : [],
    rawNext ? withEpisodeLocks([rawNext]) : [],
  ])
  const next = nextList[0] ?? null
  // Hidden specials leave the list, unless they're all the show has.
  const hidden =
    !viewer.showSpecials && all.some((s) => s.number !== 0)
      ? (all.find((s) => s.number === 0) ?? null)
      : null
  const seasons = hidden ? all.filter((s) => s !== hidden) : all
  // ACCESS: Count files of the visible title passed to toTitle.
  const [total] = await db
    .select({ n: count() })
    .from(mediaItem)
    .where(and(eq(mediaItem.titleId, row.id), hidden ? notSpecial : undefined))
  const summary = toSummary(row, art, states)
  const numbered = seasons.filter(
    (s) => s.number !== null && s.number > 0,
  ).length
  const episodes = seasons.reduce((sum, s) => sum + s.itemCount, 0)
  const files = total?.n ?? 0
  const seconds = next?.durationSeconds
  return {
    ...summary,
    runtimeMinutes:
      summary.runtimeMinutes ??
      (row.kind === "movie" && seconds ? Math.round(seconds / 60) : null),
    extent:
      row.kind === "show"
        ? numbered > 1
          ? { unit: "seasons", count: numbered }
          : { unit: "episodes", count: episodes }
        : null,
    sortName: row.sortName,
    originalName: row.originalName,
    tagline: row.tagline,
    releaseDate: row.releaseDate,
    status: row.status,
    episodeOrder: row.episodeOrder,
    path: row.path,
    provider: row.provider,
    providerId: row.providerId,
    externalIds: row.externalIds,
    contentRatings: row.contentRatings,
    lockedFields: row.lockedFields,
    refreshedAt: row.refreshedAt,
    studios: row.studios,
    tags: row.tags,
    credits,
    trailers: row.trailers.map((trailer) => ({
      url: youTubeUrl(trailer.key),
      name: trailer.name,
      language: trailer.language,
    })),
    itemCount: files,
    seasons,
    specials: hidden,
    next,
    tracking,
  }
}

/** Turn a provider failure into a message an admin can act on. */
export function providerFailure(name: string, cause: unknown): never {
  if (cause instanceof ProviderError) {
    log.warn(`${name} request failed`, cause)
    const message =
      cause.status === 401 || cause.status === 403
        ? `${name} rejected the API key. Check the server's configuration.`
        : cause.status === 404
          ? `${name} has no entry with that id.`
          : `${name} didn't answer. Try again in a minute.`
    throw new ORPCError("PROVIDER_FAILED", { status: 424, message })
  }
  throw cause
}

export async function withLibrary(viewer: Seer, id: string) {
  const row = await loadRow(viewer, id)
  // ACCESS: The library belongs to the title loaded for the viewer above.
  const [lib] = await db
    .select()
    .from(library)
    .where(eq(library.id, row.libraryId))
  if (!lib) throw notFound("This title isn't in any library.")
  return { row, lib }
}

function requireSource(lib: typeof library.$inferSelect) {
  const source = sourceFor(lib)
  if (!source) {
    throw badRequest("Pick a metadata provider for this library first.")
  }
  if (!source.configured()) {
    throw badRequest(`${source.name} isn't set up. ${source.setup ?? ""}`)
  }
  return source
}

/** Fetch a single candidate by direct provider ID, returning null on 404. */
async function fetchDirectCandidate(
  source: MetadataSource,
  id: string,
  lookup: Lookup,
): Promise<Candidate | null> {
  try {
    const details = await source.details(id, lookup)
    return {
      id: details.id,
      name: details.name,
      aliases: details.originalName ? [details.originalName] : [],
      year: details.year,
      overview: details.overview,
      poster: details.images.poster,
    }
  } catch (cause) {
    if (cause instanceof ProviderError && cause.status === 404) return null
    throw cause
  }
}

async function resolveDirectCandidates(
  source: MetadataSource,
  rawQuery: string,
  lookup: Lookup,
  year: number | null,
): Promise<Candidate[]> {
  const parsed = parseDirectLookup(rawQuery)
  if (!parsed) {
    return source.search({ ...lookup, name: rawQuery, year })
  }
  if (parsed.explicit) {
    const directId =
      parsed.kind === source.id
        ? parsed.id
        : await source.lookup({ [parsed.kind]: parsed.id }, lookup)
    if (!directId) return []
    const found = await fetchDirectCandidate(source, directId, lookup)
    return found ? [found] : []
  }
  // Pure numeric query: return exact ID hit first alongside text search (e.g. "1917").
  const [direct, searched] = await Promise.all([
    fetchDirectCandidate(source, parsed.id, lookup),
    source.search({ ...lookup, name: rawQuery, year }),
  ])
  if (!direct) return searched
  return [direct, ...searched.filter((candidate) => candidate.id !== direct.id)]
}

export const titles = {
  list: authed.titles.list.handler(async ({ context, input }) => {
    if (!(await libraryFor(context.user, input.libraryId))) {
      throw notFound("Library not found.")
    }
    const limits = await ratingLimits(input.filters)
    const where = titleWhere(context.user, input, limits, input.libraryId)
    // ACCESS: Both queries use titleWhere, which applies the viewer's visibleTitles filter.
    const [rows, [total]] = await Promise.all([
      db
        .select()
        .from(title)
        .where(where)
        .orderBy(...titleOrder(input.sort, input.order))
        .limit(input.limit)
        .offset(input.offset),
      db.select({ n: count() }).from(title).where(where),
    ])
    return {
      items: await toSummaries(rows, context.user.id),
      total: total?.n ?? 0,
    }
  }),

  browse: authed.titles.browse.handler(async ({ context, input }) => {
    if (input.libraryId && !(await libraryFor(context.user, input.libraryId))) {
      throw notFound("Library not found.")
    }
    const limits = await ratingLimits(input.filters)
    // ACCESS: Both queries use titleWhere, which applies the viewer's visibleTitles filter.
    const [rows, kinds] = await Promise.all([
      db
        .select()
        .from(title)
        .where(titleWhere(context.user, input, limits, input.libraryId))
        .orderBy(...titleOrder(input.sort, input.order))
        .limit(input.limit)
        .offset(input.offset),
      db
        .select({ kind: title.kind, n: count() })
        .from(title)
        .where(
          titleWhere(
            context.user,
            { ...input, kind: undefined },
            limits,
            input.libraryId,
          ),
        )
        .groupBy(title.kind),
    ])
    const byKind = new Map(kinds.map((row) => [row.kind, row.n]))
    const counts = {
      movie: byKind.get("movie") ?? 0,
      show: byKind.get("show") ?? 0,
    }
    return {
      items: await toSummaries(rows, context.user.id),
      total: input.kind ? counts[input.kind] : counts.movie + counts.show,
      kinds: counts,
    }
  }),

  filterOptions: authed.titles.filterOptions.handler(
    async ({ context, input }) => {
      if (
        input.libraryId &&
        !(await libraryFor(context.user, input.libraryId))
      ) {
        throw notFound("Library not found.")
      }
      return filterOptions(context.user, input)
    },
  ),

  facets: authed.titles.facets.handler(async ({ context, input }) => {
    const where = titleWhere(
      context.user,
      { kind: input.kind },
      new Map(),
      input.libraryId,
    )
    const [genres, studios] = await Promise.all([
      tagCounts(context.user, title.genres, { where }),
      tagCounts(context.user, title.studios, { where }),
    ])
    return { genres, studios }
  }),

  get: authed.titles.get.handler(async ({ context, input }) => {
    const row = await titleFor(context.user, input.id)
    if (!row) throw notFound("This title isn't in any library.")
    return toTitle(row, context.user)
  }),

  items: authed.titles.items.handler(async ({ context, input }) => {
    const row = await titleFor(context.user, input.id)
    if (!row) throw notFound("This title isn't in any library.")
    const roleFilter =
      input.extras === true
        ? isExtraFile
        : input.extras === false || input.season !== undefined
          ? isMainFile
          : undefined
    // ACCESS: Files are keyed by the visible title above.
    const rows = await db
      .select()
      .from(mediaItem)
      .where(
        and(eq(mediaItem.titleId, row.id), roleFilter, inSeason(input.season)),
      )
      .orderBy(...fileDisplayOrder)
    return withEpisodeLocks(await publicItems(rows, context.user.id))
  }),

  findMatches: authed.titles.findMatches.handler(async ({ context, input }) => {
    await loadMetadataSettings()
    const { row, lib } = await withLibrary(context.user, input.id)
    const source = requireSource(lib)
    const lookup: Lookup = { kind: row.kind, language: lib.metadataLanguage }
    const candidates = await resolveDirectCandidates(
      source,
      input.query,
      lookup,
      input.year ?? null,
    ).catch((cause: unknown) => providerFailure(source.name, cause))
    const shown = candidates.slice(0, 20)
    const posters = await saveArtwork(shown.map((c) => c.poster))
    // Posters already in the cache have a placeholder.
    const art = await placeholders(posters.values())
    return shown.map((candidate) => ({
      provider: source.id,
      id: candidate.id,
      name: candidate.name,
      year: candidate.year,
      overview: candidate.overview,
      poster: toArtwork(
        candidate.poster ? (posters.get(candidate.poster) ?? null) : null,
        art,
      ),
    }))
  }),

  identify: authed.titles.identify.handler(async ({ context, input }) => {
    await loadMetadataSettings()
    const { row, lib } = await withLibrary(context.user, input.id)
    const source = requireSource(lib)
    await refreshTitleNow(row, lib, { providerId: input.providerId }).catch(
      (cause: unknown) => providerFailure(source.name, cause),
    )
    return toTitle(await loadRow(context.user, input.id), context.user)
  }),

  unmatch: authed.titles.unmatch.handler(async ({ context, input }) => {
    const row = await loadRow(context.user, input.id)
    await unmatchTitle(row)
    return toTitle(await loadRow(context.user, input.id), context.user)
  }),

  update: authed.titles.update.handler(async ({ context, input }) => {
    const visible = await loadRow(context.user, input.id)
    let trailers: ReturnType<typeof parseTrailerInputs> | undefined
    if (input.trailers !== undefined) {
      try {
        trailers = parseTrailerInputs(input.trailers)
      } catch (cause) {
        if (cause instanceof InvalidTrailerError) {
          throw badRequest(cause.message)
        }
        throw cause
      }
    }

    let orderChanged = false
    await db.transaction(async (tx) => {
      // ACCESS: The title was checked for viewer access by loadRow above.
      const [current] = await tx
        .select()
        .from(title)
        .where(eq(title.id, visible.id))
        .for("update")
      if (!current) throw notFound("This title isn't in any library.")

      const edited: TitleLockableField[] = []
      const unlocked: TitleLockableField[] = []
      const set: Partial<typeof title.$inferInsert> = {}

      const nextName = input.name ?? current.name
      if (input.name !== undefined) {
        set.name = input.name
        edited.push("name")
      }
      if (input.originalName !== undefined) {
        set.originalName = cleanNullableText(input.originalName) ?? null
        edited.push("originalName")
      }
      if (input.originalLanguage !== undefined) {
        set.originalLanguage = input.originalLanguage
        edited.push("originalLanguage")
      }
      if (input.year !== undefined) {
        set.year = input.year
        edited.push("year")
      }
      if (input.overview !== undefined) {
        set.overview = cleanNullableText(input.overview) ?? null
        edited.push("overview")
      }
      if (input.tagline !== undefined) {
        set.tagline = cleanNullableText(input.tagline) ?? null
        edited.push("tagline")
      }
      if (input.genres !== undefined) {
        set.genres = cleanTagList(input.genres)
        edited.push("genres")
      }
      if (input.studios !== undefined) {
        set.studios = cleanTagList(input.studios)
        edited.push("studios")
      }
      if (input.tags !== undefined) {
        set.tags = cleanTagList(input.tags)
        edited.push("tags")
      }
      if (input.contentRatings !== undefined) {
        const cleaned = cleanContentRatings(input.contentRatings)
        set.contentRatings = cleaned
        edited.push("contentRating")
        if (input.contentRating === undefined) {
          // ACCESS: Read the library of the visible title checked by loadRow above.
          const [lib] = await tx
            .select({
              metadataLanguage: library.metadataLanguage,
              ratingCountry: library.ratingCountry,
            })
            .from(library)
            .where(eq(library.id, current.libraryId))
          const country = lib ? ratingCountryOf(lib) : "US"
          set.contentRating = pickContentRating(cleaned, country)
        }
      }
      if (input.contentRating !== undefined) {
        set.contentRating = cleanNullableText(input.contentRating) ?? null
        edited.push("contentRating")
      }
      if (input.rating !== undefined) {
        set.rating = input.rating
        edited.push("rating")
      }
      if (input.releaseDate !== undefined) {
        set.releaseDate = input.releaseDate
        edited.push("releaseDate")
      }
      if (input.status !== undefined) {
        set.status = current.kind === "show" ? input.status : null
        edited.push("status")
      }
      if (input.episodeOrder !== undefined) {
        const nextOrder = current.kind === "show" ? input.episodeOrder : null
        set.episodeOrder = nextOrder
        if ((current.episodeOrder ?? "aired") !== (nextOrder ?? "aired")) {
          orderChanged = true
        }
      }
      if (input.runtimeMinutes !== undefined) {
        set.runtimeMinutes = input.runtimeMinutes
        edited.push("runtimeMinutes")
      }
      if (trailers !== undefined) {
        set.trailers = trailers
        edited.push("trailers")
      }
      if (input.externalIds !== undefined) {
        set.externalIds = cleanExternalIds(input.externalIds)
        edited.push("externalIds")
      }
      if (input.credits !== undefined) {
        edited.push("credits")
      }
      if (input.sortName !== undefined) {
        if (input.sortName === null) {
          set.sortName = sortName(nextName)
          unlocked.push("sortName")
        } else {
          set.sortName = input.sortName
          edited.push("sortName")
        }
      }

      const lockedFields = resolveLocks({
        all: TITLE_LOCKABLE_FIELDS,
        current: current.lockedFields,
        edited,
        explicit: input.lockedFields,
        lockAll: input.lockAll,
        unlocked,
      })

      if (
        input.sortName === undefined &&
        input.name !== undefined &&
        !lockedFields.includes("sortName")
      ) {
        set.sortName = sortName(nextName)
      }

      set.lockedFields = lockedFields
      await tx.update(title).set(set).where(eq(title.id, visible.id))

      if (input.credits !== undefined) {
        await saveManualCredits(tx, visible.id, input.credits)
      }
    })

    if (orderChanged && visible.kind === "show") {
      await loadMetadataSettings()
      const updated = await loadRow(context.user, input.id)
      // ACCESS: The library belongs to the visible title loaded above.
      const [lib] = await db
        .select()
        .from(library)
        .where(eq(library.id, updated.libraryId))
        .limit(1)
      const source = lib ? sourceFor(lib) : null
      if (lib && source && source.configured() && updated.providerId) {
        try {
          await refreshTitleNow(updated, lib)
        } catch (cause) {
          log.warn(
            `Couldn't refresh ${updated.path} after changing episode order`,
            cause,
          )
        }
      }
      await remapShowAbsoluteItems(updated)
    }

    libraryChanged(visible.libraryId)
    return toTitle(await loadRow(context.user, input.id), context.user)
  }),

  updateSeason: authed.titles.updateSeason.handler(
    async ({ context, input }): Promise<Season> => {
      const visible = await loadRow(context.user, input.id)
      if (visible.kind !== "show") {
        throw badRequest("Only shows have seasons and episodes.")
      }

      const saved = await db.transaction(async (tx) => {
        // ACCESS: The title was checked for viewer access by loadRow above.
        const [locked] = await tx
          .select({ id: title.id })
          .from(title)
          .where(eq(title.id, visible.id))
          .for("update")
        if (!locked) throw notFound("This title isn't in any library.")

        const [existing] = await tx
          .select()
          .from(season)
          .where(
            and(
              eq(season.titleId, visible.id),
              eq(season.number, input.season),
            ),
          )

        const edited: SeasonLockableField[] = []
        const overview =
          input.overview === undefined
            ? (existing?.overview ?? null)
            : (cleanNullableText(input.overview) ?? null)
        if (input.overview !== undefined) edited.push("overview")

        const rating =
          input.rating === undefined ? (existing?.rating ?? null) : input.rating
        if (input.rating !== undefined) edited.push("rating")

        const lockedFields = resolveLocks({
          all: SEASON_LOCKABLE_FIELDS,
          current: existing?.lockedFields ?? [],
          edited,
          explicit: input.lockedFields,
          lockAll: input.lockAll,
        })

        const [row] = await tx
          .insert(season)
          .values({
            titleId: visible.id,
            number: input.season,
            overview,
            rating,
            posterId: existing?.posterId ?? null,
            lockedFields,
          })
          .onConflictDoUpdate({
            target: [season.titleId, season.number],
            set: { overview, rating, lockedFields },
          })
          .returning()
        return row!
      })

      libraryChanged(visible.libraryId)
      const byTitle = await seasonsByTitle([visible.id], context.user.id)
      const seasons = await withSeasonLocks(
        visible.id,
        byTitle.get(visible.id) ?? [],
      )
      const found = seasons.find((entry) => entry.number === input.season)
      if (found) return found

      const art = await placeholders([saved.posterId])
      return {
        number: saved.number,
        name: saved.number === 0 ? "Specials" : `Season ${saved.number}`,
        overview: saved.overview,
        poster: toArtwork(saved.posterId, art),
        rating: saved.rating,
        itemCount: 0,
        watchedCount: 0,
        firstAired: null,
        lastAired: null,
        favorite: false,
        lockedFields: saved.lockedFields,
      }
    },
  ),

  updateEpisode: authed.titles.updateEpisode.handler(
    async ({ context, input }): Promise<EpisodeInfo> => {
      const visible = await loadRow(context.user, input.id)
      if (visible.kind !== "show") {
        throw badRequest("Only shows have seasons and episodes.")
      }

      const saved = await db.transaction(async (tx) => {
        // ACCESS: The title was checked for viewer access by loadRow above.
        const [locked] = await tx
          .select({ id: title.id })
          .from(title)
          .where(eq(title.id, visible.id))
          .for("update")
        if (!locked) throw notFound("This title isn't in any library.")

        const [existing] = await tx
          .select()
          .from(episode)
          .where(
            and(
              eq(episode.titleId, visible.id),
              eq(episode.seasonNumber, input.season),
              eq(episode.episodeNumber, input.episode),
            ),
          )

        const edited: EpisodeLockableField[] = []
        const name =
          input.name === undefined
            ? (existing?.name ?? null)
            : (cleanNullableText(input.name) ?? null)
        if (input.name !== undefined) edited.push("name")

        const overview =
          input.overview === undefined
            ? (existing?.overview ?? null)
            : (cleanNullableText(input.overview) ?? null)
        if (input.overview !== undefined) edited.push("overview")

        const airDate =
          input.airDate === undefined
            ? (existing?.airDate ?? null)
            : input.airDate
        if (input.airDate !== undefined) edited.push("airDate")

        const runtimeMinutes =
          input.runtimeMinutes === undefined
            ? (existing?.runtimeMinutes ?? null)
            : input.runtimeMinutes
        if (input.runtimeMinutes !== undefined) edited.push("runtimeMinutes")

        const rating =
          input.rating === undefined ? (existing?.rating ?? null) : input.rating
        if (input.rating !== undefined) edited.push("rating")

        const lockedFields = resolveLocks({
          all: EPISODE_LOCKABLE_FIELDS,
          current: existing?.lockedFields ?? [],
          edited,
          explicit: input.lockedFields,
          lockAll: input.lockAll,
        })

        const [row] = await tx
          .insert(episode)
          .values({
            titleId: visible.id,
            seasonNumber: input.season,
            episodeNumber: input.episode,
            name,
            overview,
            airDate,
            runtimeMinutes,
            rating,
            stillId: existing?.stillId ?? null,
            lockedFields,
          })
          .onConflictDoUpdate({
            target: [
              episode.titleId,
              episode.seasonNumber,
              episode.episodeNumber,
            ],
            set: {
              name,
              overview,
              airDate,
              runtimeMinutes,
              rating,
              lockedFields,
            },
          })
          .returning()
        return row!
      })

      libraryChanged(visible.libraryId)
      const art = await placeholders([saved.stillId])
      return {
        name: saved.name,
        overview: saved.overview,
        airDate: saved.airDate,
        runtimeMinutes: saved.runtimeMinutes,
        rating: saved.rating,
        still: toArtwork(saved.stillId, art),
        lockedFields: saved.lockedFields,
      }
    },
  ),

  refresh: authed.titles.refresh.handler(async ({ context, input }) => {
    await loadMetadataSettings()
    const { row, lib } = await withLibrary(context.user, input.id)
    if (input.season === undefined && input.episode !== undefined) {
      throw badRequest("Give the episode's season too.")
    }
    if (
      (input.season !== undefined || input.episode !== undefined) &&
      row.kind !== "show"
    ) {
      throw badRequest("Only shows have seasons and episodes.")
    }
    const source = requireSource(lib)
    await refreshTitleNow(row, lib, {
      mode: input.mode,
      season: input.season,
      episode: input.episode,
    }).catch((cause: unknown) => providerFailure(source.name, cause))
    return toTitle(await loadRow(context.user, input.id), context.user)
  }),

  mergeVersions: authed.titles.mergeVersions.handler(
    async ({ context, input }) => {
      const sourceIds = [...new Set(input.sourceTitleIds)].filter(
        (sourceId) => sourceId !== input.id,
      )
      if (sourceIds.length === 0) {
        throw badRequest("Pick at least one other title to merge.")
      }

      const target = await loadRow(context.user, input.id)
      const sources = await db
        .select()
        .from(title)
        .where(and(visibleTitles(context.user), inArray(title.id, sourceIds)))
      if (sources.length !== sourceIds.length) {
        throw notFound("One of those titles isn't in any library.")
      }
      if (
        sources.some(
          (row) =>
            row.libraryId !== target.libraryId || row.kind !== target.kind,
        )
      ) {
        throw badRequest(
          "You can only merge titles of the same type in the same library.",
        )
      }

      const allIds = [target.id, ...sourceIds].toSorted()
      await db.transaction(async (tx) => {
        // Lock all involved titles in deterministic order to avoid deadlocks.
        // ACCESS: Target and source titles were checked via visibleTitles above.
        const locked = await tx
          .select({ id: title.id, addedAt: title.addedAt })
          .from(title)
          .where(inArray(title.id, allIds))
          .orderBy(asc(title.id))
          .for("update")
        if (locked.length !== allIds.length) {
          throw notFound("One of those titles isn't in any library.")
        }

        // Move files onto target with linkLocked so scans keep them merged;
        // watch_progress, favorite_item, and track_pick stay keyed by media_item.id.
        await tx
          .update(mediaItem)
          .set({ titleId: target.id, linkLocked: true })
          .where(inArray(mediaItem.titleId, sourceIds))

        const sourceFavorites = await tx
          .select({
            userId: favorite.userId,
            createdAt: favorite.createdAt,
          })
          .from(favorite)
          .where(inArray(favorite.titleId, sourceIds))
        if (sourceFavorites.length > 0) {
          await tx
            .insert(favorite)
            .values(
              sourceFavorites.map((row) => ({
                userId: row.userId,
                titleId: target.id,
                createdAt: row.createdAt,
              })),
            )
            .onConflictDoNothing()
        }

        if (target.kind === "show") {
          const sourceSeasonFavorites = await tx
            .select({
              userId: favoriteSeason.userId,
              seasonNumber: favoriteSeason.seasonNumber,
              createdAt: favoriteSeason.createdAt,
            })
            .from(favoriteSeason)
            .where(inArray(favoriteSeason.titleId, sourceIds))
          if (sourceSeasonFavorites.length > 0) {
            await tx
              .insert(favoriteSeason)
              .values(
                sourceSeasonFavorites.map((row) => ({
                  userId: row.userId,
                  titleId: target.id,
                  seasonNumber: row.seasonNumber,
                  createdAt: row.createdAt,
                })),
              )
              .onConflictDoNothing()
          }
        }

        const latestAdded = locked.reduce(
          (latest, row) => (row.addedAt > latest ? row.addedAt : latest),
          target.addedAt,
        )
        if (latestAdded > target.addedAt) {
          await tx
            .update(title)
            .set({ addedAt: latestAdded })
            .where(eq(title.id, target.id))
        }

        await tx
          .delete(title)
          .where(
            and(
              inArray(title.id, sourceIds),
              sql`not exists (select 1 from ${mediaItem} where ${mediaItem.titleId} = ${title.id})`,
            ),
          )
      })

      libraryChanged(target.libraryId)
      return toTitle(await loadRow(context.user, target.id), context.user)
    },
  ),

  splitVersion: authed.titles.splitVersion.handler(
    async ({ context, input }) => {
      const [item] = await db
        .select()
        .from(mediaItem)
        .where(and(visibleItems(context.user), eq(mediaItem.id, input.id)))
        .limit(1)
      if (!item) throw notFound("This file isn't in any library.")
      if (!item.titleId) {
        throw badRequest("This file doesn't belong to a title yet.")
      }

      const [parent] = await db
        .select()
        .from(title)
        .where(and(visibleTitles(context.user), eq(title.id, item.titleId)))
        .limit(1)
      if (!parent) throw notFound("This title isn't in any library.")

      const createdId = await db.transaction(async (tx) => {
        // ACCESS: Parent title was checked via visibleTitles above.
        const [lockedParent] = await tx
          .select()
          .from(title)
          .where(eq(title.id, parent.id))
          .for("update")
        if (!lockedParent) throw notFound("This title isn't in any library.")

        // ACCESS: Files belong to the visible parent title locked above.
        const [itemCount] = await tx
          .select({ n: count() })
          .from(mediaItem)
          .where(eq(mediaItem.titleId, parent.id))
        if ((itemCount?.n ?? 0) <= 1) {
          throw badRequest("This file is already the only file in its title.")
        }

        // ACCESS: Checking path uniqueness inside the visible parent title's library.
        const [conflict] = await tx
          .select({ id: title.id })
          .from(title)
          .where(
            and(
              eq(title.libraryId, parent.libraryId),
              eq(title.path, item.relativePath),
            ),
          )
          .limit(1)
        const newPath = conflict
          ? `${item.relativePath}#${item.id.slice(0, 8)}`
          : item.relativePath
        const local = localName(item.relativePath, parent.kind)

        const [created] = await tx
          .insert(title)
          .values({
            libraryId: parent.libraryId,
            kind: parent.kind,
            path: newPath,
            name: local.name,
            sortName: sortName(local.name),
            year: local.year,
            externalIds: local.ids,
            addedAt: item.createdAt,
          })
          .returning({ id: title.id })
        if (!created) throw new Error("Could not create the split title.")

        await tx
          .update(mediaItem)
          .set({
            titleId: created.id,
            role: "main",
            linkLocked: true,
          })
          .where(eq(mediaItem.id, item.id))

        // If the parent's path came from the split file (e.g. a shared folder),
        // lock its remaining files so scans keep them on the original title.
        if (lockedParent.path === item.relativePath) {
          await tx
            .update(mediaItem)
            .set({ linkLocked: true })
            .where(eq(mediaItem.titleId, parent.id))
        }

        return created.id
      })

      libraryChanged(parent.libraryId)
      return toTitle(await loadRow(context.user, createdId), context.user)
    },
  ),
}
