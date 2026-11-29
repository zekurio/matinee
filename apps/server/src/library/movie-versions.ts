import { basename, dirname, extname } from "node:path"

import { isExtrasFolder } from "./extras"

/*
 * Versions of a movie in one folder, by Jellyfin's rule (Emby.Naming,
 * `VideoListResolver.GetVideosGroupedByVersion`). A folder's videos are
 * one movie when every file name starts with the folder's name, and what
 * follows it, cleaned of release words, is nothing or starts with `-`,
 * `_`, `.`, or a `[...]` tag: `Heat (1995) - 1080p.mkv` and
 * `Heat (1995) [Director's Cut].mkv` in `Heat (1995)`. The files must
 * also all have the same year, or none. Otherwise each file is a movie of
 * its own, as in a folder of a collection.
 */

// Jellyfin's `CleanDateTimes`: a name, then a year after a separator.
const YEARS = [
  /(.+[^_,.()[\]-])[_.()[\]-](19[0-9]{2}|20[0-9]{2})(?![0-9]+|\W[0-9]{2}\W[0-9]{2})([ _,.()[\]-][^0-9]|).*(19[0-9]{2}|20[0-9]{2})*/i,
  /(.+[^_,.()[\]-])[ _.()[\]-]+(19[0-9]{2}|20[0-9]{2})(?![0-9]+|\W[0-9]{2}\W[0-9]{2})([ _,.()[\]-][^0-9]|).*(19[0-9]{2}|20[0-9]{2})*/i,
]

// Jellyfin's `CleanStrings`, applied in turn: each keeps what comes before
// release words, bracketed tags, and the like.
const CLEAN = [
  /^\s*(?<cleaned>.+?)[ _,.()[\]-](3d|sbs|tab|hsbs|htab|mvc|HDR|HDC|UHD|UltraHD|4k|ac3|dts|custom|dc|divx|divx5|dsr|dsrip|dutch|dvd|dvdrip|dvdscr|dvdscreener|screener|dvdivx|cam|fragment|fs|hdtv|hdrip|hdtvrip|internal|limited|multi|subs|ntsc|ogg|ogm|pal|pdtv|proper|repack|rerip|retail|cd[1-9]|r5|bd5|bd|se|svcd|swedish|german|read.nfo|nfofix|unrated|ws|web-dl|telesync|ts|telecine|tc|brrip|bdrip|480p|480i|576p|576i|720p|720i|1080p|1080i|2160p|hrhd|hrhdtv|hddvd|bluray|blu-ray|x264|x265|h264|h265|xvid|xvidvd|xxx|www.www|AAC|DTS)(?=[ _,.()[\]-]|$)/i,
  /^\s*(?<cleaned>.+?)((\s*\[[^\]]+\]\s*)+)(\.[^\s]+)?$/i,
  /^\s*(?<cleaned>.+?)\WE[0-9]+(-|~)E?[0-9]+(\W|$)/i,
  /^\s*\[[^\]]+\](?!\.\w+$)\s*(?<cleaned>.+)/i,
  /^\s*(?<cleaned>.+?)\s+-\s+[0-9]+\s*$/i,
  /^\s*(?<cleaned>.+?)(([-._ ](trailer|sample))|-(scene|clip|behindthescenes|deleted|deletedscene|featurette|short|interview|other|extra))$/i,
]

// A tag in brackets at the start of what follows the folder's name.
const TAG = /^\[[^\]]*\]/
// What Jellyfin takes for a resolution: `720p`, `1080i`, `2160p`.
const RESOLUTION = /[0-9]{2}[0-9]+[ip]/i
// Jellyfin compares names with numbers in them by their value.
const NAMES = new Intl.Collator("en", { numeric: true })

/** The file name without its extension. */
function fileStem(path: string): string {
  return basename(path, extname(path))
}

/** The year in a file name, as Jellyfin reads it, or null. */
export function fileYear(stem: string): number | null {
  for (const pattern of YEARS) {
    const year = pattern.exec(stem)?.[2]
    if (year) return Number(year)
  }
  return null
}

function clean(name: string): string {
  let cleaned = name
  for (const pattern of CLEAN) {
    const match = pattern.exec(cleaned)?.groups?.cleaned
    if (match !== undefined) cleaned = match.trim()
  }
  return cleaned
}

/** What follows the folder's name in a file's, or null if it doesn't start with it. */
function afterFolder(folderName: string, stem: string): string | null {
  const head = stem.slice(0, folderName.length)
  if (head.toLowerCase() !== folderName.toLowerCase()) return null
  return stem.slice(folderName.length).trim()
}

/** The file, by its stem, can be a version of the movie in `folderName`. */
function eligible(folderName: string, stem: string): boolean {
  const rest = afterFolder(folderName, stem)
  if (rest === null) return false
  const cleaned = clean(rest)
  return (
    cleaned === "" ||
    cleaned.startsWith("-") ||
    cleaned.startsWith("_") ||
    cleaned.startsWith(".") ||
    TAG.test(cleaned)
  )
}

/**
 * The videos in a folder named `folderName`, by their file names without
 * extensions, are versions of one movie. A lone video always is.
 */
export function areVersions(
  folderName: string,
  stems: readonly string[],
): boolean {
  if (stems.length < 2) return true
  if (folderName.length <= 1) return false
  const year = fileYear(stems[0] ?? "")
  if (stems.some((stem) => fileYear(stem) !== year)) return false
  return stems.every((stem) => eligible(folderName, stem))
}

/**
 * Folders whose videos make one movie, from the paths of a movie
 * library's files. Files in extras folders and at the top don't count.
 */
export function movieFolders(relativePaths: Iterable<string>): Set<string> {
  const stems = new Map<string, string[]>()
  for (const path of relativePaths) {
    const folder = dirname(path)
    if (folder === "." || isExtrasFolder(basename(folder))) continue
    const list = stems.get(folder)
    if (list) list.push(fileStem(path))
    else stems.set(folder, [fileStem(path)])
  }
  const movies = new Set<string>()
  for (const [folder, list] of stems) {
    if (areVersions(basename(folder), list)) movies.add(folder)
  }
  return movies
}

/**
 * What a version is called: what follows its folder's name in the file's,
 * like `1080p` or `Director's Cut`. Null for the file named like the
 * folder, and for a file whose name doesn't start with the folder's.
 */
export function versionName(relativePath: string): string | null {
  const rest = afterFolder(
    basename(dirname(relativePath)),
    fileStem(relativePath),
  )
  if (rest === null) return null
  const name = rest.replace(/^[\s._-]+|[\s._-]+$/g, "")
  // One tag in brackets reads without them.
  const tag = /^\[([^\]]+)\]$/.exec(name)?.[1]
  return (tag ?? name).trim() || null
}

/**
 * Jellyfin's order of a movie's versions, by their paths: the file named
 * like the folder first, then those with a resolution, highest first,
 * then the rest by name, numbers by their value.
 */
export function compareVersions(a: string, b: string): number {
  const first = (path: string) => fileStem(path) === basename(dirname(path))
  if (first(a) !== first(b)) return first(a) ? -1 : 1
  const nameA = fileStem(a)
  const nameB = fileStem(b)
  const resA = RESOLUTION.exec(nameA)?.[0]
  const resB = RESOLUTION.exec(nameB)?.[0]
  if (resA && resB) {
    return NAMES.compare(resB, resA) || NAMES.compare(nameA, nameB)
  }
  if (resA || resB) return resA ? -1 : 1
  return NAMES.compare(nameA, nameB)
}
