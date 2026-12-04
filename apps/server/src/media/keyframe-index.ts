import type { Stats } from "node:fs"
import { open, type FileHandle } from "node:fs/promises"

import type { MediaProbe } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import type { MediaItemRow } from "@matinee/db"

import { boxes, child, children } from "./bmff"
import { runProcess } from "./process"

/*
 * Fast container-level video keyframe extraction for remux HLS playlists.
 *
 * Reads only the container index (`moov/stss` in MP4/MOV, `Cues` in MKV/WebM)
 * via random file reads, taking a few milliseconds even on multi-gigabyte
 * files. For MKV/WebM, a 15-second ffprobe spot-check verifies that `Cues`
 * lists every video keyframe rather than a sparse subset, so HLS segment cuts
 * never drift against the playlist.
 */

export type SegmentTiming = {
  /** Start time of the segment in seconds from 0. */
  start: number
  /** Duration of the segment in seconds until the next keyframe or EOF. */
  duration: number
}

// Minimum GOP duration at a run's start so `-noaccurate_seek -ss (start + 0.2)`
// overcomes ffmpeg's ~3/23 s B-frame seek offset without overshooting into the
// next keyframe.
export const MIN_SEEK_GAP_S = 0.25
// Reject intra-only / ultra-dense keyframe streams from 1-GOP-per-segment HLS.
const MIN_AVG_GOP_S = 0.5
const MAX_MOOV_BYTES = 64 * 1024 * 1024
const MAX_EBML_SECTION_BYTES = 32 * 1024 * 1024
const SPOT_CHECK_WINDOW_S = 15
const SPOT_CHECK_TIMEOUT_MS = 10_000
const SPOT_CHECK_TOLERANCE_S = 0.06
const CACHE_LIMIT = 256

const cache = new Map<string, readonly number[] | null>()

function cacheGet(key: string): readonly number[] | null | undefined {
  const hit = cache.get(key)
  if (hit === undefined) return undefined
  cache.delete(key)
  cache.set(key, hit)
  return hit
}

function cacheSet(key: string, value: readonly number[] | null): void {
  cache.delete(key)
  cache.set(key, value)
  if (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
}

/** Build exact variable-duration HLS segment timings from sorted keyframes starting at 0. */
export function segmentTimings(
  keyframes: readonly number[],
  durationSeconds: number,
): SegmentTiming[] {
  const segments: SegmentTiming[] = []
  for (let i = 0; i < keyframes.length; i++) {
    const start = keyframes[i] ?? 0
    if (start >= durationSeconds) break
    const next = keyframes[i + 1]
    const end =
      next !== undefined ? Math.min(next, durationSeconds) : durationSeconds
    segments.push({ start, duration: Math.max(0.001, end - start) })
  }
  return segments
}

/**
 * Latest segment index `<= target` that ffmpeg's `-noaccurate_seek -ss (start + 0.2)`
 * can seek to without overshooting into the next keyframe.
 */
export function seekStartIndex(
  segments: readonly SegmentTiming[],
  target: number,
): number {
  for (let i = Math.min(target, segments.length - 1); i > 0; i--) {
    const seg = segments[i]
    if (seg && seg.duration >= MIN_SEEK_GAP_S) return i
  }
  return 0
}

/** Index of the segment covering `seconds`. */
export function segmentIndexAt(
  segments: readonly SegmentTiming[],
  seconds: number,
): number {
  if (segments.length === 0) return 0
  let lo = 0
  let hi = segments.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((segments[mid]?.start ?? 0) <= seconds) lo = mid
    else hi = mid - 1
  }
  return lo
}

function normalizeKeyframes(
  raw: readonly number[],
  durationSeconds: number,
): number[] | null {
  if (raw.length === 0 || durationSeconds <= 0) return null
  const sorted = [...raw].sort((a, b) => a - b)
  const base = sorted[0] ?? 0
  const deduped: number[] = []
  for (const time of sorted) {
    const rel = Math.max(0, time - base)
    if (rel >= durationSeconds) break
    const prev = deduped.at(-1)
    if (prev === undefined || rel - prev >= 0.001) {
      deduped.push(rel)
    }
  }
  if (deduped.length === 0) return null
  // Force index 0 to start at 0 so the playlist covers the whole file from 0.
  deduped[0] = 0
  if (durationSeconds / deduped.length < MIN_AVG_GOP_S) return null
  return deduped
}

async function readSlice(
  file: FileHandle,
  offset: number,
  length: number,
): Promise<Buffer> {
  const buf = Buffer.allocUnsafe(length)
  let read = 0
  while (read < length) {
    const { bytesRead } = await file.read(
      buf,
      read,
      length - read,
      offset + read,
    )
    if (bytesRead === 0) return buf.subarray(0, read)
    read += bytesRead
  }
  return buf
}

/** Extract exact video keyframe PTS timestamps from an MP4/MOV `moov` box. */
export async function readMp4Keyframes(
  path: string,
  durationSeconds: number,
): Promise<number[] | null> {
  const file = await open(path, "r")
  try {
    const { size } = await file.stat()
    const header = Buffer.alloc(16)
    let offset = 0
    let moovBuf: Buffer | null = null
    while (offset + 8 <= size) {
      const { bytesRead } = await file.read(header, 0, 16, offset)
      if (bytesRead < 8) break
      let length = header.readUInt32BE(0)
      const type = header.toString("latin1", 4, 8)
      if (length === 1) {
        if (bytesRead < 16) break
        length = Number(header.readBigUInt64BE(8))
      } else if (length === 0) {
        length = size - offset
      }
      if (length < 8 || offset + length > size) break
      if (type === "moov") {
        if (length > MAX_MOOV_BYTES) return null
        moovBuf = await readSlice(file, offset, length)
        break
      }
      offset += length
    }
    if (!moovBuf) return null
    const moov = [...boxes(moovBuf)].find((box) => box.type === "moov")
    if (!moov) return null
    for (const trak of children(moovBuf, moov, "trak")) {
      const mdia = child(moovBuf, trak, "mdia")
      const hdlr = mdia && child(moovBuf, mdia, "hdlr")
      const mdhd = mdia && child(moovBuf, mdia, "mdhd")
      const minf = mdia && child(moovBuf, mdia, "minf")
      const stbl = minf && child(moovBuf, minf, "stbl")
      if (!hdlr || !mdhd || !stbl) continue
      if (
        moovBuf.toString("latin1", hdlr.start + 8, hdlr.start + 12) !== "vide"
      )
        continue
      const v1 = moovBuf[mdhd.start] === 1
      const timescale = moovBuf.readUInt32BE(mdhd.start + (v1 ? 20 : 12))
      if (timescale <= 0) return null
      const stss = child(moovBuf, stbl, "stss")
      const stts = child(moovBuf, stbl, "stts")
      if (!stss || !stts) return null
      const ctts = child(moovBuf, stbl, "ctts")

      const syncCount =
        stss.end - stss.start >= 8 ? moovBuf.readUInt32BE(stss.start + 4) : 0
      if (syncCount === 0 || stss.start + 8 + syncCount * 4 > stss.end) {
        return null
      }
      const syncSamples: number[] = []
      for (let i = 0; i < syncCount; i++) {
        syncSamples.push(moovBuf.readUInt32BE(stss.start + 8 + i * 4))
      }
      syncSamples.sort((a, b) => a - b)

      const sttsCount =
        stts.end - stts.start >= 8 ? moovBuf.readUInt32BE(stts.start + 4) : 0
      if (stts.start + 8 + sttsCount * 8 > stts.end) return null

      const cttsVersion = ctts ? (moovBuf[ctts.start] ?? 0) : 0
      const cttsCount =
        ctts && ctts.end - ctts.start >= 8
          ? moovBuf.readUInt32BE(ctts.start + 4)
          : 0
      const hasCtts =
        ctts !== undefined &&
        cttsCount > 0 &&
        ctts.start + 8 + cttsCount * 8 <= ctts.end

      // Walk stts and ctts in lockstep to compute PTS at each sync sample.
      let syncCursor = 0
      let sampleIndex = 1
      let dts = 0
      let sttsIdx = 0
      let sttsRem = 0
      let sttsDelta = 0
      let cttsIdx = 0
      let cttsRem = 0
      let cttsOffset = 0
      const times: number[] = []

      while (syncCursor < syncSamples.length) {
        const target = syncSamples[syncCursor]
        if (target === undefined || target < sampleIndex) {
          syncCursor++
          continue
        }
        // Advance stts and ctts to `target`.
        while (sampleIndex <= target) {
          if (sttsRem === 0) {
            if (sttsIdx >= sttsCount) return null
            const base = stts.start + 8 + sttsIdx * 8
            sttsRem = moovBuf.readUInt32BE(base)
            sttsDelta = moovBuf.readUInt32BE(base + 4)
            sttsIdx++
            if (sttsRem === 0) continue
          }
          if (hasCtts && cttsRem === 0) {
            if (cttsIdx < cttsCount) {
              const base = ctts.start + 8 + cttsIdx * 8
              cttsRem = moovBuf.readUInt32BE(base)
              cttsOffset =
                cttsVersion === 1
                  ? moovBuf.readInt32BE(base + 4)
                  : moovBuf.readUInt32BE(base + 4)
              cttsIdx++
              if (cttsRem === 0) continue
            } else {
              cttsOffset = 0
              cttsRem = Number.MAX_SAFE_INTEGER
            }
          }
          if (sampleIndex === target) {
            times.push((dts + cttsOffset) / timescale)
            break
          }
          const need = target - sampleIndex
          const step = hasCtts
            ? Math.min(need, sttsRem, cttsRem)
            : Math.min(need, sttsRem)
          dts += step * sttsDelta
          sampleIndex += step
          sttsRem -= step
          if (hasCtts) cttsRem -= step
        }
        syncCursor++
      }
      return normalizeKeyframes(times, durationSeconds)
    }
    return null
  } finally {
    await file.close()
  }
}

// ---- EBML / Matroska index reader ----

const EBML_SEGMENT = 0x18538067
const EBML_SEEK_HEAD = 0x114d9b74
const EBML_SEEK = 0x4dbb
const EBML_SEEK_ID = 0x53ab
const EBML_SEEK_POS = 0x53ac
const EBML_INFO = 0x1549a966
const EBML_TIMESTAMP_SCALE = 0x2ad7b1
const EBML_TRACKS = 0x1654ae6b
const EBML_TRACK_ENTRY = 0xae
const EBML_TRACK_NUMBER = 0xd7
const EBML_TRACK_TYPE = 0x83
const EBML_CLUSTER = 0x1f43b675
const EBML_CUES = 0x1c53bb6b
const EBML_CUE_POINT = 0xbb
const EBML_CUE_TIME = 0xb3
const EBML_CUE_TRACK_POSITIONS = 0xb7
const EBML_CUE_TRACK = 0xf7

type EbmlHeader = {
  id: number
  size: number | null
  headerLength: number
}

function readEbmlHeader(buf: Buffer, offset: number): EbmlHeader | null {
  if (offset >= buf.length) return null
  const firstId = buf[offset] ?? 0
  if (firstId === 0) return null
  let idLen = 1
  let mask = 0x80
  while (idLen <= 4 && (firstId & mask) === 0) {
    idLen++
    mask >>= 1
  }
  if (idLen > 4 || offset + idLen >= buf.length) return null
  let id = 0
  for (let i = 0; i < idLen; i++) {
    id = id * 256 + (buf[offset + i] ?? 0)
  }

  const sizeStart = offset + idLen
  const firstSize = buf[sizeStart] ?? 0
  if (firstSize === 0) return null
  let sizeLen = 1
  let sizeMask = 0x80
  while (sizeLen <= 8 && (firstSize & sizeMask) === 0) {
    sizeLen++
    sizeMask >>= 1
  }
  if (sizeLen > 8 || sizeStart + sizeLen > buf.length) return null
  const firstVal = firstSize & (sizeMask - 1)
  let size = firstVal
  let allOnes = firstVal === sizeMask - 1
  for (let i = 1; i < sizeLen; i++) {
    const byte = buf[sizeStart + i] ?? 0
    size = size * 256 + byte
    if (byte !== 0xff) allOnes = false
  }
  return {
    id,
    size: allOnes ? null : size,
    headerLength: idLen + sizeLen,
  }
}

function readEbmlUint(buf: Buffer, start: number, end: number): number {
  let value = 0
  for (let i = start; i < end; i++) {
    value = value * 256 + (buf[i] ?? 0)
  }
  return value
}

function* ebmlChildren(
  buf: Buffer,
  from = 0,
  to = buf.length,
): Generator<{ id: number; start: number; end: number }> {
  let cursor = from
  while (cursor < to) {
    const hdr = readEbmlHeader(buf, cursor)
    if (!hdr) return
    const start = cursor + hdr.headerLength
    const end = hdr.size === null ? to : Math.min(to, start + hdr.size)
    if (end < start) return
    yield { id: hdr.id, start, end }
    cursor = end
  }
}

async function readEbmlElementAt(
  file: FileHandle,
  fileSize: number,
  offset: number,
): Promise<{ id: number; data: Buffer } | null> {
  if (offset < 0 || offset + 2 > fileSize) return null
  const probe = await readSlice(file, offset, Math.min(16, fileSize - offset))
  const hdr = readEbmlHeader(probe, 0)
  if (!hdr || hdr.size === null || hdr.size > MAX_EBML_SECTION_BYTES) {
    return null
  }
  const dataStart = offset + hdr.headerLength
  if (dataStart + hdr.size > fileSize) return null
  return {
    id: hdr.id,
    data: await readSlice(file, dataStart, hdr.size),
  }
}

function parseSeekHead(
  buf: Buffer,
  segmentStart: number,
  targets: Map<number, number>,
  extraSeekHeads: number[],
): void {
  for (const entry of ebmlChildren(buf)) {
    if (entry.id !== EBML_SEEK) continue
    let seekId: number | null = null
    let seekPos: number | null = null
    for (const field of ebmlChildren(buf, entry.start, entry.end)) {
      if (field.id === EBML_SEEK_ID) {
        seekId = readEbmlUint(buf, field.start, field.end)
      } else if (field.id === EBML_SEEK_POS) {
        seekPos = readEbmlUint(buf, field.start, field.end)
      }
    }
    if (seekId === null || seekPos === null) continue
    const absolute = segmentStart + seekPos
    if (seekId === EBML_SEEK_HEAD) {
      extraSeekHeads.push(absolute)
    } else if (!targets.has(seekId)) {
      targets.set(seekId, absolute)
    }
  }
}

function parseMkvTimestampScale(info: Buffer): number {
  for (const childEl of ebmlChildren(info)) {
    if (childEl.id === EBML_TIMESTAMP_SCALE) {
      return readEbmlUint(info, childEl.start, childEl.end) || 1_000_000
    }
  }
  return 1_000_000
}

function parseMkvVideoTrackNumber(tracks: Buffer): number | null {
  for (const entry of ebmlChildren(tracks)) {
    if (entry.id !== EBML_TRACK_ENTRY) continue
    let number: number | null = null
    let type: number | null = null
    for (const field of ebmlChildren(tracks, entry.start, entry.end)) {
      if (field.id === EBML_TRACK_NUMBER) {
        number = readEbmlUint(tracks, field.start, field.end)
      } else if (field.id === EBML_TRACK_TYPE) {
        type = readEbmlUint(tracks, field.start, field.end)
      }
    }
    if (type === 1 && number !== null) return number
  }
  return null
}

function parseMkvCues(
  cues: Buffer,
  videoTrack: number,
  timestampScale: number,
): number[] {
  const times: number[] = []
  for (const point of ebmlChildren(cues)) {
    if (point.id !== EBML_CUE_POINT) continue
    let cueTime: number | null = null
    let matchesVideo = false
    for (const field of ebmlChildren(cues, point.start, point.end)) {
      if (field.id === EBML_CUE_TIME) {
        cueTime = readEbmlUint(cues, field.start, field.end)
      } else if (field.id === EBML_CUE_TRACK_POSITIONS) {
        for (const pos of ebmlChildren(cues, field.start, field.end)) {
          if (pos.id === EBML_CUE_TRACK) {
            if (readEbmlUint(cues, pos.start, pos.end) === videoTrack) {
              matchesVideo = true
            }
          }
        }
      }
    }
    if (cueTime !== null && matchesVideo) {
      times.push((cueTime * timestampScale) / 1e9)
    }
  }
  return times
}

/** Extract video keyframe timestamps from an MKV/WebM `Cues` element. */
export async function readMkvCues(
  path: string,
  durationSeconds: number,
): Promise<number[] | null> {
  const file = await open(path, "r")
  try {
    const { size } = await file.stat()
    // Walk top-level EBML elements to locate Segment.
    let offset = 0
    let segmentStart: number | null = null
    let segmentEnd = size
    for (let i = 0; i < 8 && offset + 2 <= size; i++) {
      const probe = await readSlice(file, offset, Math.min(16, size - offset))
      const hdr = readEbmlHeader(probe, 0)
      if (!hdr) return null
      const dataStart = offset + hdr.headerLength
      if (hdr.id === EBML_SEGMENT) {
        segmentStart = dataStart
        segmentEnd =
          hdr.size === null ? size : Math.min(size, dataStart + hdr.size)
        break
      }
      if (hdr.size === null) return null
      offset = dataStart + hdr.size
    }
    if (segmentStart === null) return null

    const targets = new Map<number, number>()
    const extraSeekHeads: number[] = []
    const visitedSeekHeads = new Set<number>()

    // Scan leading Segment children up to the first Cluster.
    let cursor = segmentStart
    for (let i = 0; i < 24 && cursor + 2 <= segmentEnd; i++) {
      const probe = await readSlice(
        file,
        cursor,
        Math.min(16, segmentEnd - cursor),
      )
      const hdr = readEbmlHeader(probe, 0)
      if (!hdr || hdr.id === EBML_CLUSTER) break
      if (hdr.size === null) break
      const next = cursor + hdr.headerLength + hdr.size
      if (
        hdr.id === EBML_INFO ||
        hdr.id === EBML_TRACKS ||
        hdr.id === EBML_CUES
      ) {
        if (!targets.has(hdr.id)) targets.set(hdr.id, cursor)
      } else if (hdr.id === EBML_SEEK_HEAD) {
        visitedSeekHeads.add(cursor)
        const el = await readEbmlElementAt(file, size, cursor)
        if (el) parseSeekHead(el.data, segmentStart, targets, extraSeekHeads)
      }
      cursor = next
    }

    // Follow any chained SeekHead (commonly placed at the end before Cues).
    for (const headOffset of extraSeekHeads.slice(0, 4)) {
      if (visitedSeekHeads.has(headOffset)) continue
      visitedSeekHeads.add(headOffset)
      const el = await readEbmlElementAt(file, size, headOffset)
      if (el && el.id === EBML_SEEK_HEAD) {
        parseSeekHead(el.data, segmentStart, targets, extraSeekHeads)
      }
    }

    const cuesOffset = targets.get(EBML_CUES)
    const tracksOffset = targets.get(EBML_TRACKS)
    if (cuesOffset === undefined || tracksOffset === undefined) return null

    const [infoEl, tracksEl, cuesEl] = await Promise.all([
      targets.has(EBML_INFO)
        ? readEbmlElementAt(file, size, targets.get(EBML_INFO) ?? 0)
        : null,
      readEbmlElementAt(file, size, tracksOffset),
      readEbmlElementAt(file, size, cuesOffset),
    ])
    if (!tracksEl || !cuesEl) return null
    const timestampScale = infoEl
      ? parseMkvTimestampScale(infoEl.data)
      : 1_000_000
    const videoTrack = parseMkvVideoTrackNumber(tracksEl.data)
    if (videoTrack === null) return null
    const rawTimes = parseMkvCues(cuesEl.data, videoTrack, timestampScale)
    return normalizeKeyframes(rawTimes, durationSeconds)
  } finally {
    await file.close()
  }
}

const SpotCheckPackets = t.object({
  packets: t
    .array(
      t.object({
        pts_time: t.coerce.number().optional().catch(undefined),
        flags: t.string().optional().catch(undefined),
      }),
    )
    .catch([]),
  format: t
    .object({ start_time: t.coerce.number().optional().catch(undefined) })
    .optional()
    .catch(undefined),
})

/**
 * Spot-check the first ~15s of an MKV with ffprobe to ensure `Cues` includes
 * every video keyframe (no unlisted mid-cluster keyframes that would split an
 * extra HLS segment).
 */
async function verifyMkvCues(
  path: string,
  probe: MediaProbe,
  cues: readonly number[],
  ffprobePath: string,
): Promise<boolean> {
  if (!probe.video) return false
  const lines: string[] = []
  try {
    await runProcess({
      name: "ffprobe",
      command: ffprobePath,
      args: [
        "-v",
        "error",
        ...(probe.format.startSeconds != null ? ["-nofind_stream_info"] : []),
        "-print_format",
        "json",
        "-select_streams",
        String(probe.video.index),
        "-read_intervals",
        `0%+${SPOT_CHECK_WINDOW_S}`,
        "-show_entries",
        "packet=pts_time,flags:format=start_time",
        path,
      ],
      timeoutMs: SPOT_CHECK_TIMEOUT_MS,
      onStdoutLine: (line) => lines.push(line),
    })
  } catch {
    return false
  }
  let json
  try {
    json = JSON.parse(lines.join("\n"))
  } catch {
    return false
  }
  const parsed = SpotCheckPackets.parse(json)
  const startOffset =
    probe.format.startSeconds ?? parsed.format?.start_time ?? 0
  const actual = parsed.packets
    .filter((packet) => packet.flags?.startsWith("K"))
    .flatMap((packet) =>
      packet.pts_time === undefined
        ? []
        : [Math.max(0, packet.pts_time - startOffset)],
    )
    .sort((a, b) => a - b)
  if (actual.length === 0) return false
  const base = actual[0] ?? 0
  const windowLimit = SPOT_CHECK_WINDOW_S - 1
  const actualInWindow: number[] = []
  for (const t of actual) {
    const rel = Math.max(0, t - base)
    if (rel > windowLimit) break
    const prev = actualInWindow.at(-1)
    if (prev === undefined || rel - prev >= 0.001) actualInWindow.push(rel)
  }
  const cuesInWindow = cues.filter((t) => t <= windowLimit)
  if (actualInWindow.length !== cuesInWindow.length) return false
  return actualInWindow.every(
    (t, i) => Math.abs(t - (cuesInWindow[i] ?? 0)) <= SPOT_CHECK_TOLERANCE_S,
  )
}

/**
 * Exact video keyframe timestamps for `item` (relative to 0), or null when the
 * container lacks a fast, complete keyframe index for HLS remuxing.
 */
export async function keyframeIndex(
  item: Pick<MediaItemRow, "path">,
  info: Pick<Stats, "size" | "mtimeMs">,
  probe: MediaProbe,
  ffprobePath: string,
): Promise<readonly number[] | null> {
  const duration = probe.format.durationSeconds
  if (!probe.video || !duration || duration <= 0) return null
  const key = `${item.path}:${info.size}:${info.mtimeMs}`
  const cached = cacheGet(key)
  if (cached !== undefined) return cached

  const formats = probe.format.name.split(",")
  let keyframes: number[] | null = null
  try {
    if (formats.includes("mp4") || formats.includes("mov")) {
      keyframes = await readMp4Keyframes(item.path, duration)
    } else if (formats.includes("matroska") || formats.includes("webm")) {
      const cues = await readMkvCues(item.path, duration)
      if (cues && (await verifyMkvCues(item.path, probe, cues, ffprobePath))) {
        keyframes = cues
      }
    }
  } catch {
    keyframes = null
  }
  cacheSet(key, keyframes)
  return keyframes
}
