import assert from "node:assert/strict"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import {
  readMkvCues,
  readMp4Keyframes,
  seekStartIndex,
  segmentIndexAt,
  segmentTimings,
} from "./keyframe-index"

function mp4Box(type: string, ...payloads: Buffer[]): Buffer {
  const body = Buffer.concat(payloads)
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + body.length, 0)
  header.write(type, 4, 4, "latin1")
  return Buffer.concat([header, body])
}

function u32(value: number): Buffer {
  const buf = Buffer.alloc(4)
  buf.writeUInt32BE(value >>> 0, 0)
  return buf
}

function i32(value: number): Buffer {
  const buf = Buffer.alloc(4)
  buf.writeInt32BE(value, 0)
  return buf
}

function ebmlVint(value: number): Buffer {
  if (value < 0x7f) return Buffer.from([0x80 | value])
  if (value < 0x3fff) {
    return Buffer.from([0x40 | (value >> 8), value & 0xff])
  }
  return Buffer.from([0x20 | (value >> 16), (value >> 8) & 0xff, value & 0xff])
}

function ebmlEl(idBytes: number[], payload: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(idBytes),
    ebmlVint(payload.length),
    payload,
  ])
}

function ebmlUint(value: number): Buffer {
  if (value === 0) return Buffer.from([0])
  const bytes: number[] = []
  let v = value
  while (v > 0) {
    bytes.unshift(v & 0xff)
    v = Math.floor(v / 256)
  }
  return Buffer.from(bytes)
}

test("segmentTimings, seekStartIndex, and segmentIndexAt handle variable GOPs and short gaps", () => {
  const segments = segmentTimings([0, 5, 10, 10.125, 15], 20)
  assert.deepEqual(segments, [
    { start: 0, duration: 5 },
    { start: 5, duration: 5 },
    { start: 10, duration: 0.125 },
    { start: 10.125, duration: 4.875 },
    { start: 15, duration: 5 },
  ])
  // Segment 2 has a 0.125s gap (< 0.25s), so seeking steps back to segment 1.
  assert.equal(seekStartIndex(segments, 2), 1)
  assert.equal(seekStartIndex(segments, 3), 3)
  assert.equal(seekStartIndex(segments, 0), 0)

  assert.equal(segmentIndexAt(segments, 0), 0)
  assert.equal(segmentIndexAt(segments, 4.99), 0)
  assert.equal(segmentIndexAt(segments, 5), 1)
  assert.equal(segmentIndexAt(segments, 10.1), 2)
  assert.equal(segmentIndexAt(segments, 12.5), 3)
  assert.equal(segmentIndexAt(segments, 19.9), 4)
})

test("readMp4Keyframes extracts PTS keyframes using stss, stts, and ctts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "matinee-kf-mp4-"))
  try {
    // 24fps (timescale 24000, delta 1000), B-frame ctts offset +2000 on every frame.
    // Sync samples: 1 (0s), 37 (1.5s), 102 (4.2083s), 241 (10s).
    const hdlr = mp4Box(
      "hdlr",
      u32(0),
      u32(0),
      Buffer.from("vide", "latin1"),
      Buffer.alloc(12),
    )
    const mdhd = mp4Box("mdhd", u32(0), u32(0), u32(0), u32(24000), u32(0))
    const stts = mp4Box("stts", u32(0), u32(1), u32(360), u32(1000))
    const ctts = mp4Box("ctts", u32(0x01000000), u32(1), u32(360), i32(2000))
    const stss = mp4Box(
      "stss",
      u32(0),
      u32(4),
      u32(1),
      u32(37),
      u32(102),
      u32(241),
    )
    const moov = mp4Box(
      "moov",
      mp4Box(
        "trak",
        mp4Box(
          "mdia",
          mdhd,
          hdlr,
          mp4Box("minf", mp4Box("stbl", stts, ctts, stss)),
        ),
      ),
    )
    const file = join(dir, "sample.mp4")
    await writeFile(
      file,
      Buffer.concat([
        mp4Box("ftyp", Buffer.from("isom", "latin1")),
        mp4Box("mdat", Buffer.alloc(64)),
        moov,
      ]),
    )
    const keyframes = await readMp4Keyframes(file, 15)
    assert.ok(keyframes)
    assert.equal(keyframes.length, 4)
    assert.equal(keyframes[0], 0)
    assert.ok(Math.abs((keyframes[1] ?? 0) - 1.5) < 0.001)
    assert.ok(Math.abs((keyframes[2] ?? 0) - 101 / 24) < 0.001)
    assert.ok(Math.abs((keyframes[3] ?? 0) - 10) < 0.001)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("readMkvCues follows SeekHead to Cues and filters to the video track", async () => {
  const dir = await mkdtemp(join(tmpdir(), "matinee-kf-mkv-"))
  try {
    const ebmlHeader = ebmlEl([0x1a, 0x45, 0xdf, 0xa3], Buffer.alloc(4))
    const info = ebmlEl(
      [0x15, 0x49, 0xa9, 0x66],
      ebmlEl([0x2a, 0xd7, 0xb1], ebmlUint(1_000_000)),
    )
    const tracks = ebmlEl(
      [0x16, 0x54, 0xae, 0x6b],
      Buffer.concat([
        ebmlEl(
          [0xae],
          Buffer.concat([
            ebmlEl([0xd7], ebmlUint(1)),
            ebmlEl([0x83], ebmlUint(1)),
          ]),
        ),
        ebmlEl(
          [0xae],
          Buffer.concat([
            ebmlEl([0xd7], ebmlUint(2)),
            ebmlEl([0x83], ebmlUint(2)),
          ]),
        ),
      ]),
    )
    const cluster = ebmlEl([0x1f, 0x43, 0xb6, 0x75], Buffer.alloc(64))
    const cuePoint = (ms: number, track: number) =>
      ebmlEl(
        [0xbb],
        Buffer.concat([
          ebmlEl([0xb3], ebmlUint(ms)),
          ebmlEl([0xb7], ebmlEl([0xf7], ebmlUint(track))),
        ]),
      )
    const cues = ebmlEl(
      [0x1c, 0x53, 0xbb, 0x6b],
      Buffer.concat([
        cuePoint(83, 1),
        cuePoint(2500, 2), // Audio cue, should be ignored.
        cuePoint(4291, 1),
        cuePoint(10583, 1),
      ]),
    )
    // Build SeekHead with exact offsets after SeekHead itself.
    const makeSeek = (idBytes: number[], pos: number) =>
      ebmlEl(
        [0x4d, 0xbb],
        Buffer.concat([
          ebmlEl([0x53, 0xab], Buffer.from(idBytes)),
          ebmlEl([0x53, 0xac], ebmlUint(pos)),
        ]),
      )
    // Measure SeekHead length with placeholder offsets, then compute exact offsets.
    const placeholder = ebmlEl(
      [0x11, 0x4d, 0x9b, 0x74],
      makeSeek([0x1c, 0x53, 0xbb, 0x6b], 0x40),
    )
    const cuesPos =
      placeholder.length + info.length + tracks.length + cluster.length
    const seekHead = ebmlEl(
      [0x11, 0x4d, 0x9b, 0x74],
      makeSeek([0x1c, 0x53, 0xbb, 0x6b], cuesPos),
    )
    assert.equal(seekHead.length, placeholder.length)
    const segment = ebmlEl(
      [0x18, 0x53, 0x80, 0x67],
      Buffer.concat([seekHead, info, tracks, cluster, cues]),
    )
    const file = join(dir, "sample.mkv")
    await writeFile(file, Buffer.concat([ebmlHeader, segment]))

    const keyframes = await readMkvCues(file, 20)
    assert.ok(keyframes)
    assert.equal(keyframes.length, 3)
    assert.equal(keyframes[0], 0)
    assert.ok(Math.abs((keyframes[1] ?? 0) - 4.208) < 0.001)
    assert.ok(Math.abs((keyframes[2] ?? 0) - 10.5) < 0.001)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
