import {
  library,
  type LibraryRow,
  mediaItem,
  type MediaItemRow,
  title,
  type TitleRow,
} from "@matinee/db"
import {
  aliasedTable,
  and,
  eq,
  exists,
  type SQL,
  sql,
  ne,
  not,
} from "drizzle-orm"
import type { PgColumn } from "drizzle-orm/pg-core"

import { anyOf, arg, db, all, either } from "../db"
import { type ResolvedParental, UNRATED_CODES } from "./parental"
import type { Access } from "./policy"

/*
 * The one place that says which libraries, titles, and files a viewer may
 * open. Library access scopes by `libraryId`, and server-enforced parental
 * controls scope `title` (and `mediaItem` via its `titleId`) by content
 * rating, unrated flags, and custom tags. Admins (`all`) have `parental: null`.
 *
 * A query in request code takes one of the `visible*` filters in its
 * `where`. A lookup by id goes through `itemFor`, `titleFor`, or
 * `libraryFor`, which answer null for a row the viewer may not open, the
 * same as for one that doesn't exist, so a guessed id says nothing.
 */

/** Anyone with access: a `Viewer`, or just the access of one. */
export type Seer = { access: Pick<Access, "libraries" | "parental"> }

type LibrarySeer = { access: Pick<Access, "libraries"> }

const parentalTitle = aliasedTable(title, "parental_title")
const UNRATED_LIST = [...UNRATED_CODES]

/**
 * SQL predicate enforcing `parental` on a `title` table reference (`title` or
 * `parentalTitle`). Mirrors `allowsTitleByParental` in `parental.ts` 1-to-1.
 */
function parentalConditions(
  parental: ResolvedParental,
  tbl: typeof title,
): SQL | undefined {
  const parts: SQL[] = []
  const {
    policy,
    ratingCountry,
    allowedMovieRatings,
    allowedShowRatings,
    fallbackMovieRatings,
    fallbackShowRatings,
    blockedTagsLower,
    allowedTagsLower,
    matchesNothing,
  } = parental

  if (matchesNothing) return sql`false`

  if (blockedTagsLower.length > 0) {
    parts.push(
      sql`not exists (select 1 from unnest(${tbl.tags}) as _pt(tag) where lower(trim(_pt.tag)) = any(${sql.param([...blockedTagsLower])}::text[]))`,
    )
  }

  if (allowedTagsLower.length > 0) {
    parts.push(
      sql`exists (select 1 from unnest(${tbl.tags}) as _pt(tag) where lower(trim(_pt.tag)) = any(${sql.param([...allowedTagsLower])}::text[]))`,
    )
  }

  const countryVal = ratingCountry
    ? sql`nullif(trim(${tbl.contentRatings} ->> ${ratingCountry}), '')`
    : null
  const hasCountryRating = countryVal
    ? sql`(${countryVal} is not null and not (upper(${countryVal}) = any(${sql.param(UNRATED_LIST)}::text[])))`
    : sql`false`
  const isUnrated = sql`(${tbl.contentRating} is null or trim(${tbl.contentRating}) = '' or upper(trim(${tbl.contentRating})) = any(${sql.param(UNRATED_LIST)}::text[]))`

  const ratingClause = (
    kind: "movie" | "show",
    blockUnrated: boolean,
    allowedExact: readonly string[] | null,
    allowedFallback: readonly string[] | null,
  ) => {
    if (!blockUnrated && allowedExact === null) return
    if (allowedExact !== null) {
      const exactNorm = allowedExact.map((rating) =>
        rating.trim().toUpperCase(),
      )
      const fallbackNorm = (allowedFallback ?? allowedExact).map((rating) =>
        rating.trim().toUpperCase(),
      )
      const matchesCountry =
        countryVal && exactNorm.length > 0
          ? sql`upper(${countryVal}) = any(${sql.param(exactNorm)}::text[])`
          : sql`false`
      const matchesFallback =
        fallbackNorm.length > 0
          ? sql`upper(trim(${tbl.contentRating})) = any(${sql.param(fallbackNorm)}::text[])`
          : sql`false`
      const fallbackBranch = blockUnrated
        ? all(not(isUnrated), matchesFallback)
        : either(isUnrated, matchesFallback)
      parts.push(
        either(
          ne(tbl.kind, kind),
          all(hasCountryRating, matchesCountry),
          all(not(hasCountryRating), fallbackBranch),
        ),
      )
      return
    }
    if (blockUnrated) {
      parts.push(either(ne(tbl.kind, kind), not(isUnrated)))
    }
  }

  ratingClause(
    "movie",
    policy.blockUnratedMovies,
    allowedMovieRatings,
    fallbackMovieRatings,
  )
  ratingClause(
    "show",
    policy.blockUnratedShows,
    allowedShowRatings,
    fallbackShowRatings,
  )

  return parts.length > 0 ? and(...parts) : undefined
}

/**
 * Rows whose library `column` names are among the viewer's. Undefined for
 * a viewer who opens every library, which `and()` and `where()` skip.
 */
export function inLibraries(
  viewer: LibrarySeer,
  column: PgColumn,
): SQL | undefined {
  const { libraries } = viewer.access
  if (libraries === null) return undefined
  if (libraries.size === 0) return sql`false`
  return anyOf(column, [...libraries], "uuid")
}

export const visibleLibraries = (viewer: LibrarySeer) =>
  inLibraries(viewer, library.id)

export function visibleTitles(viewer: Seer): SQL | undefined {
  const lib = inLibraries(viewer, title.libraryId)
  const parental = viewer.access.parental
  if (!parental) return lib
  return and(lib, parentalConditions(parental, title))
}

export function visibleItems(viewer: Seer): SQL | undefined {
  const lib = inLibraries(viewer, mediaItem.libraryId)
  const parental = viewer.access.parental
  if (!parental) return lib
  const check = parentalConditions(parental, parentalTitle)
  if (!check) return lib
  // ACCESS: Subquery enforces title-level parental controls on media_item reads.
  const allowed = exists(
    db
      .select({ id: parentalTitle.id })
      .from(parentalTitle)
      .where(and(eq(parentalTitle.id, mediaItem.titleId), check)),
  )
  return and(lib, allowed)
}

/**
 * `inLibraries` for a prepared query, which can't change shape between
 * viewers. Execute it with `libraryArgs(viewer)` among its arguments.
 */
export function inLibrariesArg(column: PgColumn): SQL {
  return sql`(${arg("everyLibrary")}::boolean or ${column} = any(${arg("libraries")}::uuid[]))`
}

export function libraryArgs(viewer: LibrarySeer) {
  const { libraries } = viewer.access
  return { everyLibrary: libraries === null, libraries: [...(libraries ?? [])] }
}

export function seesLibrary(viewer: LibrarySeer, libraryId: string): boolean {
  return viewer.access.libraries?.has(libraryId) ?? true
}

/** The file, or null when there is none the viewer may open. */
export async function itemFor(
  viewer: Seer,
  id: string,
): Promise<MediaItemRow | null> {
  const [row] = await db
    .select()
    .from(mediaItem)
    .where(and(eq(mediaItem.id, id), visibleItems(viewer)))
    .limit(1)
  return row ?? null
}

/** The title, or null when there is none the viewer may open. */
export async function titleFor(
  viewer: Seer,
  id: string,
): Promise<TitleRow | null> {
  const [row] = await db
    .select()
    .from(title)
    .where(and(eq(title.id, id), visibleTitles(viewer)))
    .limit(1)
  return row ?? null
}

/** The library, or null when there is none the viewer may open. */
export async function libraryFor(
  viewer: LibrarySeer,
  id: string,
): Promise<LibraryRow | null> {
  if (!seesLibrary(viewer, id)) return null
  const [row] = await db
    .select()
    .from(library)
    .where(eq(library.id, id))
    .limit(1)
  return row ?? null
}
