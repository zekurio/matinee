import { oc } from "@orpc/contract"

import { Artwork } from "./artwork"
import { get, post } from "./contract-routes"
import { MetadataProviderId } from "./library"
import { t } from "./schema"
import { Credit, TitleKind, TitleStatus, TitleSummary, Trailer } from "./titles"

/** References are issued by the server, never translated between providers by clients. */
export const CatalogRef = t.object({
  kind: TitleKind,
  provider: MetadataProviderId,
  providerId: t.string().min(1).max(256),
})
export type CatalogRef = t.infer<typeof CatalogRef>

export const RequestQuota = t.object({
  titles: t.number().int().min(1).max(10000),
  days: t.number().int().min(1).max(365),
})

export type RequestQuota = t.infer<typeof RequestQuota>

export const RequestLimit = RequestQuota.nullable()
export type RequestLimit = t.infer<typeof RequestLimit>

/** Computed from playable library rows for this viewer, never from arrival facts.
 * Hidden library holdings must not affect this response, including ids and counts.
 */
export const Availability = t.object({
  state: t.enum(["none", "asked", "coming", "release", "unavailable", "here"]),
  action: t.enum(["ask", "add", "cancel"]).nullable(),
  progress: t.number().min(0).max(1).nullable(),
  etaSeconds: t.number().int().min(0).nullable(),
  releaseDate: t.string().nullable(),
  stillLooking: t.boolean(),
  /**
   * Why a declined title is unavailable: declined, or given up on for
   * want of a copy, with the reason the admin typed, if any. Only for the
   * people who requested it; everyone else sees the title as unavailable
   * without it.
   */
  reason: t
    .object({
      kind: t.enum(["declined", "notFound"]),
      note: t.string().nullable(),
    })
    .nullable(),
  askedBySelf: t.boolean(),
  requestId: t.uuid().nullable(),
  others: t.object({
    count: t.number().int().min(0),
    names: t.array(t.string()),
  }),
  limit: t
    .object({ left: t.number().int().min(0), resetsAt: t.date() })
    .nullable(),
  libraryTitleId: t.uuid().nullable(),
  /**
   * Explains a disabled action without making a client infer policy or
   * quota. "declined": an admin declined the title's request, which
   * closes it for everyone until an admin lifts the decline.
   */
  disabledReason: t
    .enum(["off", "limit", "noDestination", "declined"])
    .nullable(),
})
export type Availability = t.infer<typeof Availability>

/**
 * A season's own state. A season with some of its aired episodes here
 * plays, and its state and action are about the rest: "none" with an ask
 * until someone asks for it, then "asked" or "coming".
 */
export const SeasonAvailability = Availability.extend({
  number: t.number().int().min(0),
  episodesHere: t.number().int().min(0),
  episodesAired: t.number().int().min(0),
})

/** The seasons a show's request covers: only ones that have aired. */
export const ShowScope = t.object({
  seasons: t.array(t.number().int().min(0)).max(1000),
})

/** The seasons asked for in a request, at least one. */
export const AskScope = t.object({
  seasons: t.array(t.number().int().min(0)).min(1).max(1000),
})

export const CatalogDestination = t.object({
  id: t.uuid(),
  name: t.string(),
  selected: t.boolean(),
})

export const CatalogTitleSummary = t.object({
  ref: CatalogRef,
  name: t.string(),
  year: t.number().int().nullable(),
  poster: Artwork.nullable(),
  availability: Availability,
})

export const CatalogSeason = t.object({
  number: t.number().int().min(0),
  overview: t.string().nullable(),
  poster: Artwork.nullable(),
  /** Community rating out of 10, as a library season's. */
  rating: t.number().nullable(),
  episodeCount: t.number().int().nullable(),
  airDate: t.string().nullable(),
  availability: SeasonAvailability,
  selected: t.boolean(),
})

/** An episode of a library show that has no file on disk yet. */
export const MissingEpisode = t.object({
  season: t.number().int().min(0),
  episode: t.number().int().min(0),
  name: t.string().nullable(),
  overview: t.string().nullable(),
  /** YYYY-MM-DD. */
  airDate: t.string().nullable(),
  runtimeMinutes: t.number().int().nullable(),
  still: Artwork.nullable(),
  /** Whether its air date is still ahead, or unannounced. */
  upcoming: t.boolean(),
  /** Monitored by a connected Sonarr instance. */
  monitored: t.boolean(),
  /** Actively downloading in a connected Sonarr queue. */
  downloading: t.boolean(),
  /** Download share 0..1 while downloading. */
  progress: t.number().min(0).max(1).nullable(),
})
export type MissingEpisode = t.infer<typeof MissingEpisode>

export const CatalogTitleDetail = CatalogTitleSummary.extend({
  /** Provider metadata is from an expired cache entry after a provider failure. */
  stale: t.boolean(),
  originalName: t.string().nullable(),
  tagline: t.string().nullable(),
  /** First release or air date, YYYY-MM-DD. */
  releaseDate: t.string().nullable(),
  /** A show's status. Null for movies, and when unknown. */
  status: TitleStatus.nullable(),
  /** A movie's length, or a show's episodes', in minutes. */
  runtimeMinutes: t.number().int().nullable(),
  overview: t.string().nullable(),
  genres: t.array(t.string()),
  rating: t.number().nullable(),
  contentRating: t.string().nullable(),
  backdrop: Artwork.nullable(),
  /** Cast in billing order, then crew, as a library title's. */
  credits: t.array(Credit),
  studios: t.array(t.string()),
  /** Best first, in the language of the library it would go to. */
  trailers: t.array(Trailer),
  seasons: t.array(CatalogSeason),
  defaultScope: ShowScope.nullable(),
  destinations: t.array(CatalogDestination),
  /** External URL in Sonarr or Radarr. Admins only; null for everyone else. */
  remoteUrl: t.string().nullable(),
  /** What kind of connection `remoteUrl` opens, like "Sonarr" or "Radarr". */
  remoteSourceName: t.string().nullable(),
})

export const CatalogPage = t.object({
  items: t.array(CatalogTitleSummary),
  nextPage: t.number().int().nullable(),
  stale: t.boolean(),
})

export const CatalogInput = t.object({
  ref: CatalogRef,
  libraryId: t.uuid().optional(),
})

export const RelatedRailId = t.enum(["collection", "moreLikeThis"])

/**
 * A row of titles related to a catalog title: the other parts of the
 * film series it belongs to, or what TMDB recommends with it. `name` is
 * the series' own name in the page's language; null for "More like
 * this", which each client words itself.
 */
export const RelatedRail = t.object({
  id: RelatedRailId,
  name: t.string().nullable(),
})

export const RelatedRails = t.object({
  rails: t.array(RelatedRail),
  /** The provider's answer is from an expired cache entry. */
  stale: t.boolean(),
})

/**
 * A related title. One in a library the viewer can see brings that
 * library's title, and clients draw it as the library's card.
 */
export const RelatedTitle = CatalogTitleSummary.extend({
  title: TitleSummary.nullable(),
})

export const RelatedPage = t.object({
  items: t.array(RelatedTitle),
  stale: t.boolean(),
})

export const catalogContract = oc.tag("Catalog").router({
  search: get("/catalog/search", "catalog.read")
    .input(
      t.object({
        query: t.string().trim().min(1).max(256, "Use at most 256 characters."),
        kind: TitleKind.optional(),
        libraryId: t.uuid().optional(),
        page: t.number().int().min(1).$default(1),
      }),
    )
    .output(CatalogPage),
  details: post("/catalog/details", "catalog.read")
    .input(CatalogInput)
    .output(CatalogTitleDetail),
  /** The rows of related titles a title's page has, in order. */
  related: post("/catalog/related", "catalog.read")
    .input(CatalogInput)
    .output(RelatedRails),
  /** One row's titles, marked with the viewer's availability. */
  relatedTitles: post("/catalog/related/titles", "catalog.read")
    .input(CatalogInput.extend({ rail: RelatedRailId }))
    .output(RelatedPage),
  missingSeasons: get("/catalog/missing-seasons", "catalog.read")
    .input(t.object({ titleId: t.uuid() }))
    .output(
      t.object({
        ref: CatalogRef,
        stale: t.boolean(),
        seasons: t.array(CatalogSeason),
        partialSeasons: t.array(CatalogSeason),
        /** Missing aired and upcoming episodes for seasons already in the library. */
        missingEpisodes: t.array(MissingEpisode),
        defaultScope: ShowScope,
        destinations: t.array(CatalogDestination),
      }),
    ),
})
