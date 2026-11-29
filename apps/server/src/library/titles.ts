import { basename, dirname } from "node:path"

import type { LibraryKind, MediaItemRole, TitleKind } from "@matinee/contracts"
import { mediaItem, title } from "@matinee/db"
import { and, type Column, eq, inArray, sql } from "drizzle-orm"

import { db } from "../db"
import { videoContainer } from "../media/mime"
import {
  episodeNumbers,
  type ParsedName,
  parseName,
  sortName,
  stem,
} from "../media/title"

const BATCH_SIZE = 500

const KINDS = {
  movies: "movie",
  shows: "show",
} satisfies Record<LibraryKind, TitleKind>

type ExtraRole = Exclude<MediaItemRole, "main">

// Folders inside a title's folder that hold its bonus material, by what
// their files are. Plex, Jellyfin, and Emby read the same names.
const EXTRAS = new Map<string, ExtraRole>([
  ["behind the scenes", "behind_the_scenes"],
  ["deleted scenes", "deleted_scene"],
  ["extras", "other"],
  ["featurettes", "featurette"],
  ["interviews", "interview"],
  ["other", "other"],
  ["sample", "sample"],
  ["samples", "sample"],
  ["scenes", "scene"],
  ["shorts", "short"],
  ["trailers", "trailer"],
])

// `{edition-Director's Cut}` as Plex and Radarr write it, or
// `[edition-Extended]`.
const EDITION = /\{edition-([^}]*)\}|\[edition-([^\]]*)\]/i

/** The cut a file stem names, like `Director's Cut`, or null for none. */
export function parseEdition(fileStem: string): string | null {
  const match = EDITION.exec(fileStem)
  const edition = (match?.[1] ?? match?.[2] ?? "").trim()
  return edition || null
}

/** Name, year, and folder ids of a title, from its path alone. */
export function localName(path: string, kind: TitleKind): ParsedName {
  const last = basename(path)
  if (!videoContainer(last)) return parseName(last)
  // A lone episode file names its show before the episode code.
  const base =
    kind === "show"
      ? stem(last).replace(/[\s._-]*\bS\d{1,3}E\d{1,4}\b.*$/i, "")
      : stem(last)
  return parseName(base || stem(last))
}

type Place = { folder: string; role: MediaItemRole }

/**
 * The folder a file's title lives in and what the file is to it. Files in
 * an extras folder, or a run of them like `Extras/Trailers`, are extras of
 * the title in the folder above; the innermost folder names their role. An
 * extras folder at the top of the library has no title above it, so its
 * files stand alone, as loose files do.
 */
function placeOf(relativePath: string): Place {
  let folder = dirname(relativePath)
  let role: ExtraRole | undefined
  while (folder !== ".") {
    const extra = EXTRAS.get(basename(folder).toLowerCase())
    if (!extra) break
    role ??= extra
    folder = dirname(folder)
  }
  return { folder, role: (folder !== "." && role) || "main" }
}

// Lowercase letters and digits only, so `Dune: Part Two` and
// `Dune - Part Two` compare equal.
function normalized(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "")
}

/**
 * True when `file` names the movie `folder` does: the same name and, when
 * both give a year, the same year. Then it's one version of that movie.
 */
function sameMovie(folder: string, file: string): boolean {
  const movie = parseName(basename(folder))
  const version = parseName(stem(basename(file)).replace(EDITION, " "))
  return (
    normalized(movie.name) === normalized(version.name) &&
    (movie.year === null ||
      version.year === null ||
      movie.year === version.year)
  )
}

/** Where a scan puts a file: its title's path, role, cut, and numbers. */
export type Placement = {
  key: string
  role: MediaItemRole
  edition: string | null
  season: number | null
  episode: number | null
}

/**
 * Group a library's files, by their paths relative to its folder, into
 * titles. A show is its top-level folder. A movie is its folder when every
 * feature in it is a version of the movie the folder names, else the
 * file, so a folder of unrelated movies doesn't turn into one. Extras go
 * with the title above their folder and have no episode numbers.
 */
export function placeFiles(
  relativePaths: readonly string[],
  kind: TitleKind,
): Placement[] {
  const files = relativePaths.map((path) => ({ path, ...placeOf(path) }))
  const features = new Map<string, string[]>()
  for (const file of files) {
    if (kind !== "movie" || file.role !== "main") continue
    const paths = features.get(file.folder) ?? []
    paths.push(file.path)
    features.set(file.folder, paths)
  }
  const oneMovie = new Map(
    [...features].map(([folder, paths]) => [
      folder,
      paths.length === 1 || paths.every((path) => sameMovie(folder, path)),
    ]),
  )
  return files.map(({ path, folder, role }) => {
    const edition = parseEdition(stem(basename(path)))
    if (kind === "show") {
      const numbers = role === "main" ? episodeNumbers(path) : null
      return {
        key: topLevelKey(path),
        role,
        edition,
        season: numbers?.season ?? null,
        episode: numbers?.episode ?? null,
      }
    }
    const alone = folder === "." || (role === "main" && !oneMovie.get(folder))
    return {
      key: alone ? path : folder,
      role,
      edition,
      season: null,
      episode: null,
    }
  })
}

/** A show is its top-level folder; a loose file stands alone. */
export function topLevelKey(relativePath: string): string {
  const slash = relativePath.indexOf("/")
  return slash > 0 ? relativePath.slice(0, slash) : relativePath
}

/** Paths that start with one of the top-level entries. */
function inTopLevels(column: Column, keys: string[]) {
  return sql`split_part(${column}, '/', 1) = any(${sql.param(keys)}::text[])`
}

/**
 * Group a library's files into titles after a scan: create titles for new
 * folders, point every file at its title, and drop titles left empty.
 * Titles that already matched keep their provider's name.
 *
 * A title never spans two top-level entries of a library folder, so a scan
 * that changed a few passes `topLevels` to regroup only those.
 */
export async function assignTitles(
  libraryId: string,
  libraryKind: LibraryKind,
  topLevels?: ReadonlySet<string>,
): Promise<void> {
  const kind = KINDS[libraryKind]
  const scope = topLevels ? [...topLevels] : null
  const items = await db
    .select({
      id: mediaItem.id,
      relativePath: mediaItem.relativePath,
      createdAt: mediaItem.createdAt,
      titleId: mediaItem.titleId,
      seasonNumber: mediaItem.seasonNumber,
      episodeNumber: mediaItem.episodeNumber,
      role: mediaItem.role,
      edition: mediaItem.edition,
    })
    .from(mediaItem)
    .where(
      and(
        eq(mediaItem.libraryId, libraryId),
        scope ? inTopLevels(mediaItem.relativePath, scope) : undefined,
      ),
    )

  const placements = placeFiles(
    items.map((item) => item.relativePath),
    kind,
  )
  const groups = new Map<string, Date>()
  items.forEach((item, i) => {
    const key = placements[i]?.key
    if (key === undefined) return
    const latest = groups.get(key)
    if (!latest || item.createdAt > latest) groups.set(key, item.createdAt)
  })

  const ids = new Map<string, string>()
  const rows = [...groups].map(([path, addedAt]) => {
    const local = localName(path, kind)
    return {
      libraryId,
      kind,
      path,
      name: local.name,
      sortName: sortName(local.name),
      year: local.year,
      externalIds: local.ids,
      addedAt,
    }
  })
  // Matched titles keep their provider's name and ids.
  const unmatched = sql`${title.providerId} is null`
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const saved = await db
      .insert(title)
      .values(rows.slice(i, i + BATCH_SIZE))
      .onConflictDoUpdate({
        target: [title.libraryId, title.path],
        set: {
          kind: sql`excluded.kind`,
          addedAt: sql`excluded.added_at`,
          name: sql`case when ${unmatched} then excluded.name else ${title.name} end`,
          sortName: sql`case when ${unmatched} then excluded.sort_name else ${title.sortName} end`,
          year: sql`case when ${unmatched} then excluded.year else ${title.year} end`,
          externalIds: sql`case when ${unmatched} then excluded.external_ids else ${title.externalIds} end`,
        },
      })
      .returning({ id: title.id, path: title.path })
    for (const row of saved) ids.set(row.path, row.id)
  }

  const changed = items.flatMap((item, i) => {
    const placement = placements[i]
    const titleId = placement && ids.get(placement.key)
    if (!placement || !titleId) return []
    const same =
      item.titleId === titleId &&
      item.seasonNumber === placement.season &&
      item.episodeNumber === placement.episode &&
      item.role === placement.role &&
      item.edition === placement.edition
    return same ? [] : [{ ...placement, id: item.id, titleId }]
  })
  for (let i = 0; i < changed.length; i += BATCH_SIZE) {
    const values = changed
      .slice(i, i + BATCH_SIZE)
      .map(
        (row) =>
          sql`(${row.id}::uuid, ${row.titleId}::uuid, ${row.season}::int, ${row.episode}::int, ${row.role}::text, ${row.edition}::text)`,
      )
    await db.execute(sql`
      update ${mediaItem} set
        title_id = v.title_id,
        season_number = v.season,
        episode_number = v.episode,
        role = v.role,
        edition = v.edition
      from (values ${sql.join(values, sql`, `)}) as v(id, title_id, season, episode, role, edition)
      where ${mediaItem.id} = v.id
    `)
  }

  const existing = await db
    .select({ id: title.id, path: title.path })
    .from(title)
    .where(
      and(
        eq(title.libraryId, libraryId),
        scope ? inTopLevels(title.path, scope) : undefined,
      ),
    )
  const stale = existing.filter((row) => !groups.has(row.path))
  for (let i = 0; i < stale.length; i += BATCH_SIZE) {
    await db.delete(title).where(
      and(
        eq(title.libraryId, libraryId),
        inArray(
          title.id,
          stale.slice(i, i + BATCH_SIZE).map((row) => row.id),
        ),
      ),
    )
  }
}
