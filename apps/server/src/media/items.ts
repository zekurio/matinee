import type { MediaItem, TitleSummary } from "@matinee/contracts"
import {
  episode,
  type EpisodeRow,
  favorite,
  favoriteItem,
  mediaItem,
  type MediaItemRow,
  playbackSession,
  title,
  type TitleRow,
  user,
  watchProgress,
  type WatchProgressRow,
} from "@matinee/db"
import {
  and,
  asc,
  desc,
  eq,
  isNull,
  max,
  type Placeholder,
  type SQL,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import { anyOf, arg, db } from "../db"
import { placeholders, type Placeholders, toArtwork } from "./artwork"
import { displayProbe } from "./display-probe"
import { mimeType } from "./mime"
import { furthestWatched } from "./next-up"
import { itemLabel } from "./title"
import { groupItems, inVersionOrder, itemKeySql, pickVersion } from "./versions"

// How many folders deep a file sits in its library.
const depth = sql`length(${mediaItem.relativePath}) - length(replace(${mediaItem.relativePath}, '/', ''))`

/**
 * Files in episode order: season, episode, then files directly in the
 * title's folder before those in subfolders (a movie before its extras),
 * then path.
 */
export const episodeOrder = [
  sql`${mediaItem.seasonNumber} asc nulls last`,
  sql`${mediaItem.episodeNumber} asc nulls last`,
  sql`${depth} asc`,
  asc(mediaItem.relativePath),
]

/**
 * `episodeOrder` backwards. Files marked watched together share a time, and
 * this makes the last of them the latest.
 */
export const reverseEpisodeOrder = [
  sql`${mediaItem.seasonNumber} desc nulls first`,
  sql`${mediaItem.episodeNumber} desc nulls first`,
  sql`${depth} desc`,
  desc(mediaItem.relativePath),
]

/**
 * A title's files in one season. Undefined keeps every season; null picks
 * the files without a season number.
 */
export function inSeason(season: number | null | undefined): SQL | undefined {
  if (season === undefined) return undefined
  return season === null
    ? isNull(mediaItem.seasonNumber)
    : eq(mediaItem.seasonNumber, season)
}

/** A file that isn't a special, which season 0 holds. */
export const notSpecial = sql`${mediaItem.seasonNumber} is distinct from 0`

/**
 * The files a viewer's lists show: all of them, or for an account that
 * hides specials, all but season 0's. For a prepared query, see
 * {@link shownFilesArg}.
 */
export function shownFiles(viewer: { showSpecials: boolean }): SQL | undefined {
  return viewer.showSpecials ? undefined : notSpecial
}

/** {@link shownFiles} for a prepared query, with `specials` its argument. */
export const shownFilesArg = sql`(${arg("specials")}::boolean or ${notSpecial})`

/** The artwork ids a title's summary shows. */
export function titleArtwork(row: TitleRow): (string | null)[] {
  return [row.posterId, row.backdropId, row.logoId]
}

/**
 * What a summary shows of the signed-in user's own state. `unwatched`
 * counts for a movie too; {@link toSummary} sends it for shows.
 */
type ViewerState = Pick<TitleSummary, "favorite" | "watched"> & {
  unwatched: number
  items: number
}

/** {@link ViewerState} by title id, from {@link viewerStates}. */
export type ViewerStates = ReadonlyMap<string, ViewerState>

const NO_STATE: ViewerState = {
  favorite: false,
  watched: false,
  unwatched: 0,
  items: 0,
}

// Prepared once: building these from drizzle's pieces on every call cost
// more than running them.
const likedTitles = db
  .select({ id: favorite.titleId })
  .from(favorite)
  .where(
    and(
      eq(favorite.userId, arg("userId")),
      anyOf(favorite.titleId, arg("ids"), "uuid"),
    ),
  )
  .prepare("liked_titles")

/** The account `userId` names hides specials. */
function hidesSpecials(userId: string | Placeholder): SQL {
  return sql`exists (select 1 from ${user} where ${user.id} = ${userId} and not ${user.showSpecials})`
}

/**
 * Whether the user watched the title `titleId` names, as
 * `TitleSummary.watched` says: every item of it, where an item is watched
 * when any of its versions is, and extras don't count. For an account
 * that hides specials, a show is watched without them, unless it has
 * nothing else. A title with nothing but extras is never watched. The
 * lists' watched filter; summaries count the same way in the query
 * behind {@link viewerStates}, which also counts what's left.
 */
export function titleWatched(
  titleId: SQL | typeof title.id,
  userId: string | Placeholder,
): SQL<boolean> {
  const watched = sql`coalesce((
    select coalesce(
      bool_and(items.done) filter (where not ${hidesSpecials(userId)} or items.shown),
      bool_and(items.done)
    )
    from (
      select
        bool_or(coalesce(${watchProgress.completed}, false)) as done,
        bool_and(${notSpecial}) as shown
      from ${mediaItem}
      left join ${watchProgress}
        on ${watchProgress.mediaItemId} = ${mediaItem.id}
        and ${watchProgress.userId} = ${userId}
      where ${mediaItem.titleId} = ${titleId} and not ${mediaItem.extra}
      group by ${itemKeySql()}
    ) as items
  ), false)`
  // Nested, since a select from one table drops the table from the
  // columns of its fields, and these name two.
  return sql<boolean>`${watched}`
}

// Another of a title's files, for {@link titleStarted}.
const sibling = alias(mediaItem, "sibling")

/**
 * Whether the user started the title `titleId` names: has progress on any
 * file of it but its extras. For an account that hides specials, those
 * don't count, unless the show has nothing else, as in
 * {@link titleWatched}. The two decide the lists' watched, in progress,
 * and unwatched filters.
 */
export function titleStarted(
  titleId: SQL | typeof title.id,
  userId: string | Placeholder,
): SQL<boolean> {
  const onlySpecials = sql`not exists (
    select 1 from ${mediaItem} ${sibling}
    where ${sibling.titleId} = ${titleId} and not ${sibling.extra}
      and ${sibling.seasonNumber} is distinct from 0
  )`
  const started = sql`exists (
    select 1 from ${mediaItem}
    inner join ${watchProgress}
      on ${watchProgress.mediaItemId} = ${mediaItem.id}
      and ${watchProgress.userId} = ${userId}
    where ${mediaItem.titleId} = ${titleId} and not ${mediaItem.extra}
      and (${notSpecial} or not ${hidesSpecials(userId)} or ${onlySpecials})
  )`
  // Nested, as in titleWatched.
  return sql<boolean>`${started}`
}

// The items of the titles in `ids`, one row each: whether the user
// watched any version, and whether it's out of season 0. Extras aren't
// items.
// ACCESS: The caller supplies ids of visible titles for their own watched state.
const titleItems = db
  .select({
    titleId: sql<string>`${mediaItem.titleId}`.as("title_id"),
    done: sql<boolean>`bool_or(coalesce(${watchProgress.completed}, false))`.as(
      "done",
    ),
    shown: sql<boolean>`bool_and(${notSpecial})`.as("shown"),
  })
  .from(mediaItem)
  .innerJoin(title, eq(title.id, mediaItem.titleId))
  .leftJoin(
    watchProgress,
    and(
      eq(watchProgress.mediaItemId, mediaItem.id),
      eq(watchProgress.userId, arg("userId")),
    ),
  )
  .where(
    and(
      anyOf(mediaItem.titleId, arg("ids"), "uuid"),
      eq(mediaItem.extra, false),
    ),
  )
  .groupBy(
    mediaItem.titleId,
    itemKeySql(mediaItem, sql`${title.kind} = 'movie'`),
  )
  .as("items")

// Whether the user watched each title, how many items it has, and how
// many are left, by the rules of titleWatched, in one pass over the
// titles' files. A title without items has no row.
const hides = hidesSpecials(arg("userId"))
const watchedTitles = db
  .select({
    id: titleItems.titleId,
    watched: sql<boolean>`coalesce(
      bool_and(${titleItems.done}) filter (where not ${hides} or ${titleItems.shown}),
      bool_and(${titleItems.done})
    )`,
    unwatched: sql<number>`(case
      when ${hides} and bool_or(${titleItems.shown})
        then count(*) filter (where not ${titleItems.done} and ${titleItems.shown})
      else count(*) filter (where not ${titleItems.done})
    end)`.mapWith(Number),
    items: sql<number>`(case
      when ${hides} and bool_or(${titleItems.shown})
        then count(*) filter (where ${titleItems.shown})
      else count(*)
    end)`.mapWith(Number),
  })
  .from(titleItems)
  .groupBy(titleItems.titleId)
  .prepare("watched_titles")

const itemProgress = db
  .select()
  .from(watchProgress)
  .where(
    and(
      eq(watchProgress.userId, arg("userId")),
      anyOf(watchProgress.mediaItemId, arg("ids"), "uuid"),
    ),
  )
  .prepare("item_progress")

const likedItems = db
  .select({ id: favoriteItem.mediaItemId })
  .from(favoriteItem)
  .where(
    and(
      eq(favoriteItem.userId, arg("userId")),
      anyOf(favoriteItem.mediaItemId, arg("ids"), "uuid"),
    ),
  )
  .prepare("liked_items")

// ACCESS: Parent titles are keyed by the visible files passed to publicItems.
const titleRows = db
  .select()
  .from(title)
  .where(anyOf(title.id, arg("ids"), "uuid"))
  .prepare("title_rows")

// Three array parameters, however many episodes.
const episodeRows = db
  .select()
  .from(episode)
  .where(
    sql`(${episode.titleId}, ${episode.seasonNumber}, ${episode.episodeNumber}) in (select * from unnest(${arg("titles")}::uuid[], ${arg("seasons")}::int[], ${arg("numbers")}::int[]))`,
  )
  .prepare("episode_rows")

/**
 * Whether the user marked each title as a favorite and watched it, and
 * how many of its items they haven't, in two queries.
 */
export async function viewerStates(
  titleIds: Iterable<string>,
  userId: string,
): Promise<ViewerStates> {
  const ids = [...new Set(titleIds)]
  if (ids.length === 0) return new Map()
  const [liked, counted] = await Promise.all([
    likedTitles.execute({ userId, ids }),
    watchedTitles.execute({ userId, ids }),
  ])
  const favorites = new Set(liked.map((row) => row.id))
  const counts = new Map(counted.map((row) => [row.id, row]))
  return new Map(
    ids.map((id) => {
      const count = counts.get(id)
      return [
        id,
        {
          favorite: favorites.has(id),
          watched: count?.watched ?? false,
          unwatched: count?.unwatched ?? 0,
          items: count?.items ?? 0,
        },
      ]
    }),
  )
}

/**
 * `art` holds the placeholders of the row's {@link titleArtwork}, and
 * `states` the user's state in it.
 */
export function toSummary(
  row: TitleRow,
  art: Placeholders,
  states: ViewerStates,
): TitleSummary {
  const state = states.get(row.id) ?? NO_STATE
  return {
    id: row.id,
    libraryId: row.libraryId,
    kind: row.kind,
    name: row.name,
    year: row.year,
    overview: row.overview,
    images: {
      poster: toArtwork(row.posterId, art),
      backdrop: toArtwork(row.backdropId, art),
      logo: toArtwork(row.logoId, art),
    },
    genres: row.genres,
    rating: row.rating,
    contentRating: row.contentRating,
    runtimeMinutes: row.runtimeMinutes,
    originalLanguage: row.originalLanguage,
    favorite: state.favorite,
    watched: state.watched,
    unwatchedCount: row.kind === "show" ? state.unwatched : null,
    itemCount: state.items,
  }
}

/**
 * Summaries of the rows as the user sees them, in their order, with one
 * placeholder lookup.
 */
export async function toSummaries(
  rows: TitleRow[],
  userId: string,
): Promise<TitleSummary[]> {
  const [art, states] = await Promise.all([
    placeholders(rows.flatMap(titleArtwork)),
    viewerStates(
      rows.map((row) => row.id),
      userId,
    ),
  ])
  return rows.map((row) => toSummary(row, art, states))
}

/** What {@link toItem} looks a file's details up in. */
type ItemDetails = {
  progress: ReadonlyMap<string, WatchProgressRow>
  favorites: ReadonlySet<string>
  titles: ReadonlyMap<string, TitleRow>
  episodes: ReadonlyMap<string, EpisodeRow>
  art: Placeholders
  states: ViewerStates
}

function toItem(row: MediaItemRow, details: ItemDetails): MediaItem {
  const owner = row.titleId ? details.titles.get(row.titleId) : undefined
  const info =
    row.titleId && row.seasonNumber !== null && row.episodeNumber !== null
      ? details.episodes.get(
          episodeKey(row.titleId, row.seasonNumber, row.episodeNumber),
        )
      : undefined
  const progress = details.progress.get(row.id)
  const item = {
    id: row.id,
    libraryId: row.libraryId,
    fileTitle: row.title,
    title: owner ? toSummary(owner, details.art, details.states) : null,
    seasonNumber: row.seasonNumber,
    episodeNumber: row.episodeNumber,
    episode: info
      ? {
          name: info.name,
          overview: info.overview,
          airDate: info.airDate,
          runtimeMinutes: info.runtimeMinutes,
          rating: info.rating,
          still: toArtwork(info.stillId, details.art),
        }
      : null,
    relativePath: row.relativePath,
    extra: row.extra,
    container: row.container,
    mimeType: mimeType(row.container),
    sizeBytes: row.sizeBytes,
    modifiedAt: row.modifiedAt,
    durationSeconds: row.durationSeconds,
    probe: row.probe ? displayProbe(row.probe) : null,
    progress: progress
      ? {
          positionSeconds: progress.positionSeconds,
          completed: progress.completed,
          updatedAt: progress.updatedAt,
        }
      : null,
    favorite: details.favorites.has(row.id),
  }
  return { ...item, label: itemLabel(item, owner?.path) }
}

function episodeKey(titleId: string, season: number, number: number): string {
  return `${titleId}/${season}/${number}`
}

/**
 * Public items with the user's progress and favorites, their titles, and
 * episode details attached.
 */
export async function publicItems(
  rows: MediaItemRow[],
  userId: string,
): Promise<MediaItem[]> {
  if (rows.length === 0) return []
  const itemIds = rows.map((row) => row.id)
  const titleIds = [
    ...new Set(rows.flatMap((row) => (row.titleId ? [row.titleId] : []))),
  ]
  const numbered = rows.filter(
    (row) =>
      row.titleId && row.seasonNumber !== null && row.episodeNumber !== null,
  )
  const [progress, liked, titles, episodes, states] = await Promise.all([
    itemProgress.execute({ userId, ids: itemIds }),
    likedItems.execute({ userId, ids: itemIds }),
    titleIds.length > 0 ? titleRows.execute({ ids: titleIds }) : [],
    numbered.length > 0
      ? episodeRows.execute({
          titles: numbered.map((row) => row.titleId),
          seasons: numbered.map((row) => row.seasonNumber),
          numbers: numbered.map((row) => row.episodeNumber),
        })
      : [],
    viewerStates(titleIds, userId),
  ])
  const art = await placeholders([
    ...titles.flatMap(titleArtwork),
    ...episodes.map((row) => row.stillId),
  ])
  const details: ItemDetails = {
    progress: new Map(progress.map((row) => [row.mediaItemId, row])),
    favorites: new Set(liked.map((row) => row.id)),
    titles: new Map(titles.map((row) => [row.id, row])),
    episodes: new Map(
      episodes.map((row) => [
        episodeKey(row.titleId, row.seasonNumber, row.episodeNumber),
        row,
      ]),
    ),
    art,
    states,
  }
  return rows.map((row) => toItem(row, details))
}

// ACCESS: Files are keyed by the visible title passed to nextItem, or by
// the title of the visible file passed to showFiles.
const titleFiles = db
  .select()
  .from(mediaItem)
  .where(eq(mediaItem.titleId, arg("titleId")))
  .orderBy(...episodeOrder)
  .prepare("title_files")

/**
 * A show's files in the order its episodes play, for the show of a file
 * the viewer sees: they share its title and library.
 */
export function showFiles(titleId: string): Promise<MediaItemRow[]> {
  return titleFiles.execute({ titleId })
}

/**
 * A show's `files` in the order a player steps through them, one file per
 * episode: `item` for its own, else the first version. Extras and hidden
 * specials are left out. `item` itself stays when it's a hidden special,
 * so the file being played can find its neighbours, but not when it's an
 * extra, which plays alone.
 */
export function playedFiles(
  files: readonly MediaItemRow[],
  item: { id: string },
  viewer: { showSpecials: boolean },
): MediaItemRow[] {
  const shown = files.filter(
    (file) =>
      !file.extra &&
      (file.id === item.id || viewer.showSpecials || file.seasonNumber !== 0),
  )
  return groupItems(shown, "show").flatMap((versions) => {
    const pick = versions.find((file) => file.id === item.id) ?? versions[0]
    return pick ? [pick] : []
  })
}

/**
 * The files either side of `item` among its show's `files`, where a
 * player's Previous and Next go. A hidden special doesn't come before or
 * next, though one opened plays. An extra has neither.
 */
export function episodeNeighbours(
  files: readonly MediaItemRow[],
  item: { id: string },
  viewer: { showSpecials: boolean },
) {
  const shown = playedFiles(files, item, viewer)
  const at = shown.findIndex((file) => file.id === item.id)
  if (at < 0) return { previous: undefined, next: undefined }
  return { previous: shown[at - 1], next: shown[at + 1] }
}

// The user's progress in the title, latest first.
// ACCESS: Progress is keyed by the visible title passed to nextItem.
const titleProgress = db
  .select({
    id: watchProgress.mediaItemId,
    completed: watchProgress.completed,
  })
  .from(watchProgress)
  .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
  .where(
    and(
      eq(watchProgress.userId, arg("userId")),
      eq(mediaItem.titleId, arg("titleId")),
    ),
  )
  .orderBy(desc(watchProgress.updatedAt), ...reverseEpisodeOrder)
  .prepare("title_progress")

// When the user last played each file, leaving out marks.
// ACCESS: Plays are keyed by visible files passed to preferredVersion.
const lastPlays = db
  .select({
    id: playbackSession.mediaItemId,
    at: max(playbackSession.updatedAt),
  })
  .from(playbackSession)
  .where(
    and(
      eq(playbackSession.userId, arg("userId")),
      eq(playbackSession.marked, false),
      anyOf(playbackSession.mediaItemId, arg("ids"), "uuid"),
    ),
  )
  .groupBy(playbackSession.mediaItemId)
  .prepare("last_plays")

/**
 * The version of an item to offer the user: the one they played most
 * recently, else the first of `versions`, which are in episode order, or
 * a movie's in version order.
 */
export async function preferredVersion<F extends { id: string }>(
  versions: readonly F[],
  userId: string,
): Promise<F | undefined> {
  if (versions.length < 2) return versions[0]
  const plays = await lastPlays.execute({
    userId,
    ids: versions.map((file) => file.id),
  })
  return pickVersion(
    versions,
    new Map(
      plays.flatMap((p): [string, Date][] =>
        p.id && p.at ? [[p.id, p.at]] : [],
      ),
    ),
  )
}

/**
 * What Play starts in a title: the file in progress, else the first
 * unwatched item after the furthest one watched, as Next Up has it, else
 * the first unwatched, else the first. Specials aren't the furthest unless
 * they're all the user watched; then the furthest of them is. An item is
 * watched when any of its versions is, and of an item to start, the
 * version the user played last.
 */
export async function nextItem(
  row: TitleRow,
  viewer: { id: string; showSpecials: boolean },
): Promise<MediaItem | null> {
  const all = inVersionOrder(
    await titleFiles.execute({ titleId: row.id }),
    row.kind,
  )
  // Extras never come next: a title of nothing but extras has no Play,
  // and its page reaches them through its Extras. Hidden specials don't
  // either, unless they're all the show has.
  const pool = all.filter((file) => !file.extra)
  if (pool.length === 0) return null
  const shown = viewer.showSpecials
    ? pool
    : pool.filter((file) => file.seasonNumber !== 0)
  const files = shown.length > 0 ? shown : pool
  const items = groupItems(files, row.kind)
  if (items.length === 0) return null
  const itemOf = new Map(
    items.flatMap((versions, index) =>
      versions.map((file): [string, number] => [file.id, index]),
    ),
  )
  const userId = viewer.id
  const progress = (
    await titleProgress.execute({ userId, titleId: row.id })
  ).filter((p) => itemOf.has(p.id))
  const latest = progress[0]
  let pick: MediaItemRow | undefined
  if (latest && !latest.completed) {
    pick = files.find((file) => file.id === latest.id)
  } else {
    // Files marked watched by hand can sit ahead of the furthest one, and
    // unwatched ones behind it.
    const watched = new Set(
      progress.flatMap((p) => {
        const index = p.completed ? itemOf.get(p.id) : undefined
        return index === undefined ? [] : [index]
      }),
    )
    const after = furthestWatched(items, watched) ?? -1
    const unwatched = (index: number) => !watched.has(index)
    const indexes = items.map((_, index) => index)
    const next =
      indexes.slice(after + 1).find(unwatched) ?? indexes.find(unwatched) ?? 0
    pick = await preferredVersion(items[next] ?? [], userId)
  }
  if (!pick) return null
  const [item] = await publicItems([pick], userId)
  return item ?? null
}
