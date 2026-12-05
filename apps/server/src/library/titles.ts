import { basename, dirname } from "node:path"

import type {
  EpisodeOrder,
  LibraryKind,
  MediaItemRole,
  TitleKind,
  TitleLockableField,
} from "@matinee/contracts"
import { episode, mediaItem, title, type TitleRow } from "@matinee/db"
import {
  and,
  arrayContains,
  type Column,
  eq,
  inArray,
  isNull,
  not,
  notExists,
  sql,
} from "drizzle-orm"

import { db } from "../db"
import { videoContainer } from "../media/mime"
import {
  episodeNumbers,
  mapAbsoluteEpisode,
  type ParsedName,
  parseName,
  parsePartNumber,
  type SeasonEpisodeRef,
  sortName,
  stem,
  stripPartSuffix,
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

// Unambiguous Plex/Jellyfin filename suffixes recognized with `-`, `_`, or `.`.
const UNAMBIGUOUS_SUFFIX_ROLES = new Map<string, ExtraRole>([
  ["trailer", "trailer"],
  ["behindthescenes", "behind_the_scenes"],
  ["behind-the-scenes", "behind_the_scenes"],
  ["behind_the_scenes", "behind_the_scenes"],
  ["deletedscene", "deleted_scene"],
  ["deletedscenes", "deleted_scene"],
  ["deleted-scene", "deleted_scene"],
  ["deleted-scenes", "deleted_scene"],
  ["deleted_scene", "deleted_scene"],
  ["deleted_scenes", "deleted_scene"],
  ["featurette", "featurette"],
  ["sample", "sample"],
])

// Common English words that Plex/Jellyfin use as `-suffix` tags; handled with
// extra care so titles like `The.Big.Short` or `Show.S01E05.The.Interview`
// stay `"main"`.
const WORD_SUFFIX_ROLES = new Map<string, ExtraRole>([
  ["deleted", "deleted_scene"],
  ["interview", "interview"],
  ["scene", "scene"],
  ["clip", "scene"],
  ["short", "short"],
  ["extra", "other"],
  ["other", "other"],
])

// Tested first so multi-word tags like `-deleted-scene` never fall through to `-scene`.
const UNAMBIGUOUS_SUFFIX =
  /^(.*\S)([-_.])(behind[-_]?the[-_]?scenes|deleted[-_]?scenes?|featurette|trailer|sample)$/i
const WORD_SUFFIX =
  /^(.*\S)([-_.])(deleted|interview|scene|clip|short|extra|other)$/i

type SuffixMatch = {
  role: ExtraRole
  base: string
  sep: string
  unambiguous: boolean
}

function parseExtraSuffix(fileStem: string): SuffixMatch | null {
  const clear = UNAMBIGUOUS_SUFFIX.exec(fileStem)
  if (clear?.[1] && clear[2] && clear[3]) {
    const role = UNAMBIGUOUS_SUFFIX_ROLES.get(clear[3].toLowerCase())
    if (role) {
      return { role, base: clear[1], sep: clear[2], unambiguous: true }
    }
  }
  const word = WORD_SUFFIX.exec(fileStem)
  if (word?.[1] && word[2] && word[3]) {
    const role = WORD_SUFFIX_ROLES.get(word[3].toLowerCase())
    if (role) {
      return { role, base: word[1], sep: word[2], unambiguous: false }
    }
  }
  return null
}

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
  const fileStem = stem(last)
  // A lone episode file names its show before the episode code.
  if (kind === "show") {
    const base = fileStem.replace(/[\s._-]*\bS\d{1,3}E\d{1,4}\b.*$/i, "")
    return parseName(base || fileStem)
  }
  const part = stripPartSuffix(fileStem)
  return parseName(part?.base ? part.base : fileStem)
}

type Place = {
  folder: string
  role: MediaItemRole
  fromSubfolder: boolean
}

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
  if (folder !== "." && role !== undefined) {
    return { folder, role, fromSubfolder: true }
  }
  return { folder, role: "main", fromSubfolder: false }
}

// Lowercase letters and digits only, so `Dune: Part Two` and
// `Dune - Part Two` compare equal.
function normalized(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "")
}

type MovieIdentity = { norm: string; year: number | null }

function movieIdentity(raw: string): MovieIdentity {
  const withoutEdition = raw.replace(EDITION, " ")
  const part = stripPartSuffix(withoutEdition)
  const source = part ? part.base : withoutEdition
  if (!source) return { norm: "", year: null }
  const parsed = parseName(source)
  return { norm: normalized(parsed.name), year: parsed.year }
}

function sameMovieIdentity(a: MovieIdentity, b: MovieIdentity): boolean {
  return (
    a.norm === b.norm &&
    (a.year === null || b.year === null || a.year === b.year)
  )
}

type CandidateFile = Place & {
  path: string
  fileStem: string
  suffix: SuffixMatch | null
}

/**
 * True when a filename suffix is structurally eligible to mark an extra for
 * `file`, before checking whether the folder/show has a main file beside it.
 */
function suffixEligible(
  file: CandidateFile,
  kind: TitleKind,
  folderId: MovieIdentity | null,
): boolean {
  const { suffix } = file
  if (!suffix) return false

  // If the full stem matches the movie folder's title while the stem without
  // the suffix does not (e.g. `The Interview (2014)/The-Interview.mkv`), the
  // trailing word is part of the movie's own title, not an extra tag.
  if (
    kind === "movie" &&
    folderId &&
    sameMovieIdentity(folderId, movieIdentity(file.fileStem)) &&
    !sameMovieIdentity(folderId, movieIdentity(suffix.base))
  ) {
    return false
  }

  if (suffix.unambiguous) return true
  if (suffix.sep === "-") return true
  // For `_` or `.` on common words, accept only when the separator isn't
  // already acting as the word separator (e.g. `Dune (2021)_interview`), or
  // when the base stem matches the movie folder (`Dune.2021.interview`).
  if (suffix.base.includes(" ") && !suffix.base.includes(suffix.sep)) {
    return true
  }
  return (
    kind === "movie" &&
    folderId !== null &&
    sameMovieIdentity(folderId, movieIdentity(suffix.base))
  )
}

type MovieGroup = MovieIdentity & { paths: string[] }

/**
 * Partition main movie files inside one folder into order-independent version
 * groups by normalized title and year (ignoring `{edition-...}`). Remakes with
 * different years stay separate; a yearless version joins a sole year of the
 * same title (or the folder's year when multiple years exist).
 */
function partitionMovies(
  paths: readonly string[],
  folderId: MovieIdentity | null,
): MovieGroup[] {
  const byNorm = new Map<string, { path: string; year: number | null }[]>()
  for (const path of paths) {
    const rawId = movieIdentity(stem(basename(path)))
    // Files named purely `CD1.mkv` / `Part 1.mkv` inside a movie folder belong to that folder.
    const id = !rawId.norm && folderId ? folderId : rawId
    const bucket = byNorm.get(id.norm)
    if (bucket) bucket.push({ path, year: id.year })
    else byNorm.set(id.norm, [{ path, year: id.year }])
  }

  const groups: MovieGroup[] = []
  for (const [norm, entries] of byNorm) {
    const years = new Set(
      entries.flatMap((entry) => (entry.year !== null ? [entry.year] : [])),
    )
    if (years.size <= 1) {
      const [onlyYear] = years
      groups.push({
        norm,
        year: onlyYear ?? null,
        paths: entries.map((entry) => entry.path),
      })
      continue
    }

    const byYear = new Map<number | null, string[]>()
    for (const year of years) byYear.set(year, [])
    const fallbackYear =
      folderId &&
      folderId.norm === norm &&
      folderId.year !== null &&
      years.has(folderId.year)
        ? folderId.year
        : null
    for (const entry of entries) {
      const targetYear = entry.year ?? fallbackYear
      const list = byYear.get(targetYear)
      if (list) list.push(entry.path)
      else byYear.set(targetYear, [entry.path])
    }
    for (const [year, groupPaths] of byYear) {
      if (groupPaths.length > 0) groups.push({ norm, year, paths: groupPaths })
    }
  }

  return groups
}

function firstSorted(paths: readonly string[]): string {
  let best = paths[0] ?? ""
  for (const path of paths) {
    if (path < best) best = path
  }
  return best
}

/** Where a scan puts a file: its title's path, role, cut, and numbers. */
export type Placement = {
  key: string
  role: MediaItemRole
  edition: string | null
  season: number | null
  episode: number | null
  episodeEnd: number | null
  part: number | null
}

/**
 * Group a library's files, by their paths relative to its folder, into
 * titles. A show is its top-level folder. A movie folder groups matching
 * versions together under the folder's title (with its extras), while
 * unrelated movies in the same folder become their own titles without
 * splitting a multi-version movie. Extras come from extras subfolders or
 * Plex/Jellyfin filename suffixes and have no episode numbers.
 */
export function placeFiles(
  relativePaths: readonly string[],
  kind: TitleKind,
): Placement[] {
  const candidates: CandidateFile[] = relativePaths.map((path) => {
    const place = placeOf(path)
    const fileStem = stem(basename(path))
    const suffix = place.fromSubfolder ? null : parseExtraSuffix(fileStem)
    return { path, fileStem, suffix, ...place }
  })

  const folderIds = new Map<string, MovieIdentity>()
  const folderIdOf = (folder: string): MovieIdentity | null => {
    if (folder === ".") return null
    let id = folderIds.get(folder)
    if (!id) {
      id = movieIdentity(basename(folder))
      folderIds.set(folder, id)
    }
    return id
  }

  // First pass: find which folders/shows have at least one clear main file, so
  // ambiguous word suffixes (`-interview`, `-short`, etc.) don't turn a lone
  // video into an extra unless its base clearly names the title or episode.
  const eligible = candidates.map((file) =>
    suffixEligible(file, kind, folderIdOf(file.folder)),
  )
  const containersWithMain = new Set<string>()
  candidates.forEach((file, i) => {
    if (file.fromSubfolder || eligible[i]) return
    containersWithMain.add(
      kind === "show" ? topLevelKey(file.path) : file.folder,
    )
  })

  const resolved = candidates.map((file, i): CandidateFile => {
    if (file.fromSubfolder || !eligible[i] || !file.suffix) {
      return file
    }
    if (file.suffix.unambiguous) {
      return { ...file, role: file.suffix.role }
    }
    const container = kind === "show" ? topLevelKey(file.path) : file.folder
    if (containersWithMain.has(container)) {
      return { ...file, role: file.suffix.role }
    }
    if (kind === "movie") {
      const folderId = folderIdOf(file.folder)
      if (
        folderId &&
        sameMovieIdentity(folderId, movieIdentity(file.suffix.base))
      ) {
        return { ...file, role: file.suffix.role }
      }
      return { ...file, role: "main" }
    }
    const basePath =
      file.folder === "."
        ? file.suffix.base
        : `${file.folder}/${file.suffix.base}`
    if (episodeNumbers(`${basePath}.mkv`) !== null) {
      return { ...file, role: file.suffix.role }
    }
    return { ...file, role: "main" }
  })

  if (kind === "show") {
    return resolved.map((file) => {
      const edition = parseEdition(file.fileStem)
      const numbers = file.role === "main" ? episodeNumbers(file.path) : null
      const part = file.role === "main" ? parsePartNumber(file.fileStem) : null
      return {
        key: topLevelKey(file.path),
        role: file.role,
        edition,
        season: numbers?.season ?? null,
        episode: numbers?.episode ?? null,
        episodeEnd: numbers?.episodeEnd ?? null,
        part,
      }
    })
  }

  // Movies: group per folder so matching versions stay together while stray
  // movies split out cleanly. Loose files at library root never merge across
  // top-level entries because `assignTitles` scopes regrouping by top level.
  const byFolder = new Map<string, (typeof resolved)[number][]>()
  for (const file of resolved) {
    const list = byFolder.get(file.folder)
    if (list) list.push(file)
    else byFolder.set(file.folder, [file])
  }

  const keys = new Map<string, string>()
  for (const [folder, folderFiles] of byFolder) {
    if (folder === ".") {
      for (const file of folderFiles) keys.set(file.path, file.path)
      continue
    }
    const folderId = folderIdOf(folder)
    const mainPaths = folderFiles
      .filter((file) => file.role === "main")
      .map((file) => file.path)
    const extras = folderFiles.filter((file) => file.role !== "main")
    const groups = partitionMovies(mainPaths, folderId)
    const folderOwners = folderId
      ? groups.filter((group) => sameMovieIdentity(folderId, group))
      : []
    const folderOwner =
      folderOwners.length === 1 ? (folderOwners[0] ?? null) : null

    const extraTargets = new Map<string, MovieGroup | null>()
    let folderHasExtras = false
    for (const extra of extras) {
      let target: MovieGroup | null = null
      if (!extra.fromSubfolder && extra.suffix) {
        const baseId = movieIdentity(extra.suffix.base)
        const matches = groups.filter((group) =>
          sameMovieIdentity(baseId, group),
        )
        if (matches.length === 1) target = matches[0] ?? null
      }
      extraTargets.set(extra.path, target)
      if (target === null || target === folderOwner) folderHasExtras = true
    }

    const groupKeys = new Map<MovieGroup, string>()
    for (const group of groups) {
      let key: string
      if (groups.length === 1) {
        key =
          group.paths.length === 1 || group === folderOwner
            ? folder
            : firstSorted(group.paths)
      } else if (
        group === folderOwner &&
        (group.paths.length > 1 || folderHasExtras)
      ) {
        key = folder
      } else {
        key = firstSorted(group.paths)
      }
      groupKeys.set(group, key)
      for (const path of group.paths) keys.set(path, key)
    }

    for (const extra of extras) {
      const target = extraTargets.get(extra.path)
      if (target) {
        keys.set(extra.path, groupKeys.get(target) ?? extra.path)
      } else if (folderOwner !== null || groups.length <= 1) {
        keys.set(extra.path, folder)
      } else {
        keys.set(extra.path, extra.path)
      }
    }
  }

  return resolved.map((file) => ({
    key: keys.get(file.path) ?? file.path,
    role: file.role,
    edition: parseEdition(file.fileStem),
    season: null,
    episode: null,
    episodeEnd: null,
    part: file.role === "main" ? parsePartNumber(file.fileStem) : null,
  }))
}

/**
 * Adjust a show file's parsed `(season, episode, episodeEnd)` for the show's
 * `episodeOrder` and fetched episodes:
 * - On an `"absolute"` show, absolute-numbered files stay in season 1, and
 *   season-folder files without `SxxEyy` fall back to season 1 when that
 *   episode exists only in season 1.
 * - On `"aired"` (default) or `"dvd"` shows, an absolute-numbered file whose
 *   `(season, episode)` doesn't exist directly is mapped by absolute index into
 *   the show's regular episodes (season > 0).
 */
export type ResolvedEpisodeNumbers = {
  season: number | null
  episode: number | null
  episodeEnd: number | null
}

export function resolveEpisodeOrderNumbers(
  relativePath: string,
  role: MediaItemRole,
  episodeOrder: EpisodeOrder | null,
  showEpisodes: readonly SeasonEpisodeRef[],
): ResolvedEpisodeNumbers {
  if (role !== "main") return { season: null, episode: null, episodeEnd: null }
  const parsed = episodeNumbers(relativePath)
  if (!parsed) return { season: null, episode: null, episodeEnd: null }
  if (showEpisodes.length === 0) {
    return {
      season: parsed.season,
      episode: parsed.episode,
      episodeEnd: parsed.episodeEnd,
    }
  }
  const hasEpisode = (season: number, ep: number) =>
    showEpisodes.some(
      (entry) => entry.season === season && entry.episode === ep,
    )

  if (episodeOrder === "absolute") {
    if (
      parsed.season > 0 &&
      !hasEpisode(parsed.season, parsed.episode) &&
      hasEpisode(1, parsed.episode)
    ) {
      return {
        season: 1,
        episode: parsed.episode,
        episodeEnd: parsed.episodeEnd,
      }
    }
    return {
      season: parsed.season,
      episode: parsed.episode,
      episodeEnd: parsed.episodeEnd,
    }
  }

  if (parsed.absolute && !hasEpisode(parsed.season, parsed.episode)) {
    const mapped = mapAbsoluteEpisode(parsed.episode, showEpisodes)
    if (mapped) {
      const mappedEnd =
        parsed.episodeEnd !== null
          ? mapAbsoluteEpisode(parsed.episodeEnd, showEpisodes)
          : null
      const episodeEnd =
        mappedEnd &&
        mappedEnd.season === mapped.season &&
        mappedEnd.episode > mapped.episode
          ? mappedEnd.episode
          : null
      return {
        season: mapped.season,
        episode: mapped.episode,
        episodeEnd,
      }
    }
  }

  return {
    season: parsed.season,
    episode: parsed.episode,
    episodeEnd: parsed.episodeEnd,
  }
}

export type AssignableItem = {
  id: string
  relativePath: string
  createdAt: Date
  titleId: string | null
  seasonNumber: number | null
  episodeNumber: number | null
  episodeEndNumber: number | null
  partNumber: number | null
  role: MediaItemRole
  edition: string | null
  linkLocked: boolean
}

export type ItemAssignmentUpdate = {
  id: string
  titleId: string
  season: number | null
  episode: number | null
  episodeEnd: number | null
  part: number | null
  role: MediaItemRole
  edition: string | null
}

/**
 * Pure planner for `assignTitles`: builds title groups and item updates from
 * unlocked items only (never overwriting `linkLocked = true` items), and never
 * marks a title stale while any locked item still points to it.
 */
export type TitleAssignmentPlan = {
  groups: Map<string, Date>
  updates: ItemAssignmentUpdate[]
}

export function planTitleAssignments(options: {
  items: readonly AssignableItem[]
  placements: readonly Placement[]
  titleIdsByPath: ReadonlyMap<string, string>
  kind: TitleKind
  episodeOrderByTitle?: ReadonlyMap<string, EpisodeOrder | null>
  episodesByTitle?: ReadonlyMap<string, readonly SeasonEpisodeRef[]>
}): TitleAssignmentPlan {
  const {
    items,
    placements,
    titleIdsByPath,
    kind,
    episodeOrderByTitle,
    episodesByTitle,
  } = options
  const groups = new Map<string, Date>()
  items.forEach((item, i) => {
    if (item.linkLocked) return
    const key = placements[i]?.key
    if (key === undefined) return
    const latest = groups.get(key)
    if (!latest || item.createdAt > latest) groups.set(key, item.createdAt)
  })

  const updates: ItemAssignmentUpdate[] = []
  items.forEach((item, i) => {
    if (item.linkLocked) return
    const placement = placements[i]
    const titleId = placement && titleIdsByPath.get(placement.key)
    if (!placement || !titleId) return
    let season = placement.season
    let ep = placement.episode
    let epEnd = placement.episodeEnd
    if (kind === "show" && placement.role === "main") {
      const resolved = resolveEpisodeOrderNumbers(
        item.relativePath,
        placement.role,
        episodeOrderByTitle?.get(titleId) ?? null,
        episodesByTitle?.get(titleId) ?? [],
      )
      season = resolved.season
      ep = resolved.episode
      epEnd = resolved.episodeEnd
    }
    const same =
      item.titleId === titleId &&
      item.seasonNumber === season &&
      item.episodeNumber === ep &&
      item.episodeEndNumber === epEnd &&
      item.partNumber === placement.part &&
      item.role === placement.role &&
      item.edition === placement.edition
    if (!same) {
      updates.push({
        id: item.id,
        titleId,
        season,
        episode: ep,
        episodeEnd: epEnd,
        part: placement.part,
        role: placement.role,
        edition: placement.edition,
      })
    }
  })

  return { groups, updates }
}

/**
 * Find stale titles among `existing`: omits any path created by unlocked
 * placements and any title id still referenced by a `linkLocked` item.
 */
export function staleTitleIds(
  existing: readonly { id: string; path: string }[],
  activePaths: ReadonlySet<string>,
  protectedTitleIds: ReadonlySet<string>,
): string[] {
  return existing
    .filter(
      (row) => !activePaths.has(row.path) && !protectedTitleIds.has(row.id),
    )
    .map((row) => row.id)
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
  const items: AssignableItem[] = await db
    .select({
      id: mediaItem.id,
      relativePath: mediaItem.relativePath,
      createdAt: mediaItem.createdAt,
      titleId: mediaItem.titleId,
      seasonNumber: mediaItem.seasonNumber,
      episodeNumber: mediaItem.episodeNumber,
      episodeEndNumber: mediaItem.episodeEndNumber,
      partNumber: mediaItem.partNumber,
      role: mediaItem.role,
      edition: mediaItem.edition,
      linkLocked: mediaItem.linkLocked,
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
  const { groups } = planTitleAssignments({
    items,
    placements,
    titleIdsByPath: new Map(),
    kind,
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
  // Matched titles and admin-locked fields keep their stored values.
  const unmatched = isNull(title.providerId)
  const unlocked = (field: TitleLockableField) =>
    not(arrayContains(title.lockedFields, [field]))
  const episodeOrderByTitle = new Map<string, EpisodeOrder | null>()
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const saved = await db
      .insert(title)
      .values(rows.slice(i, i + BATCH_SIZE))
      .onConflictDoUpdate({
        target: [title.libraryId, title.path],
        set: {
          kind: sql`excluded.kind`,
          addedAt: sql`greatest(${title.addedAt}, excluded.added_at)`,
          name: sql`case when ${unmatched} and ${unlocked("name")} then excluded.name else ${title.name} end`,
          sortName: sql`case when ${unmatched} and ${unlocked("sortName")} and ${unlocked("name")} then excluded.sort_name else ${title.sortName} end`,
          year: sql`case when ${unmatched} and ${unlocked("year")} then excluded.year else ${title.year} end`,
          externalIds: sql`case when ${unmatched} and ${unlocked("externalIds")} then excluded.external_ids else ${title.externalIds} end`,
        },
      })
      .returning({
        id: title.id,
        path: title.path,
        episodeOrder: title.episodeOrder,
      })
    for (const row of saved) {
      ids.set(row.path, row.id)
      episodeOrderByTitle.set(row.id, row.episodeOrder)
    }
  }

  const episodesByTitle = new Map<string, SeasonEpisodeRef[]>()
  if (kind === "show" && ids.size > 0) {
    const targetTitleIds = [...ids.values()]
    for (let i = 0; i < targetTitleIds.length; i += BATCH_SIZE) {
      const epRows = await db
        .select({
          titleId: episode.titleId,
          season: episode.seasonNumber,
          episode: episode.episodeNumber,
        })
        .from(episode)
        .where(
          inArray(episode.titleId, targetTitleIds.slice(i, i + BATCH_SIZE)),
        )
      for (const epRow of epRows) {
        const list = episodesByTitle.get(epRow.titleId)
        if (list) list.push({ season: epRow.season, episode: epRow.episode })
        else
          episodesByTitle.set(epRow.titleId, [
            { season: epRow.season, episode: epRow.episode },
          ])
      }
    }
  }

  const { updates: changed } = planTitleAssignments({
    items,
    placements,
    titleIdsByPath: ids,
    kind,
    episodeOrderByTitle,
    episodesByTitle,
  })
  for (let i = 0; i < changed.length; i += BATCH_SIZE) {
    const values = changed
      .slice(i, i + BATCH_SIZE)
      .map(
        (row) =>
          sql`(${row.id}::uuid, ${row.titleId}::uuid, ${row.season}::int, ${row.episode}::int, ${row.episodeEnd}::int, ${row.part}::int, ${row.role}::text, ${row.edition}::text)`,
      )
    await db.execute(sql`
      update ${mediaItem} set
        title_id = v.title_id,
        season_number = v.season,
        episode_number = v.episode,
        episode_end_number = v.episode_end,
        part_number = v.part,
        role = v.role,
        edition = v.edition
      from (values ${sql.join(values, sql`, `)}) as v(id, title_id, season, episode, episode_end, part, role, edition)
      where ${mediaItem.id} = v.id and not ${mediaItem.linkLocked}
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
  const lockedTitleIds = new Set(
    items.flatMap((item) =>
      item.linkLocked && item.titleId ? [item.titleId] : [],
    ),
  )
  const stale = staleTitleIds(existing, new Set(groups.keys()), lockedTitleIds)
  for (let i = 0; i < stale.length; i += BATCH_SIZE) {
    await db.delete(title).where(
      and(
        eq(title.libraryId, libraryId),
        inArray(title.id, stale.slice(i, i + BATCH_SIZE)),
        // Never drop a title that still has any attached (e.g. manually linked) files.
        titleHasNoFiles(),
      ),
    )
  }
}

/** Whether a title has no attached media items left, for pruning empty titles. */
export function titleHasNoFiles() {
  return notExists(
    db
      .select({ id: mediaItem.id })
      .from(mediaItem)
      .where(eq(mediaItem.titleId, title.id)),
  )
}

/**
 * Re-evaluate unlocked main episode files of a show against its current
 * `episodeOrder` and fetched `episode` rows (e.g. right after a metadata
 * refresh or an episode-order change). Locked files are never touched.
 */
export async function remapShowAbsoluteItems(
  show: Pick<TitleRow, "id" | "kind" | "episodeOrder">,
): Promise<void> {
  if (show.kind !== "show") return
  const [items, epRows] = await Promise.all([
    db
      .select({
        id: mediaItem.id,
        relativePath: mediaItem.relativePath,
        role: mediaItem.role,
        seasonNumber: mediaItem.seasonNumber,
        episodeNumber: mediaItem.episodeNumber,
        episodeEndNumber: mediaItem.episodeEndNumber,
      })
      .from(mediaItem)
      .where(
        and(
          eq(mediaItem.titleId, show.id),
          eq(mediaItem.role, "main"),
          eq(mediaItem.linkLocked, false),
        ),
      ),
    db
      .select({
        season: episode.seasonNumber,
        episode: episode.episodeNumber,
      })
      .from(episode)
      .where(eq(episode.titleId, show.id)),
  ])
  if (items.length === 0 || epRows.length === 0) return

  const changed: {
    id: string
    season: number | null
    episode: number | null
    episodeEnd: number | null
  }[] = []
  for (const item of items) {
    const resolved = resolveEpisodeOrderNumbers(
      item.relativePath,
      item.role,
      show.episodeOrder,
      epRows,
    )
    if (
      item.seasonNumber !== resolved.season ||
      item.episodeNumber !== resolved.episode ||
      item.episodeEndNumber !== resolved.episodeEnd
    ) {
      changed.push({ id: item.id, ...resolved })
    }
  }
  for (let i = 0; i < changed.length; i += BATCH_SIZE) {
    const values = changed
      .slice(i, i + BATCH_SIZE)
      .map(
        (row) =>
          sql`(${row.id}::uuid, ${row.season}::int, ${row.episode}::int, ${row.episodeEnd}::int)`,
      )
    await db.execute(sql`
      update ${mediaItem} set
        season_number = v.season,
        episode_number = v.episode,
        episode_end_number = v.episode_end
      from (values ${sql.join(values, sql`, `)}) as v(id, season, episode, episode_end)
      where ${mediaItem.id} = v.id and not ${mediaItem.linkLocked}
    `)
  }
}
