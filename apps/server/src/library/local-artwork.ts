import { readdir, readFile, realpath, stat } from "node:fs/promises"
import { basename, dirname, extname, join, resolve } from "node:path"

import type { MediaItemRole, TitleKind } from "@matinee/contracts"

import { log } from "../log"
import { videoContainer } from "../media/mime"
import { isIgnored } from "./entries"
import { isInside } from "./targets"

/** Same 25 MB cap as remote artwork downloads and admin uploads. */
export const MAX_LOCAL_ARTWORK_BYTES = 25 * 1024 * 1024

const PHOTO_EXTS = ["jpg", "jpeg", "png", "webp"] as const
const LOGO_EXTS = ["png", "webp", "jpg", "jpeg"] as const
const IMAGE_EXT_SET = new Set<string>(PHOTO_EXTS)

/** One media file belonging to a title, with its library root folder. */
export type LocalMediaFile = {
  rootPath: string
  filePath: string
  role: MediaItemRole
  seasonNumber: number | null
  episodeNumber: number | null
}

/** Local sidecar image files found for a title and its seasons and episodes. */
export type DiscoveredLocalArtwork = {
  poster: string | null
  backdrop: string | null
  logo: string | null
  /** Season number -> canonical safe file path inside the library root. */
  seasons: Map<number, string>
  /** `${season}x${episode}` -> canonical safe file path inside the library root. */
  episodes: Map<string, string>
}

/**
 * Resolve `targetPath` and confirm it stays inside `rootReal` (canonical path
 * of the library folder), blocking `..` traversal and symlinks that escape.
 */
export async function safeRealPath(
  targetPath: string,
  rootReal: string,
): Promise<string | null> {
  const real = await realpath(targetPath).catch(() => null)
  if (!real || !isInside(real, rootReal)) return null
  return real
}

/**
 * Safely read a regular file confined to `rootReal` and capped at `maxBytes`.
 * Returns null if missing, outside the root, a symlink escaping the root,
 * non-regular, empty, or larger than `maxBytes`.
 */
export async function safeReadLocalFile(
  targetPath: string,
  rootReal: string,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const real = await safeRealPath(targetPath, rootReal)
  if (!real) return null
  const info = await stat(real).catch(() => null)
  if (!info || !info.isFile() || info.size <= 0 || info.size > maxBytes) {
    return null
  }
  const buf = await readFile(real).catch(() => null)
  return buf ? new Uint8Array(buf) : null
}

type SafeEntry = {
  name: string
  lower: string
  realPath: string
  isDir: boolean
  isFile: boolean
}

/**
 * List a directory confined inside `rootReal`, resolving each entry and
 * dropping anything whose real path escapes `rootReal`.
 */
async function readSafeDir(
  dirPath: string,
  rootReal: string,
  cache: Map<string, SafeEntry[] | null>,
): Promise<SafeEntry[] | null> {
  const key = `${rootReal}\0${dirPath}`
  if (cache.has(key)) return cache.get(key) ?? null
  const realDir = await safeRealPath(dirPath, rootReal)
  if (!realDir) {
    cache.set(key, null)
    return null
  }
  const dirInfo = await stat(realDir).catch(() => null)
  if (!dirInfo?.isDirectory()) {
    cache.set(key, null)
    return null
  }
  const raw = await readdir(realDir, { withFileTypes: true }).catch(() => null)
  if (!raw) {
    cache.set(key, null)
    return null
  }
  const entries: SafeEntry[] = []
  for (const entry of raw) {
    if (isIgnored(entry.name)) continue
    const candidate = join(realDir, entry.name)
    const real = await safeRealPath(candidate, rootReal)
    if (!real) continue
    let isDir = entry.isDirectory()
    let isFile = entry.isFile()
    if (entry.isSymbolicLink()) {
      const info = await stat(real).catch(() => null)
      if (!info) continue
      isDir = info.isDirectory()
      isFile = info.isFile()
    }
    if (!isDir && !isFile) continue
    entries.push({
      name: entry.name,
      lower: entry.name.toLowerCase(),
      realPath: real,
      isDir,
      isFile,
    })
  }
  // Deterministic order across filesystems.
  entries.sort((a, b) => (a.lower < b.lower ? -1 : a.lower > b.lower ? 1 : 0))
  cache.set(key, entries)
  return entries
}

function splitImageName(
  lowerName: string,
): { stem: string; ext: string } | null {
  const dot = lowerName.lastIndexOf(".")
  if (dot <= 0) return null
  const ext = lowerName.slice(dot + 1)
  if (!IMAGE_EXT_SET.has(ext)) return null
  return { stem: lowerName.slice(0, dot), ext }
}

/** Pick the highest-priority matching image file for `stems` (in priority order). */
function pickByStem(
  entries: readonly SafeEntry[],
  stems: readonly string[],
  exts: readonly string[] = PHOTO_EXTS,
): string | null {
  const byStem = new Map<string, Map<string, string>>()
  for (const entry of entries) {
    if (!entry.isFile) continue
    const split = splitImageName(entry.lower)
    if (!split) continue
    let map = byStem.get(split.stem)
    if (!map) {
      map = new Map<string, string>()
      byStem.set(split.stem, map)
    }
    if (!map.has(split.ext)) map.set(split.ext, entry.realPath)
  }
  for (const wanted of stems) {
    const candidates = byStem.get(wanted.toLowerCase())
    if (!candidates) continue
    for (const ext of exts) {
      const hit = candidates.get(ext)
      if (hit) return hit
    }
  }
  return null
}

/** Parse a season number from a subdirectory name like `Season 1`, `Season 02`, `S01`, or `Specials`. */
function parseSeasonFolderName(name: string): number | null {
  const lower = name.trim().toLowerCase()
  if (lower === "specials") return 0
  const match = /^(?:season[\s._-]*|s)0*(\d+)$/i.exec(lower)
  if (!match?.[1]) return null
  const num = Number(match[1])
  return Number.isInteger(num) && num >= 0 ? num : null
}

/** Parse a season number from a root file like `season01-poster.jpg` or `season-specials-poster.png`. */
function parseSeasonPosterStem(lowerStem: string): number | null {
  if (lowerStem === "season-specials-poster") return 0
  const match = /^season0*(\d+)-poster$/i.exec(lowerStem)
  if (!match?.[1]) return null
  const num = Number(match[1])
  return Number.isInteger(num) && num >= 0 ? num : null
}

/** Discover all safe local sidecar artwork files for a title, its seasons, and its episodes. */
export async function discoverLocalArtwork(options: {
  kind: TitleKind
  titlePath: string
  files: readonly LocalMediaFile[]
}): Promise<DiscoveredLocalArtwork> {
  const result: DiscoveredLocalArtwork = {
    poster: null,
    backdrop: null,
    logo: null,
    seasons: new Map<number, string>(),
    episodes: new Map<string, string>(),
  }
  if (options.files.length === 0) return result

  const rootReals = new Map<string, string | null>()
  const rootRealOf = async (rootPath: string): Promise<string | null> => {
    if (rootReals.has(rootPath)) return rootReals.get(rootPath) ?? null
    const real = await realpath(rootPath).catch(() => null)
    rootReals.set(rootPath, real)
    return real
  }

  const dirCache = new Map<string, SafeEntry[] | null>()
  const hasDedicatedFolder = !videoContainer(basename(options.titlePath))
  const mainFiles = options.files.filter((file) => file.role === "main")
  const primaryFiles = mainFiles.length > 0 ? mainFiles : options.files

  const uniqueRoots = [...new Set(options.files.map((file) => file.rootPath))]

  // 1. Title-level artwork (poster, backdrop, logo).
  if (hasDedicatedFolder) {
    const mainStemsInDir = (dir: string) =>
      primaryFiles
        .filter((file) => resolve(dirname(file.filePath)) === resolve(dir))
        .map((file) => basename(file.filePath, extname(file.filePath)))

    for (const rootPath of uniqueRoots) {
      const rootReal = await rootRealOf(rootPath)
      if (!rootReal) continue
      const titleDir = resolve(rootPath, options.titlePath)
      const entries = await readSafeDir(titleDir, rootReal, dirCache)
      if (!entries) continue
      const stems = options.kind === "movie" ? mainStemsInDir(titleDir) : []
      const kindFallback = options.kind === "movie" ? "movie" : "show"

      result.poster ??= pickByStem(
        entries,
        [
          "poster",
          "folder",
          "cover",
          kindFallback,
          ...stems.map((s) => `${s}-poster`),
        ],
        PHOTO_EXTS,
      )
      result.backdrop ??= pickByStem(
        entries,
        [
          "fanart",
          "backdrop",
          "background",
          ...stems.flatMap((s) => [
            `${s}-fanart`,
            `${s}-backdrop`,
            `${s}-background`,
          ]),
        ],
        PHOTO_EXTS,
      )
      result.logo ??= pickByStem(
        entries,
        [
          "clearlogo",
          "logo",
          ...stems.flatMap((s) => [`${s}-clearlogo`, `${s}-logo`]),
        ],
        LOGO_EXTS,
      )

      // Fallback to first valid image inside `extrafanart/` when no primary backdrop exists.
      if (!result.backdrop) {
        const extraDir = entries.find(
          (entry) => entry.isDir && entry.lower === "extrafanart",
        )
        if (extraDir) {
          const extraEntries = await readSafeDir(
            extraDir.realPath,
            rootReal,
            dirCache,
          )
          const first = extraEntries?.find(
            (entry) => entry.isFile && splitImageName(entry.lower) !== null,
          )
          if (first) result.backdrop = first.realPath
        }
      }
    }
  } else {
    // Loose movie file at library root or shared folder: only stem-prefixed art.
    for (const file of primaryFiles) {
      const rootReal = await rootRealOf(file.rootPath)
      if (!rootReal) continue
      const dir = dirname(file.filePath)
      const entries = await readSafeDir(dir, rootReal, dirCache)
      if (!entries) continue
      const fileStem = basename(file.filePath, extname(file.filePath))
      result.poster ??= pickByStem(entries, [`${fileStem}-poster`], PHOTO_EXTS)
      result.backdrop ??= pickByStem(
        entries,
        [
          `${fileStem}-fanart`,
          `${fileStem}-backdrop`,
          `${fileStem}-background`,
        ],
        PHOTO_EXTS,
      )
      result.logo ??= pickByStem(
        entries,
        [`${fileStem}-clearlogo`, `${fileStem}-logo`],
        LOGO_EXTS,
      )
    }
  }

  if (options.kind !== "show") return result

  // 2. Season-level posters (for shows).
  // Track priority so explicit `poster` / `seasonXX-poster` wins over generic `folder`/`cover`.
  const seasonPriority = new Map<number, number>()
  const setSeason = (num: number, path: string, priority: number) => {
    const prev = seasonPriority.get(num)
    if (prev === undefined || priority < prev) {
      seasonPriority.set(num, priority)
      result.seasons.set(num, path)
    }
  }

  if (hasDedicatedFolder) {
    for (const rootPath of uniqueRoots) {
      const rootReal = await rootRealOf(rootPath)
      if (!rootReal) continue
      const titleDir = resolve(rootPath, options.titlePath)
      const realTitleDir = await safeRealPath(titleDir, rootReal)
      if (!realTitleDir) continue
      const entries = await readSafeDir(realTitleDir, rootReal, dirCache)
      if (!entries) continue

      // Root-level `season01-poster.*` and `season-specials-poster.*`.
      const rootSeasonByNum = new Map<number, Map<string, string>>()
      for (const entry of entries) {
        if (!entry.isFile) continue
        const split = splitImageName(entry.lower)
        if (!split) continue
        const num = parseSeasonPosterStem(split.stem)
        if (num === null) continue
        let map = rootSeasonByNum.get(num)
        if (!map) {
          map = new Map<string, string>()
          rootSeasonByNum.set(num, map)
        }
        if (!map.has(split.ext)) map.set(split.ext, entry.realPath)
      }
      for (const [num, exts] of rootSeasonByNum) {
        for (const ext of PHOTO_EXTS) {
          const hit = exts.get(ext)
          if (hit) {
            setSeason(num, hit, 2)
            break
          }
        }
      }

      // Season folders inferred from episode locations (only if exclusive to one season).
      const seasonsPerDir = new Map<string, Set<number>>()
      for (const file of mainFiles) {
        if (file.rootPath !== rootPath || file.seasonNumber === null) continue
        const fileDir = await safeRealPath(dirname(file.filePath), rootReal)
        if (!fileDir || fileDir === realTitleDir) continue
        if (!isInside(fileDir, realTitleDir)) continue
        let set = seasonsPerDir.get(fileDir)
        if (!set) {
          set = new Set<number>()
          seasonsPerDir.set(fileDir, set)
        }
        set.add(file.seasonNumber)
      }

      const seasonDirs = new Map<string, number>()
      for (const [dir, nums] of seasonsPerDir) {
        if (nums.size === 1) {
          const [only] = nums
          if (only !== undefined) seasonDirs.set(dir, only)
        }
      }
      // Also match named season folders directly under the show folder.
      for (const entry of entries) {
        if (!entry.isDir) continue
        const num = parseSeasonFolderName(entry.name)
        if (num !== null && !seasonDirs.has(entry.realPath)) {
          seasonDirs.set(entry.realPath, num)
        }
      }

      for (const [seasonDir, num] of seasonDirs) {
        const subEntries = await readSafeDir(seasonDir, rootReal, dirCache)
        if (!subEntries) continue
        const posterHit = pickByStem(subEntries, ["poster"], PHOTO_EXTS)
        if (posterHit) setSeason(num, posterHit, 1)
        const folderHit = pickByStem(subEntries, ["folder"], PHOTO_EXTS)
        if (folderHit) setSeason(num, folderHit, 3)
        const coverHit = pickByStem(subEntries, ["cover", "season"], PHOTO_EXTS)
        if (coverHit) setSeason(num, coverHit, 4)
      }
    }
  }

  // 3. Episode-level stills (`<videoStem>-thumb.*` and `<videoStem>.*`).
  for (const file of mainFiles) {
    if (file.seasonNumber === null || file.episodeNumber === null) continue
    const key = `${file.seasonNumber}x${file.episodeNumber}`
    if (result.episodes.has(key)) continue
    const rootReal = await rootRealOf(file.rootPath)
    if (!rootReal) continue
    const dir = dirname(file.filePath)
    const entries = await readSafeDir(dir, rootReal, dirCache)
    if (!entries) continue
    const fileStem = basename(file.filePath, extname(file.filePath))
    const hit = pickByStem(entries, [`${fileStem}-thumb`, fileStem], PHOTO_EXTS)
    if (hit) result.episodes.set(key, hit)
  }

  return result
}

/** Imported artwork ids for local sidecar files, ready to merge into DB rows. */
export type ImportedLocalArtwork = {
  posterId: string | null
  backdropId: string | null
  logoId: string | null
  seasons: Map<number, string>
  episodes: Map<string, string>
}

/**
 * Import discovered local sidecar images into Matinee's artwork store via
 * `storeBytes` (defaults to `saveLocalArtwork(..., "sidecar")`). Re-checks
 * file size and confinement on read so corrupt or vanished files are skipped.
 */
export async function importLocalArtwork(
  discovered: DiscoveredLocalArtwork,
  storeBytes: (bytes: Uint8Array) => Promise<string | null>,
): Promise<ImportedLocalArtwork> {
  const imported: ImportedLocalArtwork = {
    posterId: null,
    backdropId: null,
    logoId: null,
    seasons: new Map<number, string>(),
    episodes: new Map<string, string>(),
  }
  const cache = new Map<string, string | null>()
  const ingest = async (filePath: string | null): Promise<string | null> => {
    if (!filePath) return null
    if (cache.has(filePath)) return cache.get(filePath) ?? null
    try {
      const info = await stat(filePath).catch(() => null)
      if (
        !info ||
        !info.isFile() ||
        info.size <= 0 ||
        info.size > MAX_LOCAL_ARTWORK_BYTES
      ) {
        cache.set(filePath, null)
        return null
      }
      const bytes = new Uint8Array(await readFile(filePath))
      const id = await storeBytes(bytes)
      cache.set(filePath, id)
      return id
    } catch (cause) {
      log.warn(`Couldn't import local artwork ${filePath}`, cause)
      cache.set(filePath, null)
      return null
    }
  }

  imported.posterId = await ingest(discovered.poster)
  imported.backdropId = await ingest(discovered.backdrop)
  imported.logoId = await ingest(discovered.logo)
  for (const [seasonNumber, filePath] of discovered.seasons) {
    const id = await ingest(filePath)
    if (id) imported.seasons.set(seasonNumber, id)
  }
  for (const [key, filePath] of discovered.episodes) {
    const id = await ingest(filePath)
    if (id) imported.episodes.set(key, id)
  }
  return imported
}
