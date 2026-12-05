import { dirname } from "node:path"

import type { MediaItem, TitleSummary } from "@matinee/contracts"
import {
  episode,
  type EpisodeRow,
  favorite,
  favoriteItem,
  mediaItem,
  type MediaItemRow,
  title,
  type TitleRow,
  profile,
  watchProgress,
  type WatchProgressRow,
} from "@matinee/db"
import {
  and,
  asc,
  desc,
  eq,
  isNull,
  type SQL,
  sql,
  exists,
  not,
} from "drizzle-orm"

import { anyOf, arg, db, nullsFirst, nullsLast } from "../db"
import { placeholders, type Placeholders, toArtwork } from "./artwork"
import { displayProbe } from "./display-probe"
import { mimeType } from "./mime"
import { isMidRewatch, playbackRules } from "./playback-rules"
import { itemLabel } from "./title"

// How many folders deep a file sits in its library.
const depth = sql`length(${mediaItem.relativePath}) - length(replace(${mediaItem.relativePath}, '/', ''))`

// These three write their values into the SQL on purpose. Queries select
// them and group by them, and Postgres takes the two for one expression
// only when they read the same: `eq(mediaItem.role, "main")` would send
// "main" as a new parameter each time, and the query would be refused.

/** A title's feature or episode, not an extra beside it. */
export const isMainFile = sql`${mediaItem.role} = 'main'`

/** An extra beside a title's feature or episodes. */
export const isExtraFile = sql`${mediaItem.role} <> 'main'`

const extrasLast = sql`case when ${isMainFile} then 0 else 1 end`

/**
 * Files in episode order: the title's features and episodes before its
 * extras, then season, episode, files directly in the title's folder
 * before those in subfolders, then path.
 */
export const episodeOrder = [
  asc(extrasLast),
  nullsLast(asc(mediaItem.seasonNumber)),
  nullsLast(asc(mediaItem.episodeNumber)),
  asc(depth),
  asc(mediaItem.relativePath),
]

/**
 * Files in display order for a title: features/episodes before extras, then
 * season, episode, stacked part number, folder depth, then path.
 * Keep `episodeOrder` unchanged for keyset pagination in `playback.ts`.
 */
export const fileDisplayOrder = [
  asc(extrasLast),
  nullsLast(asc(mediaItem.seasonNumber)),
  nullsLast(asc(mediaItem.episodeNumber)),
  nullsFirst(asc(mediaItem.partNumber)),
  asc(depth),
  asc(mediaItem.relativePath),
]

/**
 * `episodeOrder` backwards. Files marked watched together share a time, and
 * this makes the last of them the latest.
 */
export const reverseEpisodeOrder = [
  desc(extrasLast),
  nullsFirst(desc(mediaItem.seasonNumber)),
  nullsFirst(desc(mediaItem.episodeNumber)),
  desc(depth),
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
 * Whose watch state a read shows: a viewing profile, as a `Viewer` carries
 * it. Taking it whole, rather than an id, keeps an account's id from
 * slipping in where a profile's belongs.
 */
export type Watcher = { profile: { id: string } }

/** A watcher with its account's id, for rows that name both, like plays. */
export type AccountWatcher = Watcher & { id: string }

/** What a summary shows of the signed-in user's own state. */
type ViewerState = Pick<TitleSummary, "favorite" | "watched">

/** {@link ViewerState} by title id, from {@link viewerStates}. */
export type ViewerStates = ReadonlyMap<string, ViewerState>

const NO_STATE: ViewerState = { favorite: false, watched: false }

// Prepared once: building these from drizzle's pieces on every call cost
// more than running them.
const likedTitles = db
  .select({ id: favorite.titleId })
  .from(favorite)
  .where(
    and(
      eq(favorite.profileId, arg("profileId")),
      anyOf(favorite.titleId, arg("ids"), "uuid"),
    ),
  )
  .prepare("liked_titles")

// For an account that hides specials, a show is watched without them,
// unless it has nothing else. Extras don't count, unless they're all the
// title has.
const finished = sql`coalesce(${watchProgress.completed}, false)`
const hidesSpecials = exists(
  db
    .select({ id: profile.id })
    .from(profile)
    .where(and(eq(profile.id, arg("profileId")), not(profile.showSpecials))),
)

/**
 * What the versions of one feature or episode share: a movie's features
 * are versions of it, and a show's episodes match by number. Each extra,
 * and each episode without numbers, stands alone.
 */
export const watchedAs = sql`case
  when not ${isMainFile} then ${mediaItem.id}::text
  when ${title.kind} = 'movie'
    then coalesce('p' || ${mediaItem.partNumber}::text, '')
  when ${mediaItem.episodeNumber} is not null
    then ${mediaItem.seasonNumber} || 'x' || ${mediaItem.episodeNumber} || coalesce(':p' || ${mediaItem.partNumber}::text, '')
  else ${mediaItem.id}::text
end`

// One row per feature or episode of each title, watched when any version
// of it is.
// ACCESS: The caller supplies ids of visible titles for their own watched state.
const watchedParts = db
  .select({
    titleId: sql<string>`${mediaItem.titleId}`.as("title_id"),
    main: sql<boolean>`${isMainFile}`.as("main"),
    notSpecial: sql<boolean>`${notSpecial}`.as("not_special"),
    done: sql<boolean>`bool_or(${finished})`.as("done"),
  })
  .from(mediaItem)
  .innerJoin(title, eq(title.id, mediaItem.titleId))
  .leftJoin(
    watchProgress,
    and(
      eq(watchProgress.mediaItemId, mediaItem.id),
      eq(watchProgress.profileId, arg("profileId")),
    ),
  )
  .where(anyOf(mediaItem.titleId, arg("ids"), "uuid"))
  .groupBy(mediaItem.titleId, isMainFile, notSpecial, watchedAs)
  .as("parts")

const watchedTitles = db
  .select({
    id: watchedParts.titleId,
    watched: sql<boolean>`coalesce(
      bool_and(${watchedParts.done}) filter (where ${watchedParts.main} and (not ${hidesSpecials} or ${watchedParts.notSpecial})),
      bool_and(${watchedParts.done}) filter (where ${watchedParts.main}),
      bool_and(${watchedParts.done}))`,
  })
  .from(watchedParts)
  .groupBy(watchedParts.titleId)
  .prepare("watched_titles")

const itemProgress = db
  .select()
  .from(watchProgress)
  .where(
    and(
      eq(watchProgress.profileId, arg("profileId")),
      anyOf(watchProgress.mediaItemId, arg("ids"), "uuid"),
    ),
  )
  .prepare("item_progress")

const likedItems = db
  .select({ id: favoriteItem.mediaItemId })
  .from(favoriteItem)
  .where(
    and(
      eq(favoriteItem.profileId, arg("profileId")),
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
 * Whether the user marked each title as a favorite and watched every file
 * it has, in two queries.
 */
export async function viewerStates(
  titleIds: Iterable<string>,
  watcher: Watcher,
): Promise<ViewerStates> {
  const ids = [...new Set(titleIds)]
  if (ids.length === 0) return new Map()
  const profileId = watcher.profile.id
  const [liked, files] = await Promise.all([
    likedTitles.execute({ profileId, ids }),
    watchedTitles.execute({ profileId, ids }),
  ])
  const favorites = new Set(liked.map((row) => row.id))
  const watched = new Set(
    files.flatMap((row) => (row.id && row.watched ? [row.id] : [])),
  )
  return new Map(
    ids.map((id) => [
      id,
      { favorite: favorites.has(id), watched: watched.has(id) },
    ]),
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
    ...(states.get(row.id) ?? NO_STATE),
  }
}

/**
 * Summaries of the rows as the user sees them, in their order, with one
 * placeholder lookup.
 */
export async function toSummaries(
  rows: TitleRow[],
  watcher: Watcher,
): Promise<TitleSummary[]> {
  const [art, states] = await Promise.all([
    placeholders(rows.flatMap(titleArtwork)),
    viewerStates(
      rows.map((row) => row.id),
      watcher,
    ),
  ])
  return rows.map((row) => toSummary(row, art, states))
}

/** What {@link toItem} looks a file's details up in. */
export type ItemDetails = {
  progress: ReadonlyMap<string, WatchProgressRow>
  favorites: ReadonlySet<string>
  titles: ReadonlyMap<string, TitleRow>
  episodes: ReadonlyMap<string, EpisodeRow>
  art: Placeholders
  states: ViewerStates
}

export function toItem(row: MediaItemRow, details: ItemDetails): MediaItem {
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
    fileTitle: row.name,
    title: owner ? toSummary(owner, details.art, details.states) : null,
    role: row.role,
    edition: row.edition,
    seasonNumber: row.seasonNumber,
    episodeNumber: row.episodeNumber,
    episodeEndNumber: row.episodeEndNumber,
    partNumber: row.partNumber,
    linkLocked: row.linkLocked,
    episode: info
      ? {
          name: info.name,
          overview: info.overview,
          airDate: info.airDate,
          runtimeMinutes: info.runtimeMinutes,
          rating: info.rating,
          still: toArtwork(info.stillId, details.art),
          lockedFields: info.lockedFields,
        }
      : null,
    relativePath: row.relativePath,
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
  return { ...item, label: itemLabel(item) }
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
  watcher: Watcher,
): Promise<MediaItem[]> {
  if (rows.length === 0) return []
  const profileId = watcher.profile.id
  const itemIds = rows.map((row) => row.id)
  const titleIds = [
    ...new Set(rows.flatMap((row) => (row.titleId ? [row.titleId] : []))),
  ]
  const numbered = rows.filter(
    (row) =>
      row.titleId && row.seasonNumber !== null && row.episodeNumber !== null,
  )
  const [progress, liked, titles, episodes, states] = await Promise.all([
    itemProgress.execute({ profileId, ids: itemIds }),
    likedItems.execute({ profileId, ids: itemIds }),
    titleIds.length > 0 ? titleRows.execute({ ids: titleIds }) : [],
    numbered.length > 0
      ? episodeRows.execute({
          titles: numbered.map((row) => row.titleId),
          seasons: numbered.map((row) => row.seasonNumber),
          numbers: numbered.map((row) => row.episodeNumber),
        })
      : [],
    viewerStates(titleIds, watcher),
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
  .orderBy(...fileDisplayOrder)
  .prepare("title_files")

/**
 * A show's files in the order its episodes play, for the show of a file
 * the viewer sees: they share its title and library.
 */
export function showFiles(titleId: string): Promise<MediaItemRow[]> {
  return titleFiles.execute({ titleId })
}

/**
 * A show's `files` in the order a player steps through them: its episodes,
 * less hidden specials. `item` itself stays even when it's an extra or a
 * hidden special, so the file being played can find its neighbours.
 */
export function playedFiles(
  files: readonly MediaItemRow[],
  item: { id: string },
  viewer: { showSpecials: boolean },
): MediaItemRow[] {
  return files.filter(
    (file) =>
      file.id === item.id ||
      (file.role === "main" &&
        (viewer.showSpecials || file.seasonNumber !== 0)),
  )
}

/**
 * Which episode of a show a file is, so its versions share one: its
 * numbers, or the file itself without them.
 */
export function episodeOf(file: MediaItemRow): string {
  if (
    file.role === "main" &&
    file.seasonNumber !== null &&
    file.episodeNumber !== null
  ) {
    return file.partNumber !== null
      ? `${file.seasonNumber}x${file.episodeNumber}:p${file.partNumber}`
      : `${file.seasonNumber}x${file.episodeNumber}`
  }
  return `file:${file.id}`
}

/**
 * The version of `target`'s episode among `files` that a player steps to
 * from `from`: the first one in the same folder, else the first.
 */
function versionNear(
  files: readonly MediaItemRow[],
  target: MediaItemRow | undefined,
  from: MediaItemRow,
): MediaItemRow | undefined {
  if (!target) return undefined
  const episode = episodeOf(target)
  const versions = files.filter((file) => episodeOf(file) === episode)
  const folder = dirname(from.relativePath)
  return (
    versions.find((file) => dirname(file.relativePath) === folder) ??
    versions[0]
  )
}

/**
 * The files either side of `item` among its show's `files`, where a
 * player's Previous and Next go. They step a whole episode, past other
 * versions of this one, and over extras and hidden specials, though one
 * opened plays.
 */
export function episodeNeighbours(
  files: readonly MediaItemRow[],
  item: { id: string },
  viewer: { showSpecials: boolean },
) {
  const shown = playedFiles(files, item, viewer)
  const at = shown.findIndex((file) => file.id === item.id)
  const current = shown[at]
  if (!current) return { previous: undefined, next: undefined }
  const episode = episodeOf(current)
  const other = (file: MediaItemRow) => episodeOf(file) !== episode
  const before = shown.slice(0, at).findLast(other)
  const after = shown.slice(at + 1).find(other)
  return {
    previous: versionNear(shown, before, current),
    next: versionNear(shown, after, current),
  }
}

/**
 * One file for each episode of a show's `files`, as `showFiles` orders
 * them, to download a season or the whole show: extras go, and of an
 * episode's versions, the one in the folder of the episode picked before,
 * else the first, as a player steps. Stacked parts are episodes of their
 * own, so every part downloads.
 */
export function downloadEpisodes(
  files: readonly MediaItemRow[],
): MediaItemRow[] {
  const versions = new Map<string, MediaItemRow[]>()
  for (const file of files) {
    if (file.role !== "main") continue
    const episode = episodeOf(file)
    const list = versions.get(episode)
    if (list) list.push(file)
    else versions.set(episode, [file])
  }
  const picked: MediaItemRow[] = []
  for (const list of versions.values()) {
    const before = picked.at(-1)
    const folder = before ? dirname(before.relativePath) : null
    const pick =
      list.find((file) => dirname(file.relativePath) === folder) ?? list[0]
    if (pick) picked.push(pick)
  }
  return picked
}

/**
 * The episodes, as `episodeOf` names them, of a show's `files` that the
 * profile finished: watching any version of one finishes it. Extras don't
 * count.
 */
export function watchedEpisodes(
  files: readonly MediaItemRow[],
  completedIds: ReadonlySet<string>,
): Set<string> {
  return new Set(
    files
      .filter((file) => file.role === "main" && completedIds.has(file.id))
      .map(episodeOf),
  )
}

// The user's progress in the title, latest first.
// ACCESS: Progress is keyed by the visible title passed to nextItem or
// completedFiles.
const titleProgress = db
  .select({
    id: watchProgress.mediaItemId,
    completed: watchProgress.completed,
    positionSeconds: watchProgress.positionSeconds,
  })
  .from(watchProgress)
  .innerJoin(mediaItem, eq(mediaItem.id, watchProgress.mediaItemId))
  .where(
    and(
      eq(watchProgress.profileId, arg("profileId")),
      eq(mediaItem.titleId, arg("titleId")),
    ),
  )
  .orderBy(desc(watchProgress.updatedAt), ...reverseEpisodeOrder)
  .prepare("title_progress")

/** The ids of the title's files the profile finished. */
export async function completedFiles(
  titleId: string,
  watcher: Watcher,
): Promise<Set<string>> {
  const progress = await titleProgress.execute({
    profileId: watcher.profile.id,
    titleId,
  })
  return new Set(progress.filter((p) => p.completed).map((p) => p.id))
}

/**
 * What Play starts in a title: the file in progress (including an active
 * mid-rewatch), the one after the last watched, or the first. Versions of one
 * episode, or a movie's versions, count as one: watching either finishes it.
 */
export async function nextItem(
  row: TitleRow,
  viewer: Watcher & { showSpecials: boolean },
): Promise<MediaItem | null> {
  const [all, rules] = await Promise.all([
    titleFiles.execute({ titleId: row.id }),
    playbackRules(),
  ])
  // Extras and hidden specials don't come next, unless they're all the
  // title has.
  const main = all.filter((file) => file.role === "main")
  const features = main.length > 0 ? main : all
  const shown = viewer.showSpecials
    ? features
    : features.filter((file) => file.seasonNumber !== 0)
  const files = shown.length > 0 ? shown : features
  if (files.length === 0) return null
  const ids = new Set(files.map((file) => file.id))
  const progress = (
    await titleProgress.execute({
      profileId: viewer.profile.id,
      titleId: row.id,
    })
  ).filter((p) => ids.has(p.id))
  const latest = progress[0]
  const partOf = (file: MediaItemRow) =>
    row.kind === "movie" && file.role === "main"
      ? file.partNumber !== null
        ? `movie:p${file.partNumber}`
        : "movie"
      : episodeOf(file)
  let pick = files[0]
  if (latest) {
    const index = files.findIndex((file) => file.id === latest.id)
    const latestFile = files[index]
    const latestDuration =
      latestFile?.durationSeconds ??
      latestFile?.probe?.format.durationSeconds ??
      null
    const midRewatch =
      latest.completed &&
      isMidRewatch(
        { positionSeconds: latest.positionSeconds, completed: true },
        latestDuration,
        rules,
      )
    if (latest.completed && !midRewatch) {
      // Files marked watched by hand can sit ahead of the latest one, and
      // unwatched ones behind it.
      const completed = new Set(
        progress.filter((p) => p.completed).map((p) => p.id),
      )
      const watched = new Set(
        files.filter((file) => completed.has(file.id)).map(partOf),
      )
      const unwatched = (file: MediaItemRow) => !watched.has(partOf(file))
      pick =
        files.slice(index + 1).find(unwatched) ??
        files.find(unwatched) ??
        files[0]
    } else {
      pick = files[index] ?? files[0]
    }
  }
  if (!pick) return null
  const [item] = await publicItems([pick], viewer)
  return item ?? null
}
