import { randomUUID } from "node:crypto"
import {
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import { mediaItem, type MediaItemRow } from "@matinee/db"

import { db } from "../db"
import { env } from "../env"
import { defineQueue } from "../jobs/queue"
import { matroskaFonts } from "./matroska-subtitles"

const dir = join(env.dataDir, "subtitles", "fonts")
const fonts = defineQueue<{ key: string; path: string }, void>({
  id: "subtitle-fonts",
  name: "Subtitle fonts",
  description:
    "Extract Matroska font attachments without reading video blocks.",
  concurrency: 1,
  key: (job) => job.key,
  group: (job) => job.key.slice(0, 36),
  label: (job) => job.key,
  run: async (job) => {
    await mkdir(dir, { recursive: true })
    const data = await matroskaFonts(job.path)
    // One atomic cache file bounds the cache entry and avoids partial manifests.
    const file = join(dir, job.key)
    const tmp = `${file}.${randomUUID()}.tmp`
    const header = Buffer.alloc(4 + 4 * data.length)
    header.writeUInt32BE(data.length)
    data.forEach((font, i) => header.writeUInt32BE(font.length, 4 + i * 4))
    await writeFile(tmp, Buffer.concat([header, ...data]))
    await rename(tmp, file)
    const prefix = `${job.key.slice(0, 36)}-`
    for (const name of await readdir(dir)) {
      if (
        name.startsWith(prefix) &&
        name !== job.key &&
        name !== `${job.key}.d`
      ) {
        await rm(join(dir, name), { recursive: true, force: true })
      }
    }
  },
})

/** The caller has checked access to this media item. */
export async function itemFonts(item: MediaItemRow) {
  const info = await stat(item.path)
  const key = `${item.id}-${Math.floor(info.mtimeMs)}-${info.size}`
  const file = join(dir, key)
  if (!(await stat(file).catch(() => null))) {
    await fonts.run({ key, path: item.path }, { priority: "high" })
  }
  const bytes = await readFile(file)
  const count = bytes.readUInt32BE(0)
  const result: Buffer[] = []
  let at = 4 + count * 4
  for (let i = 0; i < count; i++) {
    const length = bytes.readUInt32BE(4 + i * 4)
    result.push(bytes.subarray(at, at + length))
    at += length
  }
  return { key, fonts: result }
}

/**
 * Materialize an item's extracted font attachments into a cached directory
 * so FFmpeg's libass (`fontsdir=`) can load them when burning in ASS/SSA.
 * Returns null when the file has no attached fonts.
 */
export async function itemFontsDir(item: MediaItemRow): Promise<string | null> {
  const result = await itemFonts(item)
  if (result.fonts.length === 0) return null
  const target = join(dir, `${result.key}.d`)
  const ready = join(target, ".ready")
  if (await stat(ready).catch(() => null)) return target
  const tmp = `${target}.${randomUUID()}.tmp`
  await mkdir(tmp, { recursive: true })
  try {
    await Promise.all(
      result.fonts.map((bytes, index) => {
        const isOtf =
          bytes.length >= 4 && bytes.toString("ascii", 0, 4) === "OTTO"
        const ext = isOtf ? "otf" : "ttf"
        return writeFile(join(tmp, `font-${index}.${ext}`), bytes)
      }),
    )
    await writeFile(join(tmp, ".ready"), "1\n")
    await rename(tmp, target).catch(async () => {
      // Another concurrent call materialized the same directory first.
      await rm(tmp, { recursive: true, force: true })
    })
  } catch (cause) {
    await rm(tmp, { recursive: true, force: true })
    throw cause
  }
  return target
}

const FONT_ENTRY = /^([0-9a-f-]{36})-(\d+)-(\d+)(?:\.d)?$/i
const STALE_TMP_MS = 60 * 60 * 1000

/** Remove cached font bundles/dirs for deleted or replaced media items. */
export async function sweepSubtitleFonts(): Promise<void> {
  const entries = await readdir(dir).catch(() => [])
  if (entries.length === 0) return
  // ACCESS: Scheduled maintenance sweeps fonts for deleted or modified items.
  const rows = await db
    .select({
      id: mediaItem.id,
      modifiedAt: mediaItem.modifiedAt,
      sizeBytes: mediaItem.sizeBytes,
    })
    .from(mediaItem)
  const current = new Map(
    rows.map((row) => [
      row.id,
      `${row.id}-${Math.floor(row.modifiedAt.getTime())}-${row.sizeBytes}`,
    ]),
  )
  for (const name of entries) {
    if (name.endsWith(".tmp")) {
      const path = join(dir, name)
      const info = await stat(path).catch(() => null)
      if (info && Date.now() - info.mtimeMs > STALE_TMP_MS) {
        await rm(path, { recursive: true, force: true })
      }
      continue
    }
    const match = FONT_ENTRY.exec(name)
    if (!match?.[1]) continue
    const itemId = match[1].toLowerCase()
    if (fonts.busy(itemId)) continue
    const expected = current.get(itemId)
    if (expected && (name === expected || name === `${expected}.d`)) continue
    await rm(join(dir, name), { recursive: true, force: true })
  }
}
