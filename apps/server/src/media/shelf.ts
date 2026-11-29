import type { ShelfAdditions, ShelfEntry } from "@matinee/contracts"
import { mediaItem, type MediaItemRow, title } from "@matinee/db"
import { and, asc, desc, eq, max, sql } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import { inLibrariesArg, libraryArgs } from "../access/visible"
import { anyOf, arg, db } from "../db"
import { episodeOrder, publicItems, shownFilesArg } from "./items"
import { seasonsByTitle } from "./seasons"
import { inVersionOrder, itemKeySql } from "./versions"

/** A show's newest episodes, from {@link latestAdditions}. */
type Batch = {
  /** The first file of them in episode order. */
  item: MediaItemRow
  count: number
  /** True when they all share a season, or all lack one. */
  oneSeason: boolean
}

// Prepared once each; Home asks for a shelf per library. The newest
// titles with a file come first, on the title's own order, and only those
// get their items counted: counting a whole library's to show two dozen
// would sort every file in it.
const newestTitles = db
  .select()
  .from(title)
  .where(
    and(
      inLibrariesArg(title.libraryId),
      eq(title.libraryId, arg("libraryId")),
      sql`exists (select 1 from ${mediaItem} where ${mediaItem.titleId} = ${title.id})`,
    ),
  )
  .orderBy(desc(title.addedAt), asc(title.sortName))
  .limit(arg("limit"))
  .prepare("shelf_titles")

// Items, as Season.itemCount counts them. The joined title says which
// files are a movie's.
// ACCESS: Counts are keyed by the visible titles selected by newestTitles.
const itemCounts = db
  .select({
    titleId: mediaItem.titleId,
    n: sql<number>`count(distinct ${itemKeySql(mediaItem, sql`${title.kind} = 'movie'`)}) filter (where not ${mediaItem.extra})`.mapWith(
      Number,
    ),
  })
  .from(mediaItem)
  .innerJoin(title, eq(title.id, mediaItem.titleId))
  .where(anyOf(mediaItem.titleId, arg("ids"), "uuid"))
  .groupBy(mediaItem.titleId)
  .prepare("shelf_item_counts")

// Each title's first file, which is what Play starts. Extras and hidden
// specials go after the rest, so they're first only in a title with
// nothing else.
// ACCESS: First files are keyed by the visible titles selected by newestTitles.
const firstFiles = db
  .selectDistinctOn([mediaItem.titleId])
  .from(mediaItem)
  .where(anyOf(mediaItem.titleId, arg("ids"), "uuid"))
  .orderBy(
    mediaItem.titleId,
    mediaItem.extra,
    sql`not ${shownFilesArg}`,
    ...episodeOrder,
  )
  .prepare("shelf_first_files")

// A movie's versions, of which version order puts one first.
// ACCESS: Versions are keyed by the visible titles selected by newestTitles.
const movieVersions = db
  .select()
  .from(mediaItem)
  .where(
    and(
      anyOf(mediaItem.titleId, arg("ids"), "uuid"),
      eq(mediaItem.extra, false),
    ),
  )
  .prepare("shelf_movie_versions")

/** Each title's first file, a movie's first in version order. */
async function titleFirsts(
  titles: { id: string; kind: string }[],
  specials: boolean,
): Promise<MediaItemRow[]> {
  const ids = titles.map((row) => row.id)
  const movies = titles.flatMap((row) => (row.kind === "movie" ? [row.id] : []))
  const [firsts, versions] = await Promise.all([
    firstFiles.execute({ ids, specials }),
    movies.length > 0 ? movieVersions.execute({ ids: movies }) : [],
  ])
  const byTitle = new Map<string, MediaItemRow[]>()
  for (const file of versions) {
    if (!file.titleId) continue
    const files = byTitle.get(file.titleId)
    if (files) files.push(file)
    else byTitle.set(file.titleId, [file])
  }
  return firsts.map((row) => {
    const files = row.titleId ? byTitle.get(row.titleId) : undefined
    if (!files || files.length < 2) return row
    return inVersionOrder(files, "movie")[0] ?? row
  })
}

// ACCESS: Newest dates are keyed by the visible titles selected by newestTitles.
const newestByTitle = db
  .select({
    titleId: mediaItem.titleId,
    at: max(mediaItem.createdAt).as("newest_at"),
  })
  .from(mediaItem)
  .where(anyOf(mediaItem.titleId, arg("ids"), "uuid"))
  .groupBy(mediaItem.titleId)
  .as("newest")
// latestAdditions asks for shows only, so no file is a movie's.
const episodeKey = itemKeySql(mediaItem, sql`false`)
// No season sorts as -1, below the specials' 0.
const seasonOrNone = sql`coalesce(${mediaItem.seasonNumber}, -1)`
// The episodes whose first file came within a day of the show's newest
// file. One that had a file before got only a new version, and extras
// aren't episodes.
// ACCESS: Joins newestByTitle, keyed by the visible titles from newestTitles.
const freshEpisodes = db.$with("fresh").as(
  db
    .select({
      titleId: mediaItem.titleId,
      // Unique names, since Drizzle doesn't qualify these.
      key: episodeKey.as("fresh_key"),
      season: sql<number>`min(${seasonOrNone})`.as("fresh_season"),
    })
    .from(mediaItem)
    .innerJoin(newestByTitle, eq(newestByTitle.titleId, mediaItem.titleId))
    .where(eq(mediaItem.extra, false))
    .groupBy(mediaItem.titleId, episodeKey, newestByTitle.at)
    .having(
      sql`min(${mediaItem.createdAt}) > ${newestByTitle.at} - interval '1 day'`,
    ),
)
const freshCounts = db.$with("fresh_counts").as(
  db
    .select({
      titleId: freshEpisodes.titleId,
      count: sql<number>`count(*)`.as("fresh_count"),
      oneSeason:
        sql<boolean>`min(${freshEpisodes.season}) = max(${freshEpisodes.season})`.as(
          "one_season",
        ),
    })
    .from(freshEpisodes)
    .groupBy(freshEpisodes.titleId),
)
// ACCESS: Batches join newestByTitle, keyed by the visible titles from newestTitles.
const latestBatches = db
  .with(freshEpisodes, freshCounts)
  .selectDistinctOn([mediaItem.titleId], {
    item: mediaItem,
    count: sql<number>`${freshCounts.count}`.mapWith(Number),
    oneSeason: sql<boolean>`${freshCounts.oneSeason}`,
  })
  .from(mediaItem)
  .innerJoin(
    freshEpisodes,
    and(
      eq(freshEpisodes.titleId, mediaItem.titleId),
      eq(freshEpisodes.key, episodeKey),
    ),
  )
  .innerJoin(freshCounts, eq(freshCounts.titleId, mediaItem.titleId))
  .where(eq(mediaItem.extra, false))
  .orderBy(mediaItem.titleId, ...episodeOrder)
  .prepare("shelf_latest_batches")

/**
 * Each show's episodes whose first file came within a day of its newest
 * file. A day takes in a season downloaded over an evening, and a
 * library's first scan. A show whose newest files are only new versions
 * or extras has none. An episode whose files all went and came back later
 * reads as new: nothing left of the old file says it was here before.
 */
async function latestAdditions(titleIds: string[]): Promise<Batch[]> {
  if (titleIds.length === 0) return []
  return latestBatches.execute({ ids: titleIds })
}

/**
 * The newest titles in a library, each with its first file, and for a
 * show the episodes it got last when those aren't all it has.
 */
export async function shelf(
  libraryId: string,
  limit: number,
  viewer: Viewer,
): Promise<ShelfEntry[]> {
  const userId = viewer.id
  const titles = await newestTitles.execute({
    libraryId,
    limit,
    ...libraryArgs(viewer),
  })
  if (titles.length === 0) return []
  const ids = titles.map((row) => row.id)
  const [counts, firsts, latest] = await Promise.all([
    itemCounts.execute({ ids }),
    titleFirsts(titles, viewer.showSpecials),
    latestAdditions(
      titles.flatMap((row) => (row.kind === "show" ? [row.id] : [])),
    ),
  ])
  const totals = new Map(counts.map((row) => [row.titleId, row.n]))
  // A show whose episodes all came at once is new as a whole.
  const batches = new Map<string, Batch>()
  for (const batch of latest) {
    const id = batch.item.titleId
    if (id && batch.count < (totals.get(id) ?? 0)) batches.set(id, batch)
  }
  const [items, seasons] = await Promise.all([
    publicItems(
      [...firsts, ...[...batches.values()].map((batch) => batch.item)],
      userId,
    ),
    seasonsByTitle(
      [...batches].flatMap(([id, batch]) => (batch.oneSeason ? [id] : [])),
      userId,
    ),
  ])
  const byId = new Map(items.map((item) => [item.id, item]))
  const firstOf = new Map(firsts.map((row) => [row.titleId, row.id]))

  const additions = (id: string): ShelfAdditions | null => {
    const batch = batches.get(id)
    const item = batch && byId.get(batch.item.id)
    if (!batch || !item) return null
    // New specials alone aren't news to someone who hides them.
    if (!viewer.showSpecials && batch.oneSeason && item.seasonNumber === 0)
      return null
    const all = seasons.get(id) ?? []
    // A show's only season is the show, whose page lists the episodes.
    const season =
      batch.oneSeason && all.length > 1
        ? (all.find((s) => s.number === item.seasonNumber) ?? null)
        : null
    return { count: batch.count, item, season }
  }

  return titles.flatMap((row) => {
    const first = firstOf.get(row.id)
    const item = first ? byId.get(first) : undefined
    // The file's title is the row's, summarized already.
    if (!item?.title) return []
    return [
      {
        title: item.title,
        item,
        count: totals.get(row.id) ?? 0,
        addedAt: row.addedAt,
        added: additions(row.id),
      },
    ]
  })
}
