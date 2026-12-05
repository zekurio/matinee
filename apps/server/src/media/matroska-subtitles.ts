import { open } from "node:fs/promises"
import { setImmediate } from "node:timers/promises"

import {
  ContainerError,
  EBML_ATTACHED_FILE,
  EBML_ATTACHMENTS,
  EBML_BLOCK,
  EBML_BLOCK_GROUP,
  EBML_CLUSTER,
  EBML_CLUSTER_TIMESTAMP,
  EBML_CODEC_ID,
  EBML_CONTENT_COMP_ALGO,
  EBML_CONTENT_COMPRESSION,
  EBML_CONTENT_ENCODING,
  EBML_CONTENT_ENCODING_TYPE,
  EBML_CONTENT_ENCODINGS,
  EBML_CONTENT_ENCRYPTION,
  EBML_CUE_CLUSTER_POSITION,
  EBML_CUE_POINT,
  EBML_CUE_RELATIVE_POSITION,
  EBML_CUE_TIME,
  EBML_CUE_TRACK,
  EBML_CUE_TRACK_POSITIONS,
  EBML_CUES,
  EBML_FILE_DATA,
  EBML_FILE_MIME_TYPE,
  EBML_FILE_NAME,
  EBML_HEADER,
  EBML_INFO,
  EBML_SEEK,
  EBML_SEEK_HEAD,
  EBML_SEEK_ID,
  EBML_SEEK_POS,
  EBML_SEGMENT,
  EBML_SIMPLE_BLOCK,
  EBML_TIMESTAMP_SCALE,
  EBML_TRACK_ENTRY,
  EBML_TRACK_NUMBER,
  EBML_TRACK_TYPE,
  EBML_TRACKS,
  ebmlChildren,
  ebmlFields,
  EbmlReader,
  encodeEbml,
  encodeEbmlUint,
  MAX_EBML_TOTAL_BYTES,
  readEbmlUint,
  readVint,
  requiredEbmlField,
} from "./ebml"

export { ContainerError }

export async function matroskaFonts(path: string): Promise<Buffer[]> {
  const file = await open(path, "r")
  try {
    const reader = new EbmlReader(file, (await file.stat()).size)
    const ebml = await reader.header(0)
    if (ebml.id !== EBML_HEADER) return []
    const segment = await reader.header(ebml.end)
    if (segment.id !== EBML_SEGMENT) return []
    const pending = [segment.start]
    const visited = new Set<number>()
    while (pending.length && visited.size < 32) {
      const at = pending.pop()
      if (at === undefined || visited.has(at)) continue
      visited.add(at)
      const seek = await reader.payload(at, EBML_SEEK_HEAD)
      for (const entry of ebmlChildren(seek)) {
        if (entry.id !== EBML_SEEK) continue
        const values = ebmlFields(seek.subarray(entry.start, entry.end))
        const id = readEbmlUint(requiredEbmlField(values, EBML_SEEK_ID))
        const offset =
          segment.start + readEbmlUint(requiredEbmlField(values, EBML_SEEK_POS))
        if (id === EBML_SEEK_HEAD) pending.push(offset)
        if (id !== EBML_ATTACHMENTS) continue
        const attachments = await reader.payload(offset, id)
        const fonts: Buffer[] = []
        let total = 0
        for (const child of ebmlChildren(attachments)) {
          if (child.id !== EBML_ATTACHED_FILE) continue
          const attachment = ebmlFields(
            attachments.subarray(child.start, child.end),
          )
          const name = requiredEbmlField(attachment, EBML_FILE_NAME).toString(
            "utf8",
          )
          const mime = requiredEbmlField(
            attachment,
            EBML_FILE_MIME_TYPE,
          ).toString("utf8")
          if (
            !/\.(ttf|otf|woff2?)$/i.test(name) ||
            !/^(font\/(ttf|otf|woff2?)|application\/(x-truetype-font|vnd.ms-opentype|font-sfnt|font-woff|x-font-ttf))$/i.test(
              mime,
            )
          )
            continue
          const data = requiredEbmlField(attachment, EBML_FILE_DATA)
          total += data.length
          if (
            fonts.length >= 32 ||
            data.length > 8 * 1024 * 1024 ||
            total > 24 * 1024 * 1024
          )
            continue
          fonts.push(data)
        }
        return fonts
      }
    }
    return []
  } catch {
    return []
  } finally {
    await file.close()
  }
}

/**
 * Make a tiny Matroska input from an indexed subtitle track. Keeping the
 * original TrackEntry and blocks lets ffmpeg handle ASS, PGS, lacing and
 * ContentEncodings without duplicating its decoders. Null means use the
 * ordinary demuxer instead. Reads run in bounded, offset-ordered windows.
 */
export async function indexedSubtitle(
  path: string,
  stream: number,
): Promise<{ bytes: Buffer; bytesRead: number } | null> {
  return indexedSubtitles(path, [stream])
}

/** Read several tracks through one SeekHead/Cues scan and ordered block pass. */
export async function indexedSubtitles(
  path: string,
  streams: number[],
  signal?: AbortSignal,
  onRead?: (bytes: number) => void,
): Promise<{ bytes: Buffer; bytesRead: number; streams: number[] } | null> {
  if (!streams.length) return null
  const file = await open(path, "r").catch(() => null)
  if (!file) return null
  let reader: EbmlReader | undefined
  try {
    reader = new EbmlReader(file, (await file.stat()).size)
    const ebml = await reader.header(0)
    if (ebml.id !== EBML_HEADER) return null
    const header = await reader.read(0, ebml.end)
    const segment = await reader.header(ebml.end)
    if (segment.id !== EBML_SEGMENT) return null
    const base = segment.start
    const locations = new Map<number, number>()
    const pending = [base]
    const visited = new Set<number>()
    // SeekHead can point to a second SeekHead at the end of the file.
    while (pending.length) {
      const at = pending.pop()
      if (at === undefined || visited.has(at)) continue
      if (visited.size >= 32) return null
      visited.add(at)
      const seek = await reader.payload(at, EBML_SEEK_HEAD)
      for (const entry of ebmlChildren(seek)) {
        if (entry.id !== EBML_SEEK) continue
        const values = ebmlFields(seek.subarray(entry.start, entry.end))
        const id = readEbmlUint(requiredEbmlField(values, EBML_SEEK_ID))
        const offset =
          base + readEbmlUint(requiredEbmlField(values, EBML_SEEK_POS))
        locations.set(id, offset)
        if (id === EBML_SEEK_HEAD) pending.push(offset)
      }
    }
    const tracks = await reader.payload(
      locations.get(EBML_TRACKS) ?? -1,
      EBML_TRACKS,
    )
    const entries = ebmlChildren(tracks).filter(
      (entry) => entry.id === EBML_TRACK_ENTRY,
    )
    const selected = new Map<number, { entry: Buffer; stream: number }>()
    tracks: for (const stream of streams) {
      const track = entries[stream]
      if (!track) continue
      const entry = tracks.subarray(track.start, track.end)
      const values = ebmlFields(entry)
      const codec = requiredEbmlField(values, EBML_CODEC_ID).toString("utf8")
      if (
        !["S_TEXT/UTF8", "S_TEXT/ASS", "S_TEXT/SSA", "S_HDMV/PGS"].includes(
          codec,
        )
      )
        continue
      if (readEbmlUint(requiredEbmlField(values, EBML_TRACK_TYPE)) !== 17)
        continue
      const encodings = values.get(EBML_CONTENT_ENCODINGS)
      for (const encoding of encodings ? ebmlChildren(encodings) : []) {
        if (encoding.id !== EBML_CONTENT_ENCODING) continue tracks
        const config = ebmlFields(
          encodings
            ? encodings.subarray(encoding.start, encoding.end)
            : Buffer.alloc(0),
        )
        if (
          config.has(EBML_CONTENT_ENCRYPTION) ||
          readEbmlUint(
            config.get(EBML_CONTENT_ENCODING_TYPE) ?? Buffer.from([0]),
          ) !== 0
        )
          continue tracks
        const compression = config.get(EBML_CONTENT_COMPRESSION)
        if (!compression) continue tracks
        const algorithm = readEbmlUint(
          ebmlFields(compression).get(EBML_CONTENT_COMP_ALGO) ??
            Buffer.from([0]),
        )
        if (algorithm !== 0 && algorithm !== 3) continue tracks
      }
      const number = readEbmlUint(requiredEbmlField(values, EBML_TRACK_NUMBER))
      selected.set(number, { entry, stream })
    }
    const info = await reader.payload(locations.get(EBML_INFO) ?? -1, EBML_INFO)
    const scale =
      ebmlFields(info).get(EBML_TIMESTAMP_SCALE) ??
      Buffer.from([0x0f, 0x42, 0x40])
    const cues = await reader.payload(locations.get(EBML_CUES) ?? -1, EBML_CUES)
    const picks: {
      cluster: number
      relative: number
      time: number
      number: number
    }[] = []
    for (const point of ebmlChildren(cues)) {
      if (point.id !== EBML_CUE_POINT) continue
      const bytes = cues.subarray(point.start, point.end)
      const time = readEbmlUint(
        requiredEbmlField(ebmlFields(bytes), EBML_CUE_TIME),
      )
      for (const position of ebmlChildren(bytes)) {
        if (position.id !== EBML_CUE_TRACK_POSITIONS) continue
        const pos = ebmlFields(bytes.subarray(position.start, position.end))
        const number = readEbmlUint(requiredEbmlField(pos, EBML_CUE_TRACK))
        if (!selected.has(number)) continue
        picks.push({
          number,
          cluster:
            base +
            readEbmlUint(requiredEbmlField(pos, EBML_CUE_CLUSTER_POSITION)),
          relative: readEbmlUint(
            requiredEbmlField(pos, EBML_CUE_RELATIVE_POSITION),
          ),
          time,
        })
      }
    }
    if (!picks.length || picks.length > 100_000) return null
    picks.sort((a, b) => a.cluster - b.cluster || a.relative - b.relative)
    const present = new Set(picks.map((pick) => pick.number))
    const included = [...selected].filter(([number]) => present.has(number))
    const parts = [
      header,
      Buffer.from("1853806701ffffffffffffff", "hex"),
      encodeEbml(EBML_INFO, encodeEbml(EBML_TIMESTAMP_SCALE, scale)),
      encodeEbml(
        EBML_TRACKS,
        Buffer.concat(
          included.map(([, track]) =>
            encodeEbml(EBML_TRACK_ENTRY, track.entry),
          ),
        ),
      ),
    ]
    let total = parts.reduce((sum, part) => sum + part.length, 0)
    let previous = -1
    for (let first = 0; first < picks.length; first += 16) {
      if (signal) {
        signal.throwIfAborted()
        await setImmediate()
      }
      // Give the disk scheduler a bounded, offset-ordered window of reads.
      const activeReader = reader
      const batch = await Promise.all(
        picks.slice(first, first + 16).map(async (pick) => {
          const cluster = await activeReader.header(pick.cluster)
          if (cluster.id !== EBML_CLUSTER)
            throw new ContainerError("Invalid cue cluster")
          const at = cluster.start + pick.relative
          const block = await activeReader.header(at)
          if (block.id !== EBML_BLOCK_GROUP && block.id !== EBML_SIMPLE_BLOCK)
            throw new ContainerError("Invalid cue block")
          const payload = await activeReader.read(
            block.start,
            block.end - block.start,
          )
          return { pick, at, block, payload }
        }),
      )
      for (const { pick, at, block, payload } of batch) {
        if (at <= previous) return null
        previous = at
        const data =
          block.id === EBML_BLOCK_GROUP
            ? requiredEbmlField(ebmlFields(payload), EBML_BLOCK)
            : payload
        const trackNumber = readVint(data, 0)
        if (
          trackNumber.value !== pick.number ||
          data.length < trackNumber.width + 3
        )
          return null
        const time = pick.time - data.readInt16BE(trackNumber.width)
        const part = encodeEbml(
          EBML_CLUSTER,
          Buffer.concat([
            encodeEbmlUint(EBML_CLUSTER_TIMESTAMP, time),
            encodeEbml(block.id, payload),
          ]),
        )
        total += part.length
        if (total > MAX_EBML_TOTAL_BYTES) return null
        parts.push(part)
      }
    }
    return {
      bytes: Buffer.concat(parts),
      bytesRead: reader.bytesRead,
      streams: included.map(([, track]) => track.stream),
    }
  } catch {
    signal?.throwIfAborted()
    // Unsupported layouts, truncated files and read failures use ffmpeg.
    return null
  } finally {
    onRead?.(reader?.bytesRead ?? 0)
    await file.close()
  }
}
