import type {
  CatalogRef,
  CatalogTitleDetail,
  CatalogTitleSummary,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import { fulfilmentConnection, mediaItem, request } from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, eq } from "drizzle-orm"

import { can, type Viewer } from "../access/viewer"
import { libraryFor, titleFor } from "../access/visible"
import { db } from "../db"
import {
  placeholders,
  queueArtwork,
  saveArtwork,
  toArtwork,
} from "../media/artwork"
import { searchRelevance } from "../metadata/match"
import { youTubeUrl } from "../metadata/trailers"
import { availability, ExternalIds } from "../requests/availability"
import { withCachedDetails } from "../requests/cached-details"
import {
  allDestinations,
  defaultDestination,
  lookupLanguage,
  requestedIn,
} from "../requests/destinations"
import { titleFacts } from "../requests/facts"
import {
  loadRouting,
  type Plan,
  resolveConnection,
} from "../requests/fulfilment/connections"
import { noFacts } from "../requests/fulfilment/facts"
import { isoDay, utcDay } from "../requests/fulfilment/release"
import { sources } from "../requests/fulfilment/sources"
import {
  findTrackedForViewer,
  hasTracked,
} from "../requests/fulfilment/tracked"
import { detailProvider, lookupProvider, searchProvider } from "./cache"

async function artwork(urls: (string | null)[]) {
  const saved = await saveArtwork(urls, undefined, { catalog: true })
  const art = await placeholders([...saved.values()])
  // A poster gets its placeholder when it's first fetched, so fetch the
  // ones still lacking it now, for the next list that shows them.
  queueArtwork([...saved.values()], "low")
  return (url: string | null) =>
    toArtwork(url ? (saved.get(url) ?? null) : null, art)
}

export async function search(
  viewer: Viewer,
  input: {
    query: string
    kind?: CatalogRef["kind"]
    libraryId?: string
    page: number
  },
) {
  const relevance = searchRelevance(input.query)
  const lists: {
    title: t.infer<typeof CatalogTitleSummary>
    score: number
  }[][] = []
  let stale = false
  const dests = await allDestinations(viewer)
  const { routing } = dests
  for (const kind of input.kind
    ? [input.kind]
    : (["movie", "show"] satisfies CatalogRef["kind"][])) {
    const candidates = dests[kind]
    // Search goes through the library a title no rule picks out goes to.
    // What the results are isn't known until their details are read.
    const destination = input.libraryId
      ? candidates.find((row) => row.id === input.libraryId)
      : defaultDestination(routing, candidates, {
          facts: noFacts(kind),
          user: viewer.id,
        })?.library
    if (!destination?.metadataProvider) continue
    const provider = destination.metadataProvider
    const result = await searchProvider(
      { provider: destination.metadataProvider, kind },
      destination.metadataLanguage,
      input.query,
    )
    stale ||= result.stale
    const refs = result.value.map((row) => ({
      ref: {
        kind,
        provider: provider,
        providerId: row.id,
      },
      libraryId: input.libraryId,
    }))
    const states = await availability(
      viewer,
      await withCachedDetails(viewer, refs, dests),
      dests,
    )
    const art = await artwork(result.value.map((row) => row.poster))
    const items: (typeof lists)[number] = []
    lists.push(items)
    result.value.forEach((row, index) => {
      const state = states[index]
      const ref = refs[index]?.ref
      if (state && ref && state.availability.state !== "here")
        items.push({
          title: {
            ref,
            name: row.name,
            year: row.year,
            poster: art(row.poster),
            availability: state.availability,
          },
          score: relevance(row),
        })
    })
  }
  // Alternate films and shows in provider order to break ties in relevance.
  const longest = Math.max(0, ...lists.map((list) => list.length))
  const items = Array.from({ length: longest }, (_, index) =>
    lists.flatMap((list) => list.slice(index, index + 1)),
  )
    .flat()
    .sort((a, b) => b.score - a.score)
  const start = (input.page - 1) * 40
  return {
    items: items.slice(start, start + 40).map(({ title }) => title),
    nextPage: items.length > start + 40 ? input.page + 1 : null,
    stale,
  }
}

export async function details(
  viewer: Viewer,
  input: { ref: CatalogRef; libraryId?: string },
): Promise<t.infer<typeof CatalogTitleDetail>> {
  return (await routedDetails(viewer, input)).detail
}

/**
 * A title's details, and how an ask for it is sent: through which
 * connection, with which options, into which library. Null when it
 * can't go anywhere the viewer can ask into.
 */
export async function routedDetails(
  viewer: Viewer,
  input: { ref: CatalogRef; libraryId?: string },
): Promise<{
  detail: t.infer<typeof CatalogTitleDetail>
  plan: Plan | null
}> {
  const dests = await allDestinations(viewer)
  const { routing } = dests
  const candidates = dests[input.ref.kind]
  // A library the viewer chose, which may hold the title without taking
  // asks; it's then in no list of destinations.
  const destination = input.libraryId
    ? candidates.find((row) => row.id === input.libraryId)
    : undefined
  const chosen = input.libraryId
    ? (destination ?? (await libraryFor(viewer, input.libraryId)))
    : undefined
  if (input.libraryId && !chosen)
    throw new ORPCError("NOT_FOUND", {
      message: "This title isn't in any library.",
    })
  const firstLanguage = chosen?.metadataLanguage ?? lookupLanguage(candidates)
  const first = await detailProvider(input.ref, firstLanguage)
  // The title at a library's provider. A reference from Discover is
  // resolved once on opening, not per feed card.
  const resolve = async (library: typeof chosen) => {
    const language = library?.metadataLanguage ?? "en-US"
    const provider = library?.metadataProvider ?? input.ref.provider
    if (provider === input.ref.provider)
      return {
        ref: input.ref,
        result:
          language === firstLanguage
            ? first
            : await detailProvider(input.ref, language),
      }
    const lookup = await lookupProvider(
      { provider, kind: input.ref.kind },
      language,
      first.value.externalIds,
    )
    const id = lookup.value
    if (!id)
      throw new ORPCError("NOT_FOUND", {
        message:
          "This title couldn't be matched at the destination library's metadata provider.",
      })
    const ref = { ...input.ref, provider, providerId: id }
    const resolved = await detailProvider(ref, language)
    return {
      ref,
      result: {
        value: resolved.value,
        stale: first.stale || lookup.stale || resolved.stale,
      },
    }
  }
  const requested = chosen
    ? []
    : await requestedIn(viewer, input.ref, first.value.externalIds)
  const pick = (facts: Awaited<ReturnType<typeof titleFacts>>) =>
    defaultDestination(routing, candidates, {
      facts,
      user: viewer.id,
      requestedIn: requested,
    })
  let facts = await titleFacts(input.ref.kind, [first.value])
  let route = chosen ? undefined : pick(facts)
  let target = chosen ?? route?.library
  let { ref, result } = await resolve(target)
  // The destination's provider is only read once the title is resolved
  // to it, and may say more, like TheTVDB's Anime genre.
  const known = await titleFacts(input.ref.kind, [first.value, result.value])
  if (JSON.stringify(known) !== JSON.stringify(facts)) {
    facts = known
    if (!chosen) {
      route = pick(facts)
      if (route && route.library.id !== target?.id) {
        target = route.library
        ;({ ref, result } = await resolve(target))
      }
    }
  }
  const plan = destination
    ? routing.into(destination.id, facts, viewer.id)
    : (route?.plan ?? null)
  const data = result.value
  const today = new Date().toISOString().slice(0, 10)
  const listed = data.seasons
    .toSorted((a, b) => a.number - b.number)
    .map((season) => {
      const episodes = data.episodes.filter(
        (episode) => episode.season === season.number,
      )
      const dates = episodes
        .flatMap((episode) => (episode.airDate ? [episode.airDate] : []))
        .sort()
      return {
        ...season,
        episodeCount: episodes.length,
        airDate: dates[0] ?? null,
        episodesAired: episodes.filter(
          (episode) => episode.airDate && episode.airDate <= today,
        ).length,
      }
    })
  const seasons = shownSeasons(
    gettableSeasons(listed, data.status),
    viewer.showSpecials,
  )
  const [state] = await availability(
    viewer,
    [
      {
        ref,
        libraryId: target?.id,
        externalIds: data.externalIds,
        releaseDate: data.releaseDate,
        seasons,
      },
    ],
    dests,
  )
  if (!state) throw new Error("Missing availability result")
  // The page shows the title as the reference it was opened with reads,
  // which is what its card showed. The destination's details, from
  // TheTVDB or in another library's language, give only what a request
  // has to match there: the reference, the seasons, and what's here.
  const shown = first.value
  const credits = shown.credits ?? []
  const art = await artwork([
    shown.images.poster,
    shown.images.backdrop,
    ...seasons.map((season) => season.poster),
    ...credits.map((credit) => credit.photo),
  ])
  const defaultScope =
    ref.kind === "show"
      ? {
          seasons: seasons
            .filter((season) => season.number > 0 && season.episodesAired > 0)
            .map((season) => season.number),
        }
      : null
  let remoteUrl: string | null = null
  let remoteSourceName: string | null = null
  if (can(viewer, "adminRequest.read")) {
    const mergedIds = ExternalIds.parse({
      ...shown.externalIds,
      ...data.externalIds,
      [input.ref.provider]: input.ref.providerId,
      [ref.provider]: ref.providerId,
    })
    const trackedMatch = hasTracked()
      ? (findTrackedForViewer(viewer, routing, {
          kind: ref.kind,
          externalIds: mergedIds,
          libraryId: target?.id ?? null,
        }) ??
        findTrackedForViewer(viewer, routing, {
          kind: ref.kind,
          externalIds: mergedIds,
        }))
      : null
    if (trackedMatch?.tracked.remoteUrl) {
      remoteUrl = trackedMatch.tracked.remoteUrl
      remoteSourceName = trackedMatch.tracked.sourceName
    } else if (state.availability.requestId) {
      const [reqRow] = await db
        .select({
          connectionId: request.connectionId,
          remoteRef: request.remoteRef,
        })
        .from(request)
        .where(eq(request.id, state.availability.requestId))
      if (reqRow?.connectionId && reqRow.remoteRef) {
        const [conn] = await db
          .select()
          .from(fulfilmentConnection)
          .where(eq(fulfilmentConnection.id, reqRow.connectionId))
        const src = conn ? sources.get(conn.source) : undefined
        if (conn && src?.link) {
          try {
            remoteUrl = src.link(resolveConnection(conn), reqRow.remoteRef)
            remoteSourceName = remoteUrl ? src.name : null
          } catch {
            // Connection settings or key unavailable; omit link.
          }
        }
      }
    }
  }
  const detail = {
    ref,
    stale: first.stale || result.stale,
    name: shown.name,
    originalName: shown.originalName ?? null,
    tagline: shown.tagline ?? null,
    year: shown.year,
    releaseDate: isoDay(shown.releaseDate) ?? isoDay(data.releaseDate),
    status: shown.status ?? data.status ?? null,
    runtimeMinutes: shown.runtimeMinutes ?? data.runtimeMinutes ?? null,
    poster: art(shown.images.poster),
    availability: state.availability,
    overview: shown.overview,
    genres: shown.genres,
    rating: shown.rating,
    contentRating: shown.contentRating,
    backdrop: art(shown.images.backdrop),
    credits: credits.map((credit) => ({
      kind: credit.kind,
      name: credit.name,
      role: credit.role,
      photo: art(credit.photo),
      tmdbId: input.ref.provider === "tmdb" ? (credit.personId ?? null) : null,
    })),
    studios: shown.studios ?? [],
    trailers: (shown.trailers ?? []).map((trailer) => ({
      url: youTubeUrl(trailer.key),
      name: trailer.name,
      language: trailer.language,
    })),
    seasons: seasons.flatMap((season, index) => {
      const availability = state.seasons[index]
      return availability
        ? [
            {
              number: season.number,
              overview: season.overview,
              poster: art(season.poster),
              rating: season.rating ?? null,
              episodeCount: season.episodeCount,
              airDate: season.airDate,
              availability,
              selected: defaultScope?.seasons.includes(season.number) ?? false,
            },
          ]
        : []
    }),
    defaultScope,
    destinations: candidates.map((row) => ({
      id: row.id,
      name: row.name,
      selected: row.id === target?.id,
    })),
    remoteUrl,
    remoteSourceName,
  }
  return { detail, plan }
}

/**
 * The seasons someone can get. TheTVDB lists a season with no episodes in
 * its default order for some shows, like a second one for Monster, which
 * ended with one. Such a season is left out, unless the show still runs
 * and it comes right after the last season with episodes: an announced
 * next season, whose episodes aren't listed yet. A provider that lists no
 * episodes keeps its seasons.
 */
function gettableSeasons<T extends { number: number; episodeCount: number }>(
  seasons: T[],
  status: string | null | undefined,
): T[] {
  const listed = seasons.filter((season) => season.episodeCount > 0)
  if (!listed.length) return seasons
  const last = Math.max(...listed.map((season) => season.number))
  const running = !/^(ended|canceled|cancelled)$/i.test(status ?? "")
  return seasons.filter(
    (season) =>
      season.episodeCount > 0 || (running && season.number === last + 1),
  )
}

/**
 * The seasons a viewer is offered: with specials hidden, all but season 0,
 * unless that's all the show has.
 */
function shownSeasons<T extends { number: number }>(
  seasons: T[],
  showSpecials: boolean,
): T[] {
  if (showSpecials) return seasons
  const shown = seasons.filter((season) => season.number !== 0)
  return shown.length > 0 ? shown : seasons
}

export async function missingSeasons(viewer: Viewer, titleId: string) {
  const row = await titleFor(viewer, titleId)
  if (!row || row.kind !== "show" || !row.provider || !row.providerId)
    throw new ORPCError("NOT_FOUND", {
      message: "This title isn't in any library.",
    })
  const [lib, detail] = await Promise.all([
    libraryFor(viewer, row.libraryId),
    details(viewer, {
      ref: { kind: "show", provider: row.provider, providerId: row.providerId },
      libraryId: row.libraryId,
    }),
  ])
  const [providerData, localItems, routing] = await Promise.all([
    detailProvider(detail.ref, lib?.metadataLanguage ?? "en-US"),
    // ACCESS: Media items belong to the visible title loaded via titleFor above.
    db
      .select({
        season: mediaItem.seasonNumber,
        episode: mediaItem.episodeNumber,
      })
      .from(mediaItem)
      .where(and(eq(mediaItem.titleId, row.id), eq(mediaItem.role, "main"))),
    hasTracked() ? loadRouting() : Promise.resolve(null),
  ])
  const present = new Set(
    localItems.flatMap((item) =>
      item.season !== null && item.episode !== null
        ? [`${item.season}:${item.episode}`]
        : [],
    ),
  )
  const localSeasons = new Set(
    detail.seasons
      .filter((season) => season.availability.episodesHere > 0)
      .map((season) => season.number),
  )
  const tracked = routing
    ? (findTrackedForViewer(viewer, routing, {
        kind: "show",
        externalIds: ExternalIds.parse({
          ...providerData.value.externalIds,
          ...ExternalIds.parse(row.externalIds),
          [row.provider]: row.providerId,
        }),
        libraryId: row.libraryId,
      })?.tracked ?? null)
    : null
  const rawMissing = providerData.value.episodes
    .filter(
      (ep) =>
        localSeasons.has(ep.season) &&
        !present.has(`${ep.season}:${ep.episode}`),
    )
    .toSorted((a, b) => a.season - b.season || a.episode - b.episode)
  const epArt = await artwork(rawMissing.map((ep) => ep.still ?? null))
  const today = utcDay()
  const missingEpisodes = rawMissing.map((ep) => {
    const trackedSeason = tracked?.seasons.find(
      (season) => season.number === ep.season,
    )
    const transfer = trackedSeason?.downloadingEpisodes.find(
      (entry) => entry.episode === ep.episode,
    )
    const airDate = isoDay(ep.airDate)
    return {
      season: ep.season,
      episode: ep.episode,
      name: ep.name ?? null,
      overview: ep.overview ?? null,
      airDate,
      runtimeMinutes: ep.runtimeMinutes ?? null,
      still: epArt(ep.still ?? null),
      upcoming: !airDate || airDate > today,
      monitored: Boolean(tracked?.monitored && trackedSeason?.monitored),
      downloading: transfer !== undefined,
      progress: transfer?.progress ?? null,
    }
  })
  const missing = detail.seasons.filter(
    (season) => season.availability.episodesHere === 0,
  )
  return {
    ref: detail.ref,
    stale: detail.stale,
    seasons: missing,
    partialSeasons: detail.seasons.filter(
      (season) =>
        season.availability.episodesHere > 0 &&
        season.availability.episodesHere < season.availability.episodesAired,
    ),
    missingEpisodes,
    defaultScope: detail.defaultScope ?? { seasons: [] },
    destinations: detail.destinations,
  }
}
