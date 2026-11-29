import { readdir, realpath, stat } from "node:fs/promises"
import { join, relative } from "node:path"

import { log } from "../log"
import { videoContainer } from "../media/mime"
import { isIgnoreFile, isIgnored, subtitleFormat } from "./entries"
import {
  type IgnoreLayer,
  isEntryIgnored,
  loadAncestorIgnores,
  readDirectoryIgnore,
} from "./ignore"
import type { Listing, WalkState } from "./plan"
import { errorCode } from "./targets"

export type FoundFile = {
  path: string
  relativePath: string
  container: string
  sizeBytes: number
  modifiedAt: Date
  /** See `mediaItem.fileCreatedAt`. */
  fileCreatedAt: Date
}

/**
 * Walk a folder for video files, or with `deep` false look only at its own
 * entries. Skips hidden entries, `.nomedia`/`.ignore` exclusions, and symlink
 * loops, notes what it couldn't read so the scan keeps the files there, and
 * keeps each listing's subtitle files and folders for finding sidecars after.
 */
export async function* walk(
  root: string,
  dir: string,
  deep: boolean,
  state: WalkState,
  signal: AbortSignal,
): AsyncGenerator<FoundFile> {
  const ancestors = await loadAncestorIgnores(root, dir)
  if (ancestors.status === "error") {
    state.unreadable.add(ancestors.dir)
    return
  }
  if (ancestors.status === "ignored") {
    state.listed.set(dir, { subtitles: [], folders: [] })
    return
  }
  yield* walkDir(root, dir, deep, state, signal, ancestors.layers)
}

async function* walkDir(
  root: string,
  dir: string,
  deep: boolean,
  state: WalkState,
  signal: AbortSignal,
  layers: readonly IgnoreLayer[],
): AsyncGenerator<FoundFile> {
  // Read the whole listing first. One that fails, even partway, must not
  // look like removed files.
  let entries
  try {
    const real = await realpath(dir)
    if (state.visited.has(real)) return
    state.visited.add(real)
    entries = await readdir(dir, { withFileTypes: true })
  } catch (cause) {
    log.warn(
      `Couldn't read ${dir} (${errorCode(cause) ?? "unknown error"}), keeping its files`,
    )
    state.unreadable.add(dir)
    return
  }
  // A library folder that lists empty now, after the scan checked it, is
  // likely a share that just went away. An explicit `.ignore` or `.nomedia`
  // proves the folder is mounted and intentionally skipped.
  if (
    dir === root &&
    entries.every((entry) => isIgnored(entry.name) && !isIgnoreFile(entry.name))
  ) {
    state.unreadable.add(dir)
    return
  }

  const here = await readDirectoryIgnore(dir, entries)
  if (here.kind === "error") {
    state.unreadable.add(dir)
    return
  }
  if (here.kind === "skip-all") {
    state.listed.set(dir, { subtitles: [], folders: [] })
    return
  }
  const activeLayers = here.kind === "rules" ? [...layers, here.layer] : layers
  state.ignoreLayers.set(dir, activeLayers)

  const listing: Listing = { subtitles: [], folders: [] }
  state.listed.set(dir, listing)
  for (const entry of entries) {
    if (signal.aborted) return
    if (isIgnored(entry.name)) continue
    const path = join(dir, entry.name)
    let isDir = entry.isDirectory()
    let isFile = entry.isFile()
    if (entry.isSymbolicLink()) {
      const target = await stat(path).catch(() => null)
      // A broken link may point at a drive that isn't mounted.
      if (!target) {
        if (!isEntryIgnored(activeLayers, path, false)) {
          state.unreadable.add(path)
        }
        continue
      }
      isDir = target.isDirectory()
      isFile = target.isFile()
    }
    if (isEntryIgnored(activeLayers, path, isDir)) continue
    if (isDir) {
      listing.folders.push(entry.name)
      if (deep) yield* walkDir(root, path, true, state, signal, activeLayers)
      else state.notEntered.add(path)
      continue
    }
    if (!isFile) continue
    const container = videoContainer(entry.name)
    if (!container) {
      if (subtitleFormat(entry.name)) listing.subtitles.push(entry.name)
      continue
    }
    const info = await stat(path).catch(() => null)
    if (!info) {
      state.unreadable.add(path)
      continue
    }
    yield {
      path,
      relativePath: relative(root, path),
      container,
      sizeBytes: info.size,
      modifiedAt: info.mtime,
      // A file system without birth times reports 0 for it.
      fileCreatedAt: info.birthtimeMs > 0 ? info.birthtime : info.ctime,
    }
  }
}
