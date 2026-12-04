/*
 * Minimal ISO BMFF `moov` parser that turns a fragmented MP4 init segment
 * into RFC 6381 MIME type strings for `MediaSource.addSourceBuffer`.
 */

type Box = { type: string; start: number; end: number }

const MAX_U32 = 4_294_967_296
const VISUAL_ENTRY_HEADER = 78

function readU16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0)
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (((bytes[offset] ?? 0) << 24) |
      ((bytes[offset + 1] ?? 0) << 16) |
      ((bytes[offset + 2] ?? 0) << 8) |
      (bytes[offset + 3] ?? 0)) >>>
    0
  )
}

function fourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset] ?? 0,
    bytes[offset + 1] ?? 0,
    bytes[offset + 2] ?? 0,
    bytes[offset + 3] ?? 0,
  )
}

function hex2(value: number): string {
  return value.toString(16).padStart(2, "0")
}

function dec2(value: number): string {
  return String(value).padStart(2, "0")
}

function reverseBits32(value: number): number {
  let out = 0
  let v = value >>> 0
  for (let i = 0; i < 32; i++) {
    out = ((out << 1) | (v & 1)) >>> 0
    v >>>= 1
  }
  return out >>> 0
}

function boxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const list: Box[] = []
  let offset = from
  while (offset + 8 <= to) {
    let size = readU32(bytes, offset)
    const type = fourCC(bytes, offset + 4)
    let header = 8
    if (size === 1) {
      if (offset + 16 > to) break
      size = readU32(bytes, offset + 8) * MAX_U32 + readU32(bytes, offset + 12)
      header = 16
    } else if (size === 0) {
      size = to - offset
    }
    if (size < header || offset + size > to) break
    list.push({ type, start: offset + header, end: offset + size })
    offset += size
  }
  return list
}

function child(bytes: Uint8Array, parent: Box, type: string): Box | undefined {
  return boxes(bytes, parent.start, parent.end).find((box) => box.type === type)
}

function children(bytes: Uint8Array, parent: Box, type: string): Box[] {
  return boxes(bytes, parent.start, parent.end).filter(
    (box) => box.type === type,
  )
}

/** Locate a complete top-level `moov` box, or null while the init segment is still arriving. */
export function findMoov(bytes: Uint8Array): Box | null {
  return (
    boxes(bytes, 0, bytes.length).find((box) => box.type === "moov") ?? null
  )
}

function hevcCodec(
  bytes: Uint8Array,
  hvcC: Box,
  tag: "hvc1" | "hev1",
): string | null {
  if (hvcC.end - hvcC.start < 13) return null
  const b1 = bytes[hvcC.start + 1] ?? 0
  const spaces = ["", "A", "B", "C"]
  const space = spaces[(b1 >> 6) & 3] ?? ""
  const tier = (b1 & 0x20) !== 0 ? "H" : "L"
  const profile = b1 & 0x1f
  const compat = reverseBits32(readU32(bytes, hvcC.start + 2))
    .toString(16)
    .toUpperCase()
  const level = bytes[hvcC.start + 12] ?? 0
  const constraints: number[] = []
  for (let i = 0; i < 6; i++) {
    constraints.push(bytes[hvcC.start + 6 + i] ?? 0)
  }
  while (constraints.length > 0 && constraints.at(-1) === 0) {
    constraints.pop()
  }
  const suffix =
    constraints.length > 0
      ? `.${constraints.map((byte) => hex2(byte).toUpperCase()).join(".")}`
      : ""
  return `${tag}.${space}${profile}.${compat}.${tier}${level}${suffix}`
}

function visualCodecs(bytes: Uint8Array, entry: Box): string[] {
  const inner =
    entry.start + VISUAL_ENTRY_HEADER <= entry.end
      ? boxes(bytes, entry.start + VISUAL_ENTRY_HEADER, entry.end)
      : []
  switch (entry.type) {
    case "avc1":
    case "avc3": {
      const avcC = inner.find((box) => box.type === "avcC")
      if (!avcC || avcC.end - avcC.start < 4) return []
      const profile = hex2(bytes[avcC.start + 1] ?? 0)
      const compat = hex2(bytes[avcC.start + 2] ?? 0)
      const level = hex2(bytes[avcC.start + 3] ?? 0)
      return [`${entry.type}.${profile}${compat}${level}`]
    }
    case "hvc1":
    case "hev1":
    case "dvh1":
    case "dvhe": {
      const candidates: string[] = []
      if (entry.type === "dvh1" || entry.type === "dvhe") {
        const dvcC = inner.find(
          (box) => box.type === "dvcC" || box.type === "dvvC",
        )
        if (dvcC && dvcC.end - dvcC.start >= 4) {
          const b2 = bytes[dvcC.start + 2] ?? 0
          const b3 = bytes[dvcC.start + 3] ?? 0
          const dvProfile = (b2 >> 1) & 0x7f
          const dvLevel = ((b2 & 1) << 5) | ((b3 >> 3) & 0x1f)
          candidates.push(`${entry.type}.${dec2(dvProfile)}.${dec2(dvLevel)}`)
        }
      }
      const hvcC = inner.find((box) => box.type === "hvcC")
      const base =
        hvcC && hevcCodec(bytes, hvcC, entry.type === "hev1" ? "hev1" : "hvc1")
      if (base) candidates.push(base)
      return candidates
    }
    case "av01": {
      const av1C = inner.find((box) => box.type === "av1C")
      if (!av1C || av1C.end - av1C.start < 4) return []
      const b1 = bytes[av1C.start + 1] ?? 0
      const b2 = bytes[av1C.start + 2] ?? 0
      const profile = (b1 >> 5) & 7
      const level = b1 & 0x1f
      const tier = (b2 & 0x80) !== 0 ? "H" : "M"
      const bitDepth = (b2 & 0x40) !== 0 ? ((b2 & 0x20) !== 0 ? 12 : 10) : 8
      return [`av01.${profile}.${dec2(level)}${tier}.${dec2(bitDepth)}`]
    }
    case "vp09": {
      const vpcC = inner.find((box) => box.type === "vpcC")
      if (!vpcC || vpcC.end - vpcC.start < 8) return []
      const profile = bytes[vpcC.start + 4] ?? 0
      const level = bytes[vpcC.start + 5] ?? 0
      const bitDepth = ((bytes[vpcC.start + 6] ?? 0) >> 4) & 0xf
      return [`vp09.${dec2(profile)}.${dec2(level)}.${dec2(bitDepth)}`]
    }
    case "vp08":
      return ["vp8"]
    default:
      return []
  }
}

function readDescriptorLength(
  bytes: Uint8Array,
  offset: number,
  end: number,
): { length: number; next: number } | null {
  let length = 0
  let cursor = offset
  for (let i = 0; i < 4; i++) {
    if (cursor >= end) return null
    const byte = bytes[cursor++] ?? 0
    length = (length << 7) | (byte & 0x7f)
    if ((byte & 0x80) === 0) return { length, next: cursor }
  }
  return { length, next: cursor }
}

function mp4aCodecs(bytes: Uint8Array, esds: Box): string[] {
  // FullBox header: 4 bytes version + flags.
  let cursor = esds.start + 4
  const end = esds.end
  let oti: number | null = null
  let aot: number | null = null
  while (cursor < end) {
    const tag = bytes[cursor++] ?? 0
    const parsed = readDescriptorLength(bytes, cursor, end)
    if (!parsed) break
    cursor = parsed.next
    const descEnd = Math.min(end, cursor + parsed.length)
    if (tag === 0x03) {
      // ES_Descriptor: ES_ID (2) + flags (1) + optional fields, then children.
      if (cursor + 3 > descEnd) break
      const flags = bytes[cursor + 2] ?? 0
      cursor += 3
      if ((flags & 0x80) !== 0) cursor += 2
      if ((flags & 0x40) !== 0) cursor += 1 + (bytes[cursor] ?? 0)
      if ((flags & 0x20) !== 0) cursor += 2
      continue
    }
    if (tag === 0x04) {
      // DecoderConfigDescriptor: objectTypeIndication (1) + 12 bytes, then children.
      if (cursor + 13 > descEnd) break
      oti = bytes[cursor] ?? 0
      cursor += 13
      continue
    }
    if (tag === 0x05) {
      // DecoderSpecificInfo: 5-bit audioObjectType (extended if 31).
      if (cursor < descEnd) {
        const b0 = bytes[cursor] ?? 0
        const first = (b0 >> 3) & 0x1f
        if (first === 31 && cursor + 1 < descEnd) {
          const b1 = bytes[cursor + 1] ?? 0
          aot = 32 + (((b0 & 7) << 3) | ((b1 >> 5) & 7))
        } else {
          aot = first
        }
      }
      break
    }
    cursor = descEnd
  }
  if (oti === 0x40) return [`mp4a.40.${aot ?? 2}`]
  if (oti === 0x6b || oti === 0x69) {
    return [`mp4a.${hex2(oti).toUpperCase()}`, "mp3"]
  }
  if (oti !== null) return [`mp4a.${hex2(oti)}`]
  return ["mp4a.40.2"]
}

function audioCodecs(bytes: Uint8Array, entry: Box): string[] {
  const version =
    entry.start + 10 <= entry.end ? readU16(bytes, entry.start + 8) : 0
  const header = version === 1 ? 44 : version === 2 ? 64 : 28
  const inner =
    entry.start + header <= entry.end
      ? boxes(bytes, entry.start + header, entry.end)
      : []
  switch (entry.type) {
    case "mp4a": {
      const esds = inner.find((box) => box.type === "esds")
      return esds ? mp4aCodecs(bytes, esds) : ["mp4a.40.2"]
    }
    case "Opus":
      return ["opus"]
    case "ac-3":
      return ["ac-3"]
    case "ec-3":
      return ["ec-3"]
    case "fLaC":
      return ["flac", "fLaC"]
    case "alac":
      return ["alac"]
    case ".mp3":
    case "mp3 ":
      return ["mp3", "mp4a.6B"]
    default:
      return []
  }
}

/**
 * Candidate MSE MIME strings for the tracks declared in `moov`, ordered from
 * most specific to fallback spellings. Empty when a track's codec is unknown.
 */
export function fmp4MimeCandidates(bytes: Uint8Array, moov: Box): string[] {
  let hasVideo = false
  const trackCandidates: string[][] = []
  for (const trak of children(bytes, moov, "trak")) {
    const mdia = child(bytes, trak, "mdia")
    const hdlr = mdia && child(bytes, mdia, "hdlr")
    const minf = mdia && child(bytes, mdia, "minf")
    const stbl = minf && child(bytes, minf, "stbl")
    const stsd = stbl && child(bytes, stbl, "stsd")
    if (!hdlr || !stsd || hdlr.start + 12 > hdlr.end) continue
    const handler = fourCC(bytes, hdlr.start + 8)
    if (handler !== "vide" && handler !== "soun") continue
    if (handler === "vide") hasVideo = true
    const entry = boxes(bytes, stsd.start + 8, stsd.end)[0]
    if (!entry) return []
    const codecs =
      handler === "vide"
        ? visualCodecs(bytes, entry)
        : audioCodecs(bytes, entry)
    if (codecs.length === 0) return []
    trackCandidates.push(codecs)
  }
  if (trackCandidates.length === 0) return []
  const container = hasVideo ? "video/mp4" : "audio/mp4"
  let combos: string[][] = [[]]
  for (const options of trackCandidates) {
    combos = combos.flatMap((prefix) =>
      options.map((codec) => [...prefix, codec]),
    )
  }
  return combos.map((codecs) => `${container}; codecs="${codecs.join(", ")}"`)
}
