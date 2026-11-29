import type { TitleKind } from "@matinee/contracts"
import { mediaItem, title } from "@matinee/db"
import { and, type Column, eq, type SQL, sql } from "drizzle-orm"

import { compareVersions } from "../library/movie-versions"

/*
 * Versions: files that are the same thing to watch, like a 1080p and a 4K
 * copy of an episode. Watch state is the item's, not the file's: finishing
 * one version finishes the item, and counts count items. A movie's files
 * are all versions of it; a show's files are versions of an episode when
 * they share its season and episode numbers, and a show's file without
 * numbers stands alone. An extra is never a version of anything, and
 * stands alone too.
 */

/** What tells a file's item: the columns of `media_item` it reads. */
export type Placed = {
  id: string
  titleId: string | null
  seasonNumber: number | null
  episodeNumber: number | null
  extra: boolean
}

/**
 * The key of a file's item, the same for all its versions and for no
 * other file. `kind` is the kind of the file's title.
 */
export function itemKey(file: Placed, kind: TitleKind | null): string {
  if (file.extra || file.titleId === null) return file.id
  if (kind === "movie") return file.titleId
  if (file.seasonNumber !== null && file.episodeNumber !== null)
    return `${file.titleId}/${file.seasonNumber}x${file.episodeNumber}`
  return file.id
}

/**
 * `files` grouped into items, each with its versions in the order they
 * came, and the items in the order of their first file.
 */
export function groupItems<F extends Placed>(
  files: readonly F[],
  kind: TitleKind | null,
): F[][] {
  const items = new Map<string, F[]>()
  for (const file of files) {
    const key = itemKey(file, kind)
    const versions = items.get(key)
    if (versions) versions.push(file)
    else items.set(key, [file])
  }
  return [...items.values()]
}

/**
 * A title's `files` with a movie's versions in Jellyfin's order, the file
 * named like the folder first, then by resolution, highest first, then
 * by name. Extras keep their place after them. A show's files, and a
 * movie's lone one, stay as they came.
 */
export function inVersionOrder<
  F extends { relativePath: string; extra: boolean },
>(files: readonly F[], kind: TitleKind | null): F[] {
  if (kind !== "movie") return [...files]
  const versions = files.filter((file) => !file.extra)
  versions.sort((a, b) => compareVersions(a.relativePath, b.relativePath))
  return [...versions, ...files.filter((file) => file.extra)]
}

/**
 * The version to offer of an item: the one the user played most recently,
 * by `playedAt`, else the first of `versions`.
 */
export function pickVersion<F extends { id: string }>(
  versions: readonly F[],
  playedAt: ReadonlyMap<string, Date>,
): F | undefined {
  let pick: F | undefined
  let latest: Date | undefined
  for (const file of versions) {
    const at = playedAt.get(file.id)
    if (at && (!latest || at > latest)) {
      pick = file
      latest = at
    }
  }
  return pick ?? versions[0]
}

/** The file's versions, itself included, as a condition on `media_item`. */
export function versionsOf(file: Placed, kind: TitleKind | null): SQL {
  if (file.extra || file.titleId === null) return eq(mediaItem.id, file.id)
  const main = and(
    eq(mediaItem.titleId, file.titleId),
    eq(mediaItem.extra, false),
  )
  if (kind === "movie") return main ?? sql`false`
  if (file.seasonNumber !== null && file.episodeNumber !== null) {
    return (
      and(
        main,
        eq(mediaItem.seasonNumber, file.seasonNumber),
        eq(mediaItem.episodeNumber, file.episodeNumber),
      ) ?? sql`false`
    )
  }
  return eq(mediaItem.id, file.id)
}

/** `media_item`, or an alias of it. */
type Files = {
  id: Column
  titleId: Column
  seasonNumber: Column
  episodeNumber: Column
  extra: Column
}

/** The file's title is a movie. */
function inMovie(files: Files): SQL {
  return sql`exists (select 1 from ${title} where ${title.id} = ${files.titleId} and ${title.kind} = 'movie')`
}

/**
 * {@link itemKey} in SQL, for counting and grouping items. `movie` says
 * the file's title is a movie; a query that joins the title, or knows its
 * kind, passes it to skip a lookup per file.
 */
export function itemKeySql(
  files: Files = mediaItem,
  movie: SQL = inMovie(files),
): SQL<string> {
  return sql<string>`(case
    when ${files.extra} or ${files.titleId} is null then ${files.id}::text
    when ${movie} then ${files.titleId}::text
    when ${files.seasonNumber} is not null and ${files.episodeNumber} is not null
      then ${files.titleId}::text || '/' || ${files.seasonNumber} || 'x' || ${files.episodeNumber}
    else ${files.id}::text
  end)`
}

/**
 * The file in `version`, an alias of `media_item`, is a version of the
 * one in `files`, or that file itself. For a correlated subquery, which
 * finds versions through the index on title and numbers.
 */
export function sameItem(version: Files, files: Files = mediaItem): SQL {
  return sql`(${version.id} = ${files.id} or (
    not ${version.extra} and not ${files.extra}
    and ${version.titleId} = ${files.titleId}
    and (
      (${version.seasonNumber} = ${files.seasonNumber} and ${version.episodeNumber} = ${files.episodeNumber})
      or ${inMovie(files)}
    )
  ))`
}
