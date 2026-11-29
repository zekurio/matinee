import { basename, dirname } from "node:path"

/*
 * Bonus material: trailers, featurettes, and the like, which belong to a
 * title without being part of it. Jellyfin's convention decides what is
 * one: a file below a folder with one of these names, inside a movie's
 * folder, or anywhere below a show's. The migration that added
 * `media_item.extra` marks files by the same names.
 */

// Folders that hold a title's bonus material.
const EXTRAS = new Set([
  "behind the scenes",
  "deleted scenes",
  "extras",
  "featurettes",
  "interviews",
  "other",
  "sample",
  "samples",
  "scenes",
  "shorts",
  "trailers",
])

/** A folder of that name holds bonus material. */
export function isExtrasFolder(name: string): boolean {
  return EXTRAS.has(name.toLowerCase())
}

/** Where a file goes: the path of its title, and whether it's an extra. */
export type Placement = { key: string; extra: boolean }

/**
 * The title a movie file belongs to: its folder when that folder's videos
 * make one movie, a lone video or versions of it, else the file itself.
 * Files in an extras folder belong to the movie in the folder above, as
 * its extras. `movies` holds the folders that make one movie, from
 * `movieFolders`.
 */
export function movieKey(
  relativePath: string,
  movies: ReadonlySet<string>,
): Placement {
  let folder = dirname(relativePath)
  let inExtras = false
  while (folder !== "." && isExtrasFolder(basename(folder))) {
    folder = dirname(folder)
    inExtras = true
  }
  // An extras folder with no movie above stands for itself.
  if (folder === ".") return { key: relativePath, extra: false }
  if (inExtras) return { key: folder, extra: true }
  const key = movies.has(folder) ? folder : relativePath
  return { key, extra: false }
}

/**
 * A show's file below an extras folder inside the show's own folder. The
 * show's folder itself may have any name.
 */
export function showExtra(relativePath: string): boolean {
  const folders = relativePath.split("/").slice(1, -1)
  return folders.some(isExtrasFolder)
}
