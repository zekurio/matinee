import {
  type EpisodeLockableField,
  type RefreshMode,
  type SeasonLockableField,
  TITLE_LOCKABLE_FIELDS,
  type TitleImageSlot,
  type TitleLockableField,
} from "@matinee/contracts"
import {
  episode,
  type EpisodeRow,
  season,
  type SeasonRow,
  title,
  type TitleRow,
} from "@matinee/db"
import { and, eq, sql } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"

import type { Tx } from "../auth/users"
import { uploadedArtwork } from "../media/artwork"
import { sortName } from "../media/title"

/** The column of `title` that holds each of its images. */
export const TITLE_IMAGE_COLUMNS = {
  poster: "posterId",
  backdrop: "backdropId",
  logo: "logoId",
} as const satisfies Record<TitleImageSlot, keyof TitleRow>

/** The column of `title` each column-backed lockable field keeps (`credits` lives in its own table). */
export const TITLE_LOCK_COLUMNS = {
  ...TITLE_IMAGE_COLUMNS,
  name: "name",
  sortName: "sortName",
  originalName: "originalName",
  originalLanguage: "originalLanguage",
  year: "year",
  overview: "overview",
  tagline: "tagline",
  genres: "genres",
  rating: "rating",
  contentRating: "contentRating",
  releaseDate: "releaseDate",
  status: "status",
  runtimeMinutes: "runtimeMinutes",
  studios: "studios",
  tags: "tags",
  trailers: "trailers",
  externalIds: "externalIds",
} as const satisfies Record<
  Exclude<TitleLockableField, "credits">,
  keyof TitleRow
>

export const SEASON_IMAGE_COLUMNS = {
  poster: "posterId",
} as const satisfies Record<"poster", keyof SeasonRow>

/** The column of `season` each lockable field keeps. */
export const SEASON_LOCK_COLUMNS = {
  ...SEASON_IMAGE_COLUMNS,
  overview: "overview",
  rating: "rating",
} as const satisfies Record<SeasonLockableField, keyof SeasonRow>

export const EPISODE_IMAGE_COLUMNS = {
  still: "stillId",
} as const satisfies Record<"still", keyof EpisodeRow>

/** The column of `episode` each lockable field keeps. */
export const EPISODE_LOCK_COLUMNS = {
  ...EPISODE_IMAGE_COLUMNS,
  name: "name",
  overview: "overview",
  airDate: "airDate",
  runtimeMinutes: "runtimeMinutes",
  rating: "rating",
} as const satisfies Record<EpisodeLockableField, keyof EpisodeRow>

/**
 * What an admin set by hand on a title and its seasons and episodes, with
 * the values they set. A locked image with a null id was removed on
 * purpose.
 */
export type Choices = {
  title: TitleRow
  /** Seasons read for merging, by number. */
  seasons: Map<number, SeasonRow>
  /** Episodes read for merging, by `episodeKey`. */
  episodes: Map<string, EpisodeRow>
}

export function episodeKey(season: number, episode: number): string {
  return `${season}x${episode}`
}

/**
 * `fresh` with the admin's value for each field `current` locks, and
 * `current`'s locks. Without `current`, `fresh` as it is.
 */
export function keepLocked<
  Field extends string,
  Column extends keyof Row,
  Row extends { lockedFields: Field[] },
>(
  fresh: Row,
  current: Pick<Row, Column | "lockedFields"> | undefined,
  columns: Readonly<Partial<Record<NoInfer<Field>, Column>>>,
): Row {
  if (!current) return fresh
  const kept: Row = { ...fresh, lockedFields: current.lockedFields }
  for (const field of current.lockedFields) {
    const column = columns[field]
    if (column !== undefined) kept[column] = current[column]
  }
  return kept
}

/**
 * Merge a freshly fetched provider row with `current` according to `mode`:
 * - `"unlocked"`: keep locked fields from `current`, replace unlocked fields from `fresh`.
 * - `"missing"`: fill only empty unlocked fields from `fresh`, never overwriting existing values.
 * - `"all"`: unlock every non-uploaded field and replace with `fresh`, retaining locked uploads.
 * - `"images"`: keep all non-image fields from `current` and replace only unlocked image slots.
 */
export function mergeRow<
  Field extends string,
  Column extends keyof Row,
  Row extends { lockedFields: Field[] },
>(options: {
  mode: RefreshMode
  fresh: Row
  current: Pick<Row, Column | "lockedFields"> | undefined
  fields: readonly NoInfer<Field>[]
  columns: Readonly<Partial<Record<NoInfer<Field>, Column>>>
  images: Readonly<Partial<Record<NoInfer<Field>, Column>>>
  uploads?: ReadonlySet<string>
}): Row {
  const { mode, fresh, current, fields, columns, images, uploads } = options
  if (!current) return fresh
  if (mode === "unlocked") return keepLocked(fresh, current, columns)

  if (mode === "all") {
    const keptLocks: Field[] = []
    const merged: Row = { ...fresh, lockedFields: keptLocks }
    if (uploads && uploads.size > 0) {
      for (const field of current.lockedFields) {
        const column = images[field]
        if (column === undefined) continue
        const value = current[column]
        if (
          value !== null &&
          value !== undefined &&
          uploads.has(String(value))
        ) {
          keptLocks.push(field)
          merged[column] = value
        }
      }
    }
    return merged
  }

  const merged: Row = { ...fresh, lockedFields: current.lockedFields }
  if (mode === "images") {
    for (const field of fields) {
      const column = columns[field]
      if (column === undefined) continue
      const isImage = images[field] !== undefined
      if (!isImage || current.lockedFields.includes(field)) {
        merged[column] = current[column]
      }
    }
    return merged
  }

  // mode === "missing": keep locked fields (even if empty) and any existing non-empty value.
  for (const field of fields) {
    const column = columns[field]
    if (column === undefined) continue
    const value = current[column]
    const empty =
      value === null ||
      value === undefined ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
    if (current.lockedFields.includes(field) || !empty) {
      merged[column] = value
    }
  }
  return merged
}

/** The title's columns a lock can keep, with the locks and per-country ratings. */
export type TitleValues = Pick<
  TitleRow,
  | (typeof TITLE_LOCK_COLUMNS)[Exclude<TitleLockableField, "credits">]
  | "contentRatings"
  | "lockedFields"
>

/**
 * Merge freshly fetched title metadata with `current` according to `mode`,
 * keeping locked fields, merging missing `externalIds`, and deriving
 * `sortName` from `name` unless locked or preserved by `mode`.
 */
export function mergeTitle(options: {
  mode: RefreshMode
  fresh: TitleValues
  current: TitleValues
  uploads?: ReadonlySet<string>
}): TitleValues {
  const { mode, fresh, current, uploads } = options
  const merged = mergeRow({
    mode,
    fresh,
    current,
    fields: TITLE_LOCKABLE_FIELDS,
    columns: TITLE_LOCK_COLUMNS,
    images: TITLE_IMAGE_COLUMNS,
    uploads,
  })
  if (mode === "missing" && !current.lockedFields.includes("externalIds")) {
    merged.externalIds = { ...fresh.externalIds, ...current.externalIds }
  }
  if (mode === "images") {
    merged.contentRatings = current.contentRatings
    return merged
  }
  if (mode === "all") {
    merged.contentRatings = fresh.contentRatings
  } else if (current.lockedFields.includes("contentRating")) {
    merged.contentRatings = current.contentRatings
  } else if (mode === "missing") {
    merged.contentRatings = {
      ...fresh.contentRatings,
      ...current.contentRatings,
    }
  } else {
    merged.contentRatings = fresh.contentRatings
  }
  if (mode === "missing") {
    return merged.sortName
      ? merged
      : { ...merged, sortName: sortName(merged.name) }
  }
  return merged.lockedFields.includes("sortName")
    ? merged
    : { ...merged, sortName: sortName(merged.name) }
}

/** Whether a metadata refresh in `mode` should replace the title's credits. */
export function shouldReplaceCredits(
  mode: RefreshMode,
  lockedFields: readonly TitleLockableField[],
  existingCreditCount: number,
): boolean {
  if (mode === "images") return false
  if (mode === "all") return true
  if (lockedFields.includes("credits")) return false
  if (mode === "missing") return existingCreditCount === 0
  return true
}

/**
 * `locked` without the images whose id in `row` isn't one of `uploads`:
 * those the provider gave, and those removed on purpose.
 */
export function withoutProviderImages<
  Field extends string,
  Column extends string,
>(
  locked: readonly Field[],
  row: Readonly<Record<NoInfer<Column>, string | null>>,
  images: Readonly<Partial<Record<Field, Column>>>,
  uploads: ReadonlySet<string>,
): Field[] {
  return locked.filter((field) => {
    const column = images[field]
    if (column === undefined) return true
    const id = row[column]
    return id !== null && uploads.has(id)
  })
}

const hasLocks = (column: AnyPgColumn) => sql`cardinality(${column}) > 0`

/**
 * Lock the title's row and read what an admin set on it, so a refresh can
 * keep it. A change made meanwhile waits for the refresh, since it locks
 * the row too. With `onlyUploads`, as when the title gets another match,
 * the provider's images are dropped, since they show the old one; uploads
 * and the other fields stay. With `allRows`, every existing season and
 * episode row is loaded (for `"missing"` and `"images"` refreshes). Null
 * when the title is gone, as when a scan regrouped its files meanwhile.
 */
export async function readChoices(
  tx: Tx,
  titleId: string,
  options: { onlyUploads: boolean; allRows?: boolean },
): Promise<Choices | null> {
  // ACCESS: Metadata refreshes read every title they were queued for.
  const [row] = await tx
    .select()
    .from(title)
    .where(eq(title.id, titleId))
    .for("update")
  if (!row) return null
  const [seasons, episodes] = await Promise.all([
    tx
      .select()
      .from(season)
      .where(
        options.allRows
          ? eq(season.titleId, titleId)
          : and(eq(season.titleId, titleId), hasLocks(season.lockedFields)),
      ),
    tx
      .select()
      .from(episode)
      .where(
        options.allRows
          ? eq(episode.titleId, titleId)
          : and(eq(episode.titleId, titleId), hasLocks(episode.lockedFields)),
      ),
  ])
  const choices: Choices = {
    title: row,
    seasons: new Map(seasons.map((s) => [s.number, s])),
    episodes: new Map(
      episodes.map((e) => [episodeKey(e.seasonNumber, e.episodeNumber), e]),
    ),
  }
  if (!options.onlyUploads) return choices
  const uploads = await uploadedArtwork([
    row.posterId,
    row.backdropId,
    row.logoId,
    ...seasons.map((s) => s.posterId),
    ...episodes.map((e) => e.stillId),
  ])
  choices.title = {
    ...row,
    lockedFields: withoutProviderImages(
      row.lockedFields,
      row,
      TITLE_IMAGE_COLUMNS,
      uploads,
    ),
  }
  for (const [number, s] of choices.seasons) {
    const lockedFields = withoutProviderImages(
      s.lockedFields,
      s,
      SEASON_IMAGE_COLUMNS,
      uploads,
    )
    if (!options.allRows && lockedFields.length === 0) {
      choices.seasons.delete(number)
    } else {
      choices.seasons.set(number, { ...s, lockedFields })
    }
  }
  for (const [key, e] of choices.episodes) {
    const lockedFields = withoutProviderImages(
      e.lockedFields,
      e,
      EPISODE_IMAGE_COLUMNS,
      uploads,
    )
    if (!options.allRows && lockedFields.length === 0) {
      choices.episodes.delete(key)
    } else {
      choices.episodes.set(key, { ...e, lockedFields })
    }
  }
  return choices
}
