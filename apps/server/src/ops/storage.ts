import { statfs } from "node:fs/promises"
import { dirname, join } from "node:path"

import type {
  StorageLocation,
  StorageLocationKind,
  StorageOverview,
} from "@matinee/contracts"
import { library, libraryFolder } from "@matinee/db"
import { asc, eq } from "drizzle-orm"

import { db } from "../db"
import { env } from "../env"

/*
 * Filesystem capacity overview for server directories (data, artwork cache,
 * transcode cache) and every configured library folder via Node's `statfs`.
 */

type Target = {
  id: string
  kind: StorageLocationKind
  label: string
  path: string
  /** Allow falling back to the parent directory if a cache subdir isn't created yet. */
  fallbackParent: boolean
}

async function probePath(
  path: string,
  fallbackParent: boolean,
): Promise<{
  totalBytes: number
  freeBytes: number
  usedBytes: number
} | null> {
  const tryStat = async (target: string) => {
    const info = await statfs(target)
    const totalBytes = info.blocks * info.bsize
    const freeBytes = info.bavail * info.bsize
    const usedBytes = Math.max(0, totalBytes - info.bfree * info.bsize)
    return { totalBytes, freeBytes, usedBytes }
  }
  try {
    return await tryStat(path)
  } catch {
    if (!fallbackParent) return null
    try {
      return await tryStat(dirname(path))
    } catch {
      return null
    }
  }
}

async function describeTarget(target: Target): Promise<StorageLocation> {
  const usage = await probePath(target.path, target.fallbackParent)
  if (!usage) {
    return {
      id: target.id,
      kind: target.kind,
      label: target.label,
      path: target.path,
      totalBytes: null,
      freeBytes: null,
      usedBytes: null,
      available: false,
    }
  }
  return {
    id: target.id,
    kind: target.kind,
    label: target.label,
    path: target.path,
    totalBytes: usage.totalBytes,
    freeBytes: usage.freeBytes,
    usedBytes: usage.usedBytes,
    available: true,
  }
}

/** Disk usage for Matinee's data, artwork, transcode, and library paths. */
export async function storageOverview(): Promise<StorageOverview> {
  const folders = await db
    .select({
      id: libraryFolder.id,
      path: libraryFolder.path,
      libraryName: library.name,
    })
    .from(libraryFolder)
    .innerJoin(library, eq(library.id, libraryFolder.libraryId))
    .orderBy(asc(library.name), asc(libraryFolder.path))

  const targets: Target[] = [
    {
      id: "data",
      kind: "data",
      label: "Data directory",
      path: env.dataDir,
      fallbackParent: true,
    },
    {
      id: "artwork",
      kind: "artwork",
      label: "Artwork cache",
      path: join(env.dataDir, "artwork"),
      fallbackParent: true,
    },
    {
      id: "transcode",
      kind: "transcode",
      label: "Transcode cache",
      path: env.transcodeDir,
      fallbackParent: true,
    },
    ...folders.map((folder): Target => ({
      id: `library:${folder.id}`,
      kind: "library",
      label: folder.libraryName,
      path: folder.path,
      fallbackParent: false,
    })),
  ]

  const locations = await Promise.all(targets.map(describeTarget))
  return { locations }
}
