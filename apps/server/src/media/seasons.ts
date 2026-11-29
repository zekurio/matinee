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
import { itemKeySql } from "./versions"

/**
 * Seasons are labelled by number. Provider names disagree with each other
 * (the show's title, "Season 1", the original language) and read badly as
 * a row of chips.
 */
function seasonName(number: number | null): string {
  if (number === null) return "Other files"
  return number === 0 ? "Specials" : `Season ${number}`
}

// An episode's versions count once, watched when any of them is. Extras
// don't count, and a season of only extras isn't listed.
// Seasons are a show's, so no file is a movie's.
const item = itemKeySql(mediaItem, sql`false`)

// Prepared once, for every show on Home and every title page.
// ACCESS: Counts are keyed by the visible titles supplied to seasonsByTitle.
const seasonCounts = db
  .select({
    titleId: mediaItem.titleId,
    number: mediaItem.seasonNumber,
    n: sql<number>`count(distinct ${item})`.mapWith(Number),
    watched:
      sql<number>`count(distinct ${item}) filter (where ${watchProgress.completed})`.mapWith(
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
      eq(watchProgress.userId, arg("userId")),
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
  .where(
    and(
      anyOf(mediaItem.titleId, arg("ids"), "uuid"),
      eq(mediaItem.extra, false),
    ),
  )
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
      eq(favoriteSeason.userId, arg("userId")),
      anyOf(favoriteSeason.titleId, arg("ids"), "uuid"),
    ),
  )
  .prepare("liked_seasons")

/**
 * The seasons each title has items in, in order, with how many items they
 * hold, how many of those the user finished, and when they aired. Files
 * without a season number come last, as one season. Extras are in none.
 */
export async function seasonsByTitle(
  titleIds: string[],
  userId: string,
): Promise<Map<string, Season[]>> {
  const bySeason = new Map<string, Season[]>()
  if (titleIds.length === 0) return bySeason
  const [counts, meta, liked] = await Promise.all([
    seasonCounts.execute({ userId, ids: titleIds }),
    seasonRows.execute({ ids: titleIds }),
    likedSeasons.execute({ userId, ids: titleIds }),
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
    })
    bySeason.set(c.titleId, seasons)
  }
  return bySeason
}
