import type { EpisodeOrder } from "@matinee/contracts"

import { languageTag } from "../../media/language"
import { showStatus } from "../status"
import { rankTrailers, youTubeId } from "../trailers"
import {
  type EpisodeDetails,
  isoDate,
  ProviderError,
  type SeasonDetails,
  text,
  type TitleDetails,
  uniqueNames,
  yearOf,
} from "../types"
import { request } from "./client"
import {
  contentRating,
  contentRatingsMap,
  hasLanguage,
  translated,
  tvdbLanguage,
} from "./language"
import { absolute, credits, pickArtwork, remoteIds } from "./mapping"
import type {
  Episode,
  Movie,
  SeasonRecord,
  Series,
  Trailer,
  Translation,
} from "./payloads"
import { artworkType, seriesStudios } from "./reference"

/** TheTVDB's Anime genre. Its Animation genre takes in Arcane as well. */
function anime(genres: { name: string; slug?: string }[] | undefined) {
  return (genres ?? []).some(
    (genre) => (genre.slug ?? genre.name.toLowerCase()) === "anime",
  )
}

/** The YouTube ones, in TVDB's order, as `rankTrailers` orders them. */
function trailers(list: Trailer[] | null | undefined, language: string) {
  return rankTrailers(
    (list ?? []).flatMap((trailer) => {
      const key = youTubeId(trailer.url ?? "")
      if (!key) return []
      return [
        {
          key,
          name: text(trailer.name),
          language: languageTag(trailer.language ?? ""),
        },
      ]
    }),
    language,
  )
}

async function seasonTranslation(
  id: number,
  lang: string,
): Promise<Translation | null> {
  try {
    const res = await request<Translation>(
      `/seasons/${id}/translations/${lang}`,
    )
    return res.data
  } catch (error) {
    // The language lists can name a translation TVDB then can't find.
    if (error instanceof ProviderError && error.status === 404) return null
    throw error
  }
}

/**
 * A season's overview in the user's language, else in English like the
 * show's. The series record carries no season overviews.
 */
async function seasonOverview(season: SeasonRecord, lang: string) {
  for (const language of lang === "eng" ? [lang] : [lang, "eng"]) {
    if (!hasLanguage(season.overviewTranslations, language)) continue
    const overview = text(
      (await seasonTranslation(season.id, language))?.overview,
    )
    if (overview) return overview
  }
  return null
}

/** TVDB v4 season-type slug for a show's `episodeOrder`. */
export function tvdbSeasonType(
  order: EpisodeOrder | null | undefined,
): "default" | "dvd" | "absolute" {
  switch (order) {
    case "dvd":
      return "dvd"
    case "absolute":
      return "absolute"
    case "aired":
    case null:
    case undefined:
      return "default"
  }
}

/**
 * Convert multi-season episodes to season 1 absolute numbering (keeping
 * specials in season 0 intact), used when `"absolute"` order is requested on
 * a series whose provider lacks a dedicated absolute list.
 */
export function normalizeAbsoluteEpisodes(list: readonly Episode[]): Episode[] {
  const regular = list
    .filter((ep) => ep.seasonNumber > 0)
    .toSorted((a, b) => a.seasonNumber - b.seasonNumber || a.number - b.number)
  const specials = list.filter((ep) => ep.seasonNumber === 0)
  const used = new Set<number>()
  let nextNumber = 1
  const mappedRegular = regular.map((ep) => {
    let number =
      ep.absoluteNumber && ep.absoluteNumber > 0 && !used.has(ep.absoluteNumber)
        ? ep.absoluteNumber
        : nextNumber
    while (used.has(number)) number++
    used.add(number)
    nextNumber = Math.max(nextNumber, number + 1)
    return { ...ep, seasonNumber: 1, number }
  })
  return [...specials, ...mappedRegular]
}

/** The seasons matching the requested episode order, falling back to official/default. */
function seriesSeasons(
  series: Series,
  lang: string,
  order: EpisodeOrder | null | undefined,
): Promise<SeasonDetails[]> {
  const all = series.seasons ?? []
  const wantedType =
    order === "dvd"
      ? "dvd"
      : order === "absolute"
        ? "absolute"
        : order === "aired"
          ? "official"
          : null
  const matching = wantedType
    ? all.filter((season) => season.type?.type === wantedType)
    : []
  const chosen =
    matching.length > 0
      ? matching
      : all.filter(
          (season) =>
            season.type?.id === series.defaultSeasonType ||
            season.type?.type === "official",
        )
  return Promise.all(
    chosen
      .filter(
        (season, i, list) =>
          list.findIndex((s) => s.number === season.number) === i,
      )
      .map(async (season) => ({
        number: season.number,
        overview: await seasonOverview(season, lang),
        poster: absolute(season.image),
        // TVDB's score counts favourites; it isn't a rating.
        rating: null,
      })),
  )
}

/** Every episode in the requested order, translated where TVDB can. */
async function episodes(
  id: number,
  lang: string,
  order: EpisodeOrder | null | undefined,
): Promise<Episode[]> {
  const fetchByType = async (seasonType: string, language: string) => {
    const all: Episode[] = []
    for (let page = 0; page < 50; page++) {
      const res = await request<{ episodes?: Episode[] }>(
        `/series/${id}/episodes/${seasonType}/${language}`,
        { page },
      )
      all.push(...(res.data.episodes ?? []))
      if (!res.links?.next) break
    }
    return all
  }

  let seasonType: string = tvdbSeasonType(order)
  let fellBack = false
  let list: Episode[]
  try {
    list = await fetchByType(seasonType, lang)
  } catch (error) {
    if (
      seasonType !== "default" &&
      error instanceof ProviderError &&
      error.status === 404
    ) {
      seasonType = "default"
      fellBack = true
      list = await fetchByType("default", lang)
    } else {
      throw error
    }
  }
  if (seasonType !== "default" && list.length === 0) {
    seasonType = "default"
    fellBack = true
    list = await fetchByType("default", lang)
  }

  // Untranslated episodes come back nameless. Fill them in from English.
  if (lang !== "eng" && list.some((episode) => !episode.name)) {
    const english = new Map(
      (await fetchByType(seasonType, "eng")).map((e) => [
        `${e.seasonNumber}x${e.number}`,
        e,
      ]),
    )
    for (const episode of list) {
      const fallback = english.get(`${episode.seasonNumber}x${episode.number}`)
      episode.name ||= fallback?.name ?? null
      episode.overview ||= fallback?.overview ?? null
    }
  }
  if (
    order === "absolute" &&
    (fellBack || list.some((episode) => episode.seasonNumber > 1))
  ) {
    return normalizeAbsoluteEpisodes(list)
  }
  return list
}

export async function seriesDetails(
  id: string,
  language: string,
  episodeOrder?: EpisodeOrder | null,
) {
  const lang = tvdbLanguage(language)
  const { data: series } = await request<Series>(
    `/series/${encodeURIComponent(id)}/extended`,
    { meta: "translations" },
  )
  const [poster, background, logo, list, studios] = await Promise.all([
    artworkType("series", "poster"),
    artworkType("series", "background"),
    artworkType("series", "clearlogo"),
    episodes(series.id, lang, episodeOrder),
    seriesStudios(series.companies),
  ])
  const names = translated(series.translations, lang)
  const name = names.name ?? series.name
  const seasons = await seriesSeasons(series, lang, episodeOrder)
  return {
    id: String(series.id),
    name,
    originalName: series.name !== name ? series.name : null,
    originalLanguage: languageTag(series.originalLanguage ?? ""),
    year: Number(series.year) || yearOf(series.firstAired),
    overview: names.overview ?? text(series.overview),
    tagline: null,
    genres: series.genres?.map((genre) => genre.name) ?? [],
    anime: anime(series.genres),
    // TVDB's score counts favourites; it isn't a rating.
    rating: null,
    contentRating: contentRating(series.contentRatings, language),
    contentRatings: contentRatingsMap(series.contentRatings),
    releaseDate: isoDate(series.firstAired),
    status: showStatus(series.status?.name),
    runtimeMinutes: series.averageRuntime || null,
    externalIds: remoteIds(series.id, series.remoteIds),
    images: {
      poster:
        pickArtwork(series.artworks, poster, lang) ?? absolute(series.image),
      backdrop: pickArtwork(series.artworks, background, lang, true),
      logo: pickArtwork(series.artworks, logo, lang),
    },
    studios,
    credits: credits(series.characters),
    trailers: trailers(series.trailers, language),
    seasons,
    episodes: list.map((episode): EpisodeDetails => ({
      season: episode.seasonNumber,
      episode: episode.number,
      name: text(episode.name),
      overview: text(episode.overview),
      airDate: isoDate(episode.aired),
      runtimeMinutes: episode.runtime || null,
      // TVDB's score counts favourites; it isn't a rating.
      rating: null,
      still: absolute(episode.image),
    })),
  } satisfies TitleDetails
}

export async function movieDetails(id: string, language: string) {
  const lang = tvdbLanguage(language)
  const { data: movie } = await request<Movie>(
    `/movies/${encodeURIComponent(id)}/extended`,
    { meta: "translations" },
  )
  const [poster, background, logo] = await Promise.all([
    artworkType("movie", "poster"),
    artworkType("movie", "background"),
    artworkType("movie", "clearlogo"),
  ])
  const names = translated(movie.translations, lang)
  const name = names.name ?? movie.name
  const tagline = movie.translations?.nameTranslations?.find(
    (t) => t.language === lang,
  )?.tagline
  return {
    id: String(movie.id),
    name,
    originalName: movie.name !== name ? movie.name : null,
    originalLanguage: languageTag(movie.originalLanguage ?? ""),
    year: Number(movie.year) || yearOf(movie.first_release?.date),
    overview: names.overview,
    tagline: text(tagline),
    genres: movie.genres?.map((genre) => genre.name) ?? [],
    anime: anime(movie.genres),
    rating: null,
    contentRating: contentRating(movie.contentRatings, language),
    contentRatings: contentRatingsMap(movie.contentRatings),
    releaseDate: isoDate(movie.first_release?.date),
    // Jellyfin keeps a status only for shows.
    status: null,
    runtimeMinutes: movie.runtime || null,
    externalIds: remoteIds(movie.id, movie.remoteIds),
    images: {
      poster:
        pickArtwork(movie.artworks, poster, lang) ?? absolute(movie.image),
      backdrop: pickArtwork(movie.artworks, background, lang, true),
      logo: pickArtwork(movie.artworks, logo, lang),
    },
    studios: uniqueNames(
      (movie.companies?.studio?.length
        ? movie.companies.studio
        : (movie.companies?.production ?? [])
      ).map((c) => c.name),
    ),
    credits: credits(movie.characters),
    trailers: trailers(movie.trailers, language),
    seasons: [],
    episodes: [],
  } satisfies TitleDetails
}
