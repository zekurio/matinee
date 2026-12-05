import type { FileHandle } from "node:fs/promises"

/*
 * Shared EBML / Matroska container reader and minimal element encoder.
 * Used by both fast MKV Cues keyframe extraction (`keyframe-index.ts`) and
 * indexed MKV subtitle/font extraction (`matroska-subtitles.ts`).
 */

export const MAX_EBML_ELEMENT_BYTES = 32 * 1024 * 1024
export const MAX_EBML_TOTAL_BYTES = 128 * 1024 * 1024

export const EBML_HEADER = 0x1a45dfa3
export const EBML_SEGMENT = 0x18538067
export const EBML_SEEK_HEAD = 0x114d9b74
export const EBML_SEEK = 0x4dbb
export const EBML_SEEK_ID = 0x53ab
export const EBML_SEEK_POS = 0x53ac
export const EBML_INFO = 0x1549a966
export const EBML_TIMESTAMP_SCALE = 0x2ad7b1
export const EBML_TRACKS = 0x1654ae6b
export const EBML_TRACK_ENTRY = 0xae
export const EBML_TRACK_NUMBER = 0xd7
export const EBML_TRACK_TYPE = 0x83
export const EBML_CODEC_ID = 0x86
export const EBML_CONTENT_ENCODINGS = 0x6d80
export const EBML_CONTENT_ENCODING = 0x6240
export const EBML_CONTENT_ENCODING_TYPE = 0x5033
export const EBML_CONTENT_COMPRESSION = 0x5034
export const EBML_CONTENT_ENCRYPTION = 0x5035
export const EBML_CONTENT_COMP_ALGO = 0x4254
export const EBML_CLUSTER = 0x1f43b675
export const EBML_CLUSTER_TIMESTAMP = 0xe7
export const EBML_BLOCK_GROUP = 0xa0
export const EBML_BLOCK = 0xa1
export const EBML_SIMPLE_BLOCK = 0xa3
export const EBML_CUES = 0x1c53bb6b
export const EBML_CUE_POINT = 0xbb
export const EBML_CUE_TIME = 0xb3
export const EBML_CUE_TRACK_POSITIONS = 0xb7
export const EBML_CUE_TRACK = 0xf7
export const EBML_CUE_CLUSTER_POSITION = 0xf1
export const EBML_CUE_RELATIVE_POSITION = 0xf0
export const EBML_ATTACHMENTS = 0x1941a469
export const EBML_ATTACHED_FILE = 0x61a7
export const EBML_FILE_NAME = 0x466e
export const EBML_FILE_MIME_TYPE = 0x4660
export const EBML_FILE_DATA = 0x465c

export type EbmlElement = {
  id: number
  start: number
  end: number
  unknownSize?: boolean
}

/** The file's structure can't be read. Its words are for the log, not for users. */
export class ContainerError extends Error {}

export type EbmlVint = {
  value: number
  width: number
  unknownSize: boolean
}

export function readVint(bytes: Buffer, at: number, isId = false): EbmlVint {
  const first = bytes[at] ?? 0
  let width = 1
  while (width <= 8 && !(first & (1 << (8 - width)))) width++
  if (width > (isId ? 4 : 8) || at + width > bytes.length) {
    throw new ContainerError("Invalid EBML integer")
  }
  // Unknown sizes are legal for Segment and Cluster. Their payloads are
  // never allocated from this sentinel; callers inspect `unknownSize`.
  if (
    !isId &&
    first === (1 << (9 - width)) - 1 &&
    bytes.subarray(at + 1, at + width).every((byte) => byte === 0xff)
  ) {
    return {
      value: Number.MAX_SAFE_INTEGER - 32,
      width,
      unknownSize: true,
    }
  }
  let value = isId ? first : first & ((1 << (8 - width)) - 1)
  for (let i = 1; i < width; i++) value = value * 256 + (bytes[at + i] ?? 0)
  if (!Number.isSafeInteger(value)) {
    throw new ContainerError("Oversized EBML integer")
  }
  return { value, width, unknownSize: false }
}

export function readEbmlElement(bytes: Buffer, at: number): EbmlElement {
  const id = readVint(bytes, at, true)
  const size = readVint(bytes, at + id.width)
  const start = at + id.width + size.width
  return {
    id: id.value,
    start,
    end: start + size.value,
    unknownSize: size.unknownSize,
  }
}

export function ebmlChildren(
  bytes: Buffer,
  from = 0,
  to = bytes.length,
): EbmlElement[] {
  const result: EbmlElement[] = []
  for (let at = from; at < to;) {
    const item = readEbmlElement(bytes, at)
    const end = item.unknownSize ? to : item.end
    if (end > to || end < item.start || result.length >= 200_000) {
      throw new ContainerError("Invalid EBML children")
    }
    result.push({ ...item, end })
    at = end
  }
  return result
}

export function readEbmlUint(bytes: Buffer): number {
  if (!bytes.length || bytes.length > 8) {
    throw new ContainerError("Invalid EBML unsigned integer")
  }
  let value = 0
  for (const byte of bytes) value = value * 256 + byte
  if (!Number.isSafeInteger(value)) {
    throw new ContainerError("Oversized EBML unsigned integer")
  }
  return value
}

export function ebmlFields(bytes: Buffer): Map<number, Buffer> {
  return new Map(
    ebmlChildren(bytes).map((item) => [
      item.id,
      bytes.subarray(item.start, item.end),
    ]),
  )
}

export function requiredEbmlField(
  map: Map<number, Buffer>,
  id: number,
): Buffer {
  const bytes = map.get(id)
  if (!bytes) throw new ContainerError("Missing Matroska field")
  return bytes
}

export function encodeEbml(id: number, bytes: Buffer): Buffer {
  const hex = id.toString(16)
  const tag = Buffer.from(hex.length % 2 === 1 ? `0${hex}` : hex, "hex")
  const size = Buffer.alloc(5)
  size[0] = 0x08
  size.writeUInt32BE(bytes.length, 1)
  return Buffer.concat([tag, size, bytes])
}

export function encodeEbmlUint(id: number, value: number): Buffer {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ContainerError("Invalid Matroska timestamp")
  }
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64BE(BigInt(value))
  return encodeEbml(id, bytes)
}

/** Bounded random-access reader for Matroska / WebM files. */
export class EbmlReader {
  bytesRead = 0
  private readonly file: FileHandle
  readonly size: number
  private readonly maxElement: number
  private readonly maxTotal: number

  constructor(
    file: FileHandle,
    size: number,
    options: { maxElement?: number; maxTotal?: number } = {},
  ) {
    this.file = file
    this.size = size
    this.maxElement = options.maxElement ?? MAX_EBML_ELEMENT_BYTES
    this.maxTotal = options.maxTotal ?? MAX_EBML_TOTAL_BYTES
  }

  async read(at: number, length: number): Promise<Buffer> {
    if (
      !Number.isSafeInteger(at) ||
      at < 0 ||
      !Number.isSafeInteger(length) ||
      length < 0 ||
      length > this.maxElement ||
      at + length > this.size ||
      this.bytesRead + length > this.maxTotal
    ) {
      throw new ContainerError("Matroska read limit")
    }
    this.bytesRead += length
    const bytes = Buffer.allocUnsafe(length)
    let done = 0
    while (done < length) {
      const result = await this.file.read(bytes, done, length - done, at + done)
      if (!result.bytesRead) {
        throw new ContainerError("Truncated Matroska file")
      }
      done += result.bytesRead
    }
    return bytes
  }

  async header(at: number): Promise<EbmlElement> {
    const bytes = await this.read(at, Math.min(16, this.size - at))
    const item = readEbmlElement(bytes, 0)
    return {
      id: item.id,
      start: at + item.start,
      end: item.unknownSize ? this.size : at + item.end,
      unknownSize: item.unknownSize,
    }
  }

  async payload(at: number, expected: number): Promise<Buffer> {
    const item = await this.header(at)
    if (item.id !== expected || item.unknownSize) {
      throw new ContainerError("Unexpected Matroska element")
    }
    return this.read(item.start, item.end - item.start)
  }
}
