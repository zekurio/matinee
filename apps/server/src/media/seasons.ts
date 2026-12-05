import type { Season } from "@matinee/contracts"
import {
  episode,
  favoriteSeason,
  mediaItem,
  season,
  watchProgress,
} from "@matinee/db"
import { and, eq, max, min, sql } from "drizzle-orm"

import { anyOf, arg, db } from "../db"
import { placeholders, toArtwork } from "./artwork"
import { isMainFile, type Watcher } from "./items"

/**
 * Seasons are labelled by number. Provider names disagree with each other
 * (the show's title, "Season 1", the original language) and read badly as
 * a row of chips.
 */
function seasonName(number: number | null): string {
  if (number === null) return "Other files"
  return number === 0 ? "Specials" : `Season ${number}`
}

// An episode within its season: versions of it share its number, and a
// file without one stands alone.
const episodeOf = sql`coalesce(${mediaItem.episodeNumber}::text, ${mediaItem.id}::text)`

// Prepared once, for every show on Home and every title page. Extras
// aren't episodes, and an episode is watched when any version of it is.
// ACCESS: Counts are keyed by the visible titles supplied to seasonsByTitle.
const seasonCounts = db
  .select({
    titleId: mediaItem.titleId,
    number: mediaItem.seasonNumber,
    n: sql<number>`count(distinct ${episodeOf})`.mapWith(Number),
    watched:
      sql<number>`count(distinct ${episodeOf}) filter (where ${watchProgress.completed})`.mapWith(
        Number,
      ),
    firstAired: min(episode.airDate),
    lastAired: max(episode.airDate),
  })
  .from(mediaItem)
  .leftJoin(
    watchProgress,
    and(
      eq(watchProgress.mediaItemId, mediaItem.id),
      eq(watchProgress.profileId, arg("profileId")),
    ),
  )
  // The provider's episodes for the files, for when the season aired.
  .leftJoin(
    episode,
    and(
      eq(episode.titleId, mediaItem.titleId),
      eq(episode.seasonNumber, mediaItem.seasonNumber),
      eq(episode.episodeNumber, mediaItem.episodeNumber),
    ),
  )
  .where(and(anyOf(mediaItem.titleId, arg("ids"), "uuid"), isMainFile))
  .groupBy(mediaItem.titleId, mediaItem.seasonNumber)
  .orderBy(sql`${mediaItem.seasonNumber} asc nulls last`)
  .prepare("season_counts")

const seasonRows = db
  .select()
  .from(season)
  .where(anyOf(season.titleId, arg("ids"), "uuid"))
  .prepare("season_rows")

const likedSeasons = db
  .select({
    titleId: favoriteSeason.titleId,
    number: favoriteSeason.seasonNumber,
  })
  .from(favoriteSeason)
  .where(
    and(
      eq(favoriteSeason.profileId, arg("profileId")),
      anyOf(favoriteSeason.titleId, arg("ids"), "uuid"),
    ),
  )
  .prepare("liked_seasons")

/**
 * The seasons each title has files in, in order, with how many of them the
 * user finished and when they aired. Files without a season number come last, as one season.
 */
export async function seasonsByTitle(
  titleIds: string[],
  watcher: Watcher,
): Promise<Map<string, Season[]>> {
  const bySeason = new Map<string, Season[]>()
  if (titleIds.length === 0) return bySeason
  const profileId = watcher.profile.id
  const [counts, meta, liked] = await Promise.all([
    seasonCounts.execute({ profileId, ids: titleIds }),
    seasonRows.execute({ ids: titleIds }),
    likedSeasons.execute({ profileId, ids: titleIds }),
  ])
  const info = new Map(meta.map((s) => [`${s.titleId}/${s.number}`, s]))
  const favorites = new Set(liked.map((s) => `${s.titleId}/${s.number}`))
  const art = await placeholders(meta.map((s) => s.posterId))
  for (const c of counts) {
    if (!c.titleId) continue
    const known =
      c.number === null ? undefined : info.get(`${c.titleId}/${c.number}`)
    const seasons = bySeason.get(c.titleId) ?? []
    seasons.push({
      number: c.number,
      name: seasonName(c.number),
      overview: known?.overview ?? null,
      poster: toArtwork(known?.posterId ?? null, art),
      rating: known?.rating ?? null,
      itemCount: c.n,
      watchedCount: c.watched,
      firstAired: c.firstAired,
      lastAired: c.lastAired,
      favorite: c.number !== null && favorites.has(`${c.titleId}/${c.number}`),
      lockedFields: known?.lockedFields ?? [],
    })
    bySeason.set(c.titleId, seasons)
  }
  return bySeason
}
