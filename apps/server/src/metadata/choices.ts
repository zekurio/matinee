import type {
  EpisodeLockableField,
  SeasonLockableField,
  TitleImageSlot,
  TitleLockableField,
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

/** The column of `title` that holds each of its images. */
export const TITLE_IMAGE_COLUMNS = {
  poster: "posterId",
  backdrop: "backdropId",
  logo: "logoId",
} as const satisfies Record<TitleImageSlot, keyof TitleRow>

/** The column of `title` each lockable field keeps. */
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
  trailers: "trailers",
} as const satisfies Record<TitleLockableField, keyof TitleRow>

/** The column of `season` each lockable field keeps. */
export const SEASON_LOCK_COLUMNS = {
  poster: "posterId",
  overview: "overview",
  rating: "rating",
} as const satisfies Record<SeasonLockableField, keyof SeasonRow>

/** The column of `episode` each lockable field keeps. */
export const EPISODE_LOCK_COLUMNS = {
  still: "stillId",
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
  /** Seasons with a locked field, by number. */
  seasons: Map<number, SeasonRow>
  /** Episodes with a locked field, by `episodeKey`. */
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
  columns: Readonly<Record<Field, Column>>,
): Row {
  if (!current) return fresh
  const kept: Row = { ...fresh, lockedFields: current.lockedFields }
  for (const field of current.lockedFields) {
    const column = columns[field]
    kept[column] = current[column]
  }
  return kept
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
 * and the other fields stay. Null when the title is gone, as when a scan
 * regrouped its files meanwhile.
 */
export async function readChoices(
  tx: Tx,
  titleId: string,
  options: { onlyUploads: boolean },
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
      .where(and(eq(season.titleId, titleId), hasLocks(season.lockedFields))),
    tx
      .select()
      .from(episode)
      .where(and(eq(episode.titleId, titleId), hasLocks(episode.lockedFields))),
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
      { poster: "posterId" },
      uploads,
    )
    if (lockedFields.length === 0) choices.seasons.delete(number)
    else choices.seasons.set(number, { ...s, lockedFields })
  }
  for (const [key, e] of choices.episodes) {
    const lockedFields = withoutProviderImages(
      e.lockedFields,
      e,
      { still: "stillId" },
      uploads,
    )
    if (lockedFields.length === 0) choices.episodes.delete(key)
    else choices.episodes.set(key, { ...e, lockedFields })
  }
  return choices
}
