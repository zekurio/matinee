import { basename } from "node:path"

import type { LibraryKind, TitleKind } from "@matinee/contracts"
import { type ExternalIds, mediaItem, title } from "@matinee/db"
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
import { detachFavorites } from "./detached"
import { movieKey, showExtra } from "./extras"
import { movieFolders } from "./movie-versions"

const BATCH_SIZE = 500

const KINDS = {
  movies: "movie",
  shows: "show",
} satisfies Record<LibraryKind, TitleKind>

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

/** A show is its top-level folder; a loose file stands alone. */
export function topLevelKey(relativePath: string): string {
  const slash = relativePath.indexOf("/")
  return slash > 0 ? relativePath.slice(0, slash) : relativePath
}

/** Paths that start with one of the top-level entries. */
function inTopLevels(column: Column, keys: string[]) {
  return sql`split_part(${column}, '/', 1) = any(${sql.param(keys)}::text[])`
}

type Assignment = {
  id: string
  key: string
  season: number | null
  episode: number | null
  extra: boolean
}

/**
 * Give a new title the match of the titles its files came from, when they
 * all had the same one: a movie's versions that were titles of their own
 * before they were grouped, or a file that left a folder of versions.
 * The title then takes back their parked favorites in the same scan, and
 * the refresh starts from the match instead of a search.
 */
async function carryMatches(
  moved: readonly { id: string; titleId: string }[],
  before: ReadonlyMap<string, { titleId: string | null }>,
): Promise<void> {
  const sources = new Map<string, Set<string>>()
  for (const file of moved) {
    const old = before.get(file.id)?.titleId
    if (!old || old === file.titleId) continue
    const set = sources.get(file.titleId)
    if (set) set.add(old)
    else sources.set(file.titleId, new Set([old]))
  }
  if (sources.size === 0) return
  const involved = [
    ...new Set([
      ...sources.keys(),
      ...[...sources.values()].flatMap((s) => [...s]),
    ]),
  ]
  // The ids are of this library's titles, from the files above.
  const rows = await db
    .select({
      id: title.id,
      provider: title.provider,
      providerId: title.providerId,
      externalIds: title.externalIds,
    })
    .from(title)
    .where(inArray(title.id, involved))
  const byId = new Map(rows.map((row) => [row.id, row]))
  for (const [id, olds] of sources) {
    const target = byId.get(id)
    if (!target || target.providerId !== null) continue
    const matches = [...olds].map((old) => byId.get(old))
    const [first] = matches
    if (!first?.provider || !first.providerId) continue
    const same = matches.every(
      (row) =>
        row?.provider === first.provider && row.providerId === first.providerId,
    )
    if (!same) continue
    const externalIds: ExternalIds = {
      ...first.externalIds,
      ...target.externalIds,
    }
    await db
      .update(title)
      .set({
        provider: first.provider,
        providerId: first.providerId,
        externalIds,
      })
      .where(eq(title.id, id))
  }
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
      extra: mediaItem.extra,
    })
    .from(mediaItem)
    .where(
      and(
        eq(mediaItem.libraryId, libraryId),
        scope ? inTopLevels(mediaItem.relativePath, scope) : undefined,
      ),
    )

  const movies =
    kind === "movie"
      ? movieFolders(items.map((item) => item.relativePath))
      : new Set<string>()

  const groups = new Map<string, Date>()
  const assignments: Assignment[] = []
  for (const item of items) {
    const { key, extra } =
      kind === "movie"
        ? movieKey(item.relativePath, movies)
        : {
            key: topLevelKey(item.relativePath),
            extra: showExtra(item.relativePath),
          }
    const latest = groups.get(key)
    if (!latest || item.createdAt > latest) groups.set(key, item.createdAt)
    const numbers = kind === "show" ? episodeNumbers(item.relativePath) : null
    assignments.push({
      id: item.id,
      key,
      season: numbers?.season ?? null,
      episode: numbers?.episode ?? null,
      extra,
    })
  }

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

  const current = new Map(items.map((item) => [item.id, item]))
  const changed = assignments.flatMap((assignment) => {
    const titleId = ids.get(assignment.key)
    const item = current.get(assignment.id)
    if (!titleId || !item) return []
    const same =
      item.titleId === titleId &&
      item.seasonNumber === assignment.season &&
      item.episodeNumber === assignment.episode &&
      item.extra === assignment.extra
    return same ? [] : [{ ...assignment, titleId }]
  })
  for (let i = 0; i < changed.length; i += BATCH_SIZE) {
    const values = changed
      .slice(i, i + BATCH_SIZE)
      .map(
        (row) =>
          sql`(${row.id}::uuid, ${row.titleId}::uuid, ${row.season}::int, ${row.episode}::int, ${row.extra}::boolean)`,
      )
    await db.execute(sql`
      update ${mediaItem} set
        title_id = v.title_id,
        season_number = v.season,
        episode_number = v.episode,
        extra = v.extra
      from (values ${sql.join(values, sql`, `)}) as v(id, title_id, season, episode, extra)
      where ${mediaItem.id} = v.id
    `)
  }

  await carryMatches(changed, current)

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
    // The ids came from this library's titles.
    const batch = inArray(
      title.id,
      stale.slice(i, i + BATCH_SIZE).map((row) => row.id),
    )
    // A renamed folder is a new title; its favorites wait for it to match.
    await db.transaction(async (tx) => {
      await detachFavorites(tx, batch)
      await tx.delete(title).where(batch)
    })
  }
}
