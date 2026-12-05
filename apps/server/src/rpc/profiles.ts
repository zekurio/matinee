import type {
  Favorite,
  Favorites,
  FavoriteSeason,
  MediaItem,
  TitleKind,
  TitleSummary,
} from "@matinee/contracts"
import {
  favorite,
  favoriteItem,
  favoriteSeason,
  mediaItem,
  title,
  user,
  type UserRow,
} from "@matinee/db"
import { and, desc, eq } from "drizzle-orm"

import { can, type Viewer } from "../access/viewer"
import {
  itemFor,
  titleFor,
  visibleItems,
  visibleTitles,
} from "../access/visible"
import { primaryProfileOf } from "../auth/profiles"
import { profileUser } from "../auth/session"
import { db, isDistinctFrom, lower } from "../db"
import { ShownError } from "../errors"
import { publicItems, toSummaries } from "../media/items"
import { seasonsByTitle } from "../media/seasons"
import { queueRecommendations } from "../recommendations/compute"
import { exportWatchHistory, importWatchHistory } from "../stats/portability"
import { recentlyWatched, watchStats } from "../stats/queries"
import { authed, badRequest, notFound } from "./base"

// How many favorites of every kind together a profile shows.
const PROFILE_FAVORITES = 40

async function findUser(username: string): Promise<UserRow> {
  const [row] = await db
    .select()
    .from(user)
    .where(eq(lower(user.username), lower(username)))
  if (!row) throw notFound("Nobody on this server has that username.")
  return row
}

/**
 * The viewing profile a user page shows: the viewer's own when it is
 * their account, else the account's primary profile. Other profiles of
 * an account stay private to it.
 */
async function shownProfileId(row: UserRow, viewer: Viewer): Promise<string> {
  if (row.id === viewer.id) return viewer.profile.id
  return (await primaryProfileOf(row.id)).id
}

/** A favorite with when it was marked, for putting kinds in one order. */
type Marked<T> = { at: Date; value: T }

/**
 * The owner's favorite titles, newest first, as the viewer sees them:
 * movies and shows, or only the kind given.
 */
async function favoriteTitles(
  ownerId: string,
  viewer: Viewer,
  limit: number,
  kind?: TitleKind,
): Promise<Marked<TitleSummary>[]> {
  const rows = await db
    .select({ row: title, at: favorite.createdAt })
    .from(favorite)
    .innerJoin(title, eq(title.id, favorite.titleId))
    .where(
      and(
        visibleTitles(viewer),
        eq(favorite.profileId, ownerId),
        kind ? eq(title.kind, kind) : undefined,
      ),
    )
    .orderBy(desc(favorite.createdAt))
    .limit(limit)
  const summaries = await toSummaries(
    rows.map((entry) => entry.row),
    viewer,
  )
  return summaries.map((value, i) => ({
    at: rows[i]?.at ?? new Date(0),
    value,
  }))
}

/**
 * The owner's favorite seasons, newest first, as the viewer sees them. A
 * season whose files are all gone drops out.
 */
async function favoriteSeasons(
  ownerId: string,
  viewer: Viewer,
  limit: number,
): Promise<Marked<FavoriteSeason>[]> {
  const rows = await db
    .select({
      row: title,
      number: favoriteSeason.seasonNumber,
      at: favoriteSeason.createdAt,
    })
    .from(favoriteSeason)
    .innerJoin(title, eq(title.id, favoriteSeason.titleId))
    .where(
      and(
        visibleTitles(viewer),
        eq(favoriteSeason.profileId, ownerId),
        eq(title.kind, "show"),
      ),
    )
    .orderBy(desc(favoriteSeason.createdAt))
    .limit(limit)
  const shows = [...new Map(rows.map((entry) => [entry.row.id, entry.row]))]
  const [summaries, seasons] = await Promise.all([
    toSummaries(
      shows.map(([, row]) => row),
      viewer,
    ),
    seasonsByTitle(
      shows.map(([id]) => id),
      viewer,
    ),
  ])
  const byId = new Map(summaries.map((summary) => [summary.id, summary]))
  return rows.flatMap((entry) => {
    const show = byId.get(entry.row.id)
    const season = seasons
      .get(entry.row.id)
      ?.find((candidate) => candidate.number === entry.number)
    if (!show || !season) return []
    return [{ at: entry.at, value: { title: show, season } }]
  })
}

/**
 * The owner's favorite episodes, newest first, as the viewer sees them. A
 * movie is a favorite through its title, so a movie's file stays out.
 */
async function favoriteEpisodes(
  ownerId: string,
  viewer: Viewer,
  limit: number,
): Promise<Marked<MediaItem>[]> {
  const rows = await db
    .select({ row: mediaItem, at: favoriteItem.createdAt })
    .from(favoriteItem)
    .innerJoin(mediaItem, eq(mediaItem.id, favoriteItem.mediaItemId))
    .leftJoin(title, eq(title.id, mediaItem.titleId))
    .where(
      and(
        visibleItems(viewer),
        eq(favoriteItem.profileId, ownerId),
        isDistinctFrom(title.kind, "movie"),
      ),
    )
    .orderBy(desc(favoriteItem.createdAt))
    .limit(limit)
  const items = await publicItems(
    rows.map((entry) => entry.row),
    viewer,
  )
  return items.map((value, i) => ({ at: rows[i]?.at ?? new Date(0), value }))
}

const values = <T>(marked: Marked<T>[]): T[] => marked.map((m) => m.value)

/** The owner's favorites by kind, up to `limit` of each. */
async function favoritesByKind(
  ownerId: string,
  viewer: Viewer,
  limit: number,
): Promise<Favorites> {
  const [shows, seasons, episodes, movies] = await Promise.all([
    favoriteTitles(ownerId, viewer, limit, "show"),
    favoriteSeasons(ownerId, viewer, limit),
    favoriteEpisodes(ownerId, viewer, limit),
    favoriteTitles(ownerId, viewer, limit, "movie"),
  ])
  return {
    shows: values(shows),
    seasons: values(seasons),
    episodes: values(episodes),
    movies: values(movies),
  }
}

/** The owner's latest favorites of every kind together, newest first. */
async function latestFavorites(
  ownerId: string,
  viewer: Viewer,
  limit: number,
): Promise<Favorite[]> {
  const [titles, seasons, episodes] = await Promise.all([
    favoriteTitles(ownerId, viewer, limit),
    favoriteSeasons(ownerId, viewer, limit),
    favoriteEpisodes(ownerId, viewer, limit),
  ])
  const all = [
    ...titles.map(({ at, value }): Marked<Favorite> => ({
      at,
      value: { kind: value.kind, title: value },
    })),
    ...seasons.map(({ at, value }): Marked<Favorite> => ({
      at,
      value: { kind: "showSeason", ...value },
    })),
    ...episodes.map(({ at, value }): Marked<Favorite> => ({
      at,
      value: { kind: "episode", item: value },
    })),
  ]
  return values(
    all.toSorted((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit),
  )
}

export const favorites = {
  set: authed.favorites.set.handler(async ({ context, input }) => {
    const row = await titleFor(context.user, input.titleId)
    if (!row) {
      throw notFound("This title isn't in any library. Reload the page.")
    }
    if (!input.favorite) {
      await db
        .delete(favorite)
        .where(
          and(
            eq(favorite.profileId, context.user.profile.id),
            eq(favorite.titleId, input.titleId),
          ),
        )
      queueRecommendations(context.user.profile.id)
      return
    }
    await db
      .insert(favorite)
      .values({ profileId: context.user.profile.id, titleId: row.id })
      .onConflictDoNothing()
    queueRecommendations(context.user.profile.id)
  }),

  setSeason: authed.favorites.setSeason.handler(async ({ context, input }) => {
    const row = await titleFor(context.user, input.titleId)
    if (!row) {
      throw notFound("This title isn't in any library. Reload the page.")
    }
    if (!input.favorite) {
      await db
        .delete(favoriteSeason)
        .where(
          and(
            eq(favoriteSeason.profileId, context.user.profile.id),
            eq(favoriteSeason.titleId, row.id),
            eq(favoriteSeason.seasonNumber, input.season),
          ),
        )
      queueRecommendations(context.user.profile.id)
      return
    }
    if (row.kind !== "show") throw badRequest("Only a show has seasons.")
    // ACCESS: Files of the visible title found above.
    const [file] = await db
      .select({ id: mediaItem.id })
      .from(mediaItem)
      .where(
        and(
          eq(mediaItem.titleId, row.id),
          eq(mediaItem.seasonNumber, input.season),
        ),
      )
      .limit(1)
    if (!file) {
      throw notFound("This season has no files anymore. Reload the page.")
    }
    await db
      .insert(favoriteSeason)
      .values({
        profileId: context.user.profile.id,
        titleId: row.id,
        seasonNumber: input.season,
      })
      .onConflictDoNothing()
    queueRecommendations(context.user.profile.id)
  }),

  setItem: authed.favorites.setItem.handler(async ({ context, input }) => {
    const row = await itemFor(context.user, input.itemId)
    if (!row) {
      throw notFound("This file isn't in any library. Reload the page.")
    }
    if (!input.favorite) {
      await db
        .delete(favoriteItem)
        .where(
          and(
            eq(favoriteItem.profileId, context.user.profile.id),
            eq(favoriteItem.mediaItemId, input.itemId),
          ),
        )
      queueRecommendations(context.user.profile.id)
      return
    }
    await db
      .insert(favoriteItem)
      .values({ profileId: context.user.profile.id, mediaItemId: row.id })
      .onConflictDoNothing()
    queueRecommendations(context.user.profile.id)
  }),
}

export const profiles = {
  get: authed.profiles.get.handler(async ({ context, input }) => {
    const row = await findUser(input.username)
    const self = row.id === context.user.id
    const showFavorites = self || row.shareFavorites
    const showStats =
      self || row.shareStats || can(context.user, "serverStats.read")
    const [primary, owner] = await Promise.all([
      primaryProfileOf(row.id),
      shownProfileId(row, context.user),
    ])
    const [shownFavorites, recent] = await Promise.all([
      showFavorites
        ? latestFavorites(owner, context.user, PROFILE_FAVORITES)
        : null,
      showStats ? recentlyWatched(owner, context.user) : null,
    ])
    return {
      user: profileUser(row, primary),
      self,
      sharing: { favorites: row.shareFavorites, stats: row.shareStats },
      favorites: shownFavorites,
      recent,
    }
  }),

  stats: authed.profiles.stats.handler(async ({ context, input }) => {
    const row = await findUser(input.username)
    const allowed =
      row.id === context.user.id ||
      row.shareStats ||
      can(context.user, "serverStats.read")
    if (!allowed) return null
    return watchStats(
      input,
      await shownProfileId(row, context.user),
      context.user,
    )
  }),

  recent: authed.profiles.recent.handler(async ({ context, input }) => {
    const row = await findUser(input.username)
    const allowed =
      row.id === context.user.id ||
      row.shareStats ||
      can(context.user, "serverStats.read")
    if (!allowed) return null
    return recentlyWatched(
      await shownProfileId(row, context.user),
      context.user,
      input.limit,
    )
  }),

  favorites: authed.profiles.favorites.handler(async ({ context, input }) => {
    const row = await findUser(input.username)
    if (row.id !== context.user.id && !row.shareFavorites) return null
    return favoritesByKind(
      await shownProfileId(row, context.user),
      context.user,
      input.limit,
    )
  }),

  exportHistory: authed.profiles.exportHistory.handler(({ context, input }) =>
    exportWatchHistory(context.user, input.format),
  ),

  importHistory: authed.profiles.importHistory.handler(
    async ({ context, input }) => {
      try {
        return await importWatchHistory(context.user, input.data, input.format)
      } catch (cause) {
        if (cause instanceof ShownError) throw badRequest(cause.message)
        throw cause
      }
    },
  ),
}
