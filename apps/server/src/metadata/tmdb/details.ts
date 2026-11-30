import type { EpisodeOrder } from "@matinee/contracts"
import type { ExternalIds } from "@matinee/db"

import { languageTag } from "../../media/language"
import { cleanContentRatings, pickContentRating } from "../ratings"
import { showStatus } from "../status"
import { isYouTubeId, rankTrailers } from "../trailers"
import {
  type EpisodeDetails,
  isoDate,
  type SeasonDetails,
  text,
  type TitleDetails,
  uniqueNames,
  yearOf,
} from "../types"
import { image, request } from "./client"
import { billed, credit, movieCrew, showCast, showCrew } from "./credits"
import type {
  EpisodeGroupDetail,
  EpisodeGroupList,
  Image,
  Keyword,
  Movie,
  SeasonResult,
  Show,
  Video,
} from "./payloads"

/**
 * TMDB's "anime" keyword, the one Seerr routes anime by. Its genres only
 * say "Animation", which Arcane and Spider-Verse have too.
 */
const ANIME_KEYWORD = 210024

function anime(keywords: Keyword[] | undefined): boolean {
  return (keywords ?? []).some((keyword) => keyword.id === ANIME_KEYWORD)
}

function ids(list: { id?: number }[] | undefined): number[] {
  return (list ?? []).flatMap((entry) => (entry.id ? [entry.id] : []))
}

/**
 * What override rules look at in a title, in one call: its genres, the
 * language it was made in, and its keywords. For a title a library knows
 * from TheTVDB, read by its TMDB id.
 */
export async function titleFacts(kind: "movie" | "show", id: string) {
  if (kind === "movie") {
    const movie = await request<Movie>(`/movie/${encodeURIComponent(id)}`, {
      append_to_response: "keywords",
    })
    return {
      anime: anime(movie.keywords?.keywords),
      genreIds: ids(movie.genres),
      keywordIds: ids(movie.keywords?.keywords),
      originalLanguage: languageTag(movie.original_language ?? ""),
    }
  }
  const show = await request<Show>(`/tv/${encodeURIComponent(id)}`, {
    append_to_response: "keywords",
  })
  return {
    anime: anime(show.keywords?.results),
    genreIds: ids(show.genres),
    keywordIds: ids(show.keywords?.results),
    originalLanguage: languageTag(show.original_language ?? ""),
  }
}

// append_to_response takes at most 20 entries.
const SEASONS_PER_REQUEST = 20

function languageParts(language: string) {
  const [lang = "en", region] = language.split("-")
  return { lang, region: region ?? (lang === "en" ? "US" : lang.toUpperCase()) }
}

/** The logo in the user's language, then English, then any. Never SVG. */
function pickLogo(logos: Image[] | undefined, lang: string): string | null {
  const usable = (logos ?? []).filter((logo) => logo.file_path.endsWith(".png"))
  const logo =
    usable.find((l) => l.iso_639_1 === lang) ??
    usable.find((l) => l.iso_639_1 === "en") ??
    usable[0]
  return image(logo?.file_path, "original")
}

function rating(average?: number, count?: number): number | null {
  return average && count ? Math.round(average * 10) / 10 : null
}

/** Seasons carry no vote count, so any score above zero counts as one. */
function seasonRating(average?: number): number | null {
  return average && average > 0 ? Math.round(average * 10) / 10 : null
}

// In this order: a teaser comes after the trailers in its language.
const VIDEO_TYPES = ["Trailer", "Teaser"]

/** Trailers, then teasers, on YouTube. Official and newer ones first. */
function trailers(videos: Video[] | undefined, language: string) {
  const usable = (videos ?? []).filter(
    (v) =>
      v.site === "YouTube" &&
      VIDEO_TYPES.includes(v.type ?? "") &&
      isYouTubeId(v.key),
  )
  usable.sort(
    (a, b) =>
      VIDEO_TYPES.indexOf(a.type ?? "") - VIDEO_TYPES.indexOf(b.type ?? "") ||
      Number(b.official ?? false) - Number(a.official ?? false) ||
      (b.published_at ?? "").localeCompare(a.published_at ?? ""),
  )
  return rankTrailers(
    usable.map((v) => ({
      key: v.key,
      name: text(v.name),
      language: v.iso_639_1 ? languageTag(v.iso_639_1) : null,
    })),
    language,
  )
}

export async function movieDetails(id: string, language: string) {
  const { lang, region } = languageParts(language)
  const movie = await request<Movie>(`/movie/${encodeURIComponent(id)}`, {
    language,
    append_to_response: "images,release_dates,credits,videos,keywords",
    include_image_language: `${lang},en,null`,
    include_video_language: `${lang},en,null`,
  })
  const rawRatings: Record<string, string> = {}
  for (const entry of movie.release_dates?.results ?? []) {
    const cert = entry.release_dates.find((r) => r.certification.trim())
    if (cert?.certification) rawRatings[entry.iso_3166_1] = cert.certification
  }
  const contentRatings = cleanContentRatings(rawRatings)
  const externalIds: ExternalIds = { tmdb: String(movie.id) }
  if (movie.imdb_id) externalIds.imdb = movie.imdb_id
  return {
    id: String(movie.id),
    name: movie.title,
    originalName: text(movie.original_title),
    originalLanguage: languageTag(movie.original_language ?? ""),
    year: yearOf(movie.release_date),
    overview: text(movie.overview),
    tagline: text(movie.tagline),
    genres: movie.genres?.map((genre) => genre.name) ?? [],
    anime: anime(movie.keywords?.keywords),
    genreIds: ids(movie.genres),
    keywordIds: ids(movie.keywords?.keywords),
    rating: rating(movie.vote_average, movie.vote_count),
    contentRating: pickContentRating(contentRatings, region),
    contentRatings,
    releaseDate: isoDate(movie.release_date),
    // Jellyfin keeps a status only for shows.
    status: null,
    runtimeMinutes: movie.runtime || null,
    externalIds,
    images: {
      poster: image(movie.poster_path, "w780"),
      backdrop: image(movie.backdrop_path, "original"),
      logo: pickLogo(movie.images?.logos, lang),
    },
    studios: uniqueNames(movie.production_companies?.map((c) => c.name) ?? []),
    tmdbCollection: movie.belongs_to_collection
      ? {
          id: movie.belongs_to_collection.id,
          name: movie.belongs_to_collection.name,
          poster: image(movie.belongs_to_collection.poster_path, "w780"),
          backdrop: image(
            movie.belongs_to_collection.backdrop_path,
            "original",
          ),
        }
      : null,
    credits: [
      ...billed(movie.credits?.cast)
        .map((member) => credit(member, "actor", member.character))
        .filter((member) => member !== null),
      ...movieCrew(movie.credits?.crew),
    ],
    trailers: trailers(movie.videos?.results, language),
    seasons: [],
    episodes: [],
  } satisfies TitleDetails
}

/**
 * Each season's episodes, by number, in as few calls as
 * `append_to_response` allows. `language` null asks for none.
 */
async function seasonBatches(
  path: string,
  numbers: number[],
  language: string | null,
): Promise<Map<number, SeasonResult>> {
  const seasons = new Map<number, SeasonResult>()
  for (let i = 0; i < numbers.length; i += SEASONS_PER_REQUEST) {
    const batch = numbers.slice(i, i + SEASONS_PER_REQUEST)
    const data = await request<Record<string, SeasonResult | undefined>>(path, {
      language: language ?? undefined,
      append_to_response: batch.map((n) => `season/${n}`).join(","),
    })
    for (const n of batch) {
      const season = data[`season/${n}`]
      if (season) seasons.set(n, season)
    }
  }
  return seasons
}

/** The show's seasons and their episodes. */
async function showSeasons(path: string, language: string, show: Show) {
  // Episodes come per season. Batch the seasons into as few calls as
  // append_to_response allows.
  const numbers = (show.seasons ?? []).map((season) => season.season_number)
  const seasons: SeasonDetails[] = []
  const episodes: EpisodeDetails[] = []
  for (const [number, season] of await seasonBatches(path, numbers, language)) {
    seasons.push({
      number,
      overview: text(season.overview),
      poster: image(season.poster_path, "w780"),
      rating: seasonRating(season.vote_average),
    })
    for (const episode of season.episodes ?? []) {
      episodes.push({
        season: episode.season_number,
        episode: episode.episode_number,
        name: text(episode.name),
        overview: text(episode.overview),
        airDate: isoDate(episode.air_date),
        runtimeMinutes: episode.runtime || null,
        rating: rating(episode.vote_average, episode.vote_count),
        still: image(episode.still_path, "original"),
      })
    }
  }
  return { seasons, episodes }
}

/** Renumber non-special episodes sequentially into season 1 for absolute order. */
export function toAbsoluteEpisodeDetails(
  episodes: readonly EpisodeDetails[],
): EpisodeDetails[] {
  const specials = episodes.filter((ep) => ep.season === 0)
  const regular = episodes
    .filter((ep) => ep.season > 0)
    .toSorted((a, b) => a.season - b.season || a.episode - b.episode)
    .map((ep, index) => ({ ...ep, season: 1, episode: index + 1 }))
  return [...specials, ...regular]
}

/** Fetch an alternate TMDB episode group (`dvd` = 3, `absolute` = 2) if available. */
async function alternateGroupSeasons(
  path: string,
  language: string,
  order: "dvd" | "absolute",
  aired: { seasons: SeasonDetails[]; episodes: EpisodeDetails[] },
): Promise<{ seasons: SeasonDetails[]; episodes: EpisodeDetails[] } | null> {
  const wantedType = order === "absolute" ? 2 : 3
  try {
    const groups = await request<EpisodeGroupList>(`${path}/episode_groups`, {})
    const match = groups.results?.find((entry) => entry.type === wantedType)
    if (!match) return null
    const detail = await request<EpisodeGroupDetail>(
      `/tv/episode_group/${encodeURIComponent(match.id)}`,
      { language },
    )
    const parts = (detail.groups ?? []).toSorted((a, b) => a.order - b.order)
    if (parts.length === 0) return null

    const airedSeasonByNumber = new Map(
      aired.seasons.map((season) => [season.number, season]),
    )
    const seasons: SeasonDetails[] = []
    const episodes: EpisodeDetails[] = []
    let absoluteIndex = 1

    for (const part of parts) {
      const seasonNumber = order === "absolute" ? 1 : part.order
      if (!seasons.some((s) => s.number === seasonNumber)) {
        const baseSeason = airedSeasonByNumber.get(seasonNumber)
        seasons.push({
          number: seasonNumber,
          overview: baseSeason?.overview ?? null,
          poster: baseSeason?.poster ?? null,
          rating: baseSeason?.rating ?? null,
        })
      }
      const ordered = (part.episodes ?? []).toSorted(
        (a, b) => (a.order ?? a.episode_number) - (b.order ?? b.episode_number),
      )
      ordered.forEach((ep, index) => {
        const epNumber = order === "absolute" ? absoluteIndex++ : index + 1
        episodes.push({
          season: seasonNumber,
          episode: epNumber,
          name: text(ep.name),
          overview: text(ep.overview),
          airDate: isoDate(ep.air_date),
          runtimeMinutes: ep.runtime || null,
          rating: rating(ep.vote_average, ep.vote_count),
          still: image(ep.still_path, "original"),
        })
      })
    }

    // Preserve season 0 specials from aired order when the group omits them.
    if (!seasons.some((s) => s.number === 0)) {
      const specialsSeason = airedSeasonByNumber.get(0)
      if (specialsSeason) seasons.unshift(specialsSeason)
      const specialsEpisodes = aired.episodes.filter((ep) => ep.season === 0)
      if (specialsEpisodes.length > 0) episodes.unshift(...specialsEpisodes)
    }

    return episodes.length > 0 ? { seasons, episodes } : null
  } catch {
    return null
  }
}

export async function showDetails(
  id: string,
  language: string,
  episodeOrder?: EpisodeOrder | null,
) {
  const { lang, region } = languageParts(language)
  const path = `/tv/${encodeURIComponent(id)}`
  const show = await request<Show>(path, {
    language,
    append_to_response:
      "images,content_ratings,external_ids,aggregate_credits,videos,keywords",
    include_image_language: `${lang},en,null`,
    include_video_language: `${lang},en,null`,
  })
  const aired = await showSeasons(path, language, show)
  let { seasons, episodes } = aired
  if (episodeOrder === "dvd" || episodeOrder === "absolute") {
    const alternate = await alternateGroupSeasons(
      path,
      language,
      episodeOrder,
      aired,
    )
    if (alternate) {
      seasons = alternate.seasons
      episodes = alternate.episodes
    } else if (episodeOrder === "absolute") {
      episodes = toAbsoluteEpisodeDetails(aired.episodes)
      seasons = aired.seasons.filter((s) => s.number === 0 || s.number === 1)
    }
  }

  const rawRatings: Record<string, string> = {}
  for (const entry of show.content_ratings?.results ?? []) {
    if (entry.rating.trim()) rawRatings[entry.iso_3166_1] = entry.rating
  }
  const contentRatings = cleanContentRatings(rawRatings)
  const externalIds: ExternalIds = { tmdb: String(show.id) }
  if (show.external_ids?.imdb_id) externalIds.imdb = show.external_ids.imdb_id
  if (show.external_ids?.tvdb_id) {
    externalIds.tvdb = String(show.external_ids.tvdb_id)
  }
  return {
    id: String(show.id),
    name: show.name,
    originalName: text(show.original_name),
    originalLanguage: languageTag(show.original_language ?? ""),
    year: yearOf(show.first_air_date),
    overview: text(show.overview),
    tagline: text(show.tagline),
    genres: show.genres?.map((genre) => genre.name) ?? [],
    anime: anime(show.keywords?.results),
    genreIds: ids(show.genres),
    keywordIds: ids(show.keywords?.results),
    rating: rating(show.vote_average, show.vote_count),
    contentRating: pickContentRating(contentRatings, region),
    contentRatings,
    releaseDate: isoDate(show.first_air_date),
    status: showStatus(show.status),
    runtimeMinutes: show.episode_run_time?.[0] || null,
    externalIds,
    images: {
      poster: image(show.poster_path, "w780"),
      backdrop: image(show.backdrop_path, "original"),
      logo: pickLogo(show.images?.logos, lang),
    },
    studios: uniqueNames(show.production_companies?.map((c) => c.name) ?? []),
    credits: [...showCast(show.aggregate_credits?.cast), ...showCrew(show)],
    trailers: trailers(show.videos?.results, language),
    seasons,
    episodes,
  } satisfies TitleDetails
}

/** Community scores at TMDB for a title known there by `id`. */
export type Scores = {
  rating: number | null
  seasons: { number: number; rating: number | null }[]
  episodes: {
    season: number
    episode: number
    airDate: string | null
    rating: number | null
  }[]
}

/**
 * A title's community score at TMDB, with each season's and each
 * episode's. Language doesn't matter for scores, so none is asked for.
 */
export async function titleScores(
  kind: "movie" | "show",
  id: string,
): Promise<Scores> {
  if (kind === "movie") {
    const movie = await request<Movie>(`/movie/${encodeURIComponent(id)}`, {})
    return {
      rating: rating(movie.vote_average, movie.vote_count),
      seasons: [],
      episodes: [],
    }
  }
  const path = `/tv/${encodeURIComponent(id)}`
  const show = await request<Show>(path, {})
  const numbers = (show.seasons ?? []).map((season) => season.season_number)
  const seasons: Scores["seasons"] = []
  const episodes: Scores["episodes"] = []
  for (const [number, season] of await seasonBatches(path, numbers, null)) {
    seasons.push({ number, rating: seasonRating(season.vote_average) })
    for (const episode of season.episodes ?? []) {
      episodes.push({
        season: episode.season_number,
        episode: episode.episode_number,
        airDate: isoDate(episode.air_date),
        rating: rating(episode.vote_average, episode.vote_count),
      })
    }
  }
  return {
    rating: rating(show.vote_average, show.vote_count),
    seasons,
    episodes,
  }
}
