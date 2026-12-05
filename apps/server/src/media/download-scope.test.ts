import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_PLAYBACK_PREFERENCES,
  DOWNLOAD_VIDEO_PRESETS,
  type DownloadSpec,
  type DownloadWishes,
  type MediaProbe,
  type PlaybackDevice,
  type VideoStream,
} from "@matinee/contracts"
import type { MediaItemRow } from "@matinee/db"

import { estimateDownloadBytes } from "./download-estimate"

// The module reaches the database settings on import; these tests never connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { scopeCells, scopeSeasons } = await import("./download-scope")

const at = new Date("2024-01-01T00:00:00Z")

const h264: VideoStream = {
  index: 0,
  codec: "h264",
  codecTag: "avc1",
  profile: "High",
  level: 41,
  width: 1920,
  height: 1080,
  frameRate: 23.976,
  bitRate: 8_000_000,
  pixelFormat: "yuv420p",
  bitDepth: 8,
  colorTransfer: "bt709",
  colorPrimaries: "bt709",
  colorSpace: "bt709",
  colorRange: "tv",
  interlaced: false,
  hdr: null,
  dolbyVisionProfile: null,
  dolbyVision: null,
  hdr10Plus: false,
  masteringDisplay: false,
  contentLightLevel: null,
}

function probeOf(video: VideoStream): MediaProbe {
  return {
    format: { name: "matroska,webm", durationSeconds: 1400, bitRate: null },
    video,
    audio: [
      {
        index: 1,
        codec: "aac",
        profile: "LC",
        channels: 2,
        channelLayout: "stereo",
        language: "eng",
        title: null,
        default: true,
      },
    ],
    subtitles: [],
  }
}

const hd = probeOf(h264)
const uhd = probeOf({
  ...h264,
  codec: "hevc",
  codecTag: "hvc1",
  profile: "Main 10",
  level: 153,
  width: 3840,
  height: 2160,
  bitRate: 30_000_000,
  bitDepth: 10,
})
const sd = probeOf({ ...h264, width: 1280, height: 720, bitRate: 3_000_000 })

function file(
  id: string,
  season: number | null,
  probe: MediaProbe | null,
  probed = probe !== null,
): MediaItemRow {
  return {
    id,
    libraryId: "library",
    folderId: "folder",
    path: `/media/Show/${id}.mkv`,
    relativePath: `Show/${id}.mkv`,
    title: id,
    titleId: "show",
    role: "main",
    edition: null,
    seasonNumber: season,
    episodeNumber: 1,
    episodeEndNumber: null,
    partNumber: null,
    linkLocked: false,
    container: "mkv",
    sizeBytes: 1_000_000_000,
    modifiedAt: at,
    fileCreatedAt: at,
    durationSeconds: null,
    probe,
    probedAt: probed ? at : null,
    probeError: null,
    createdAt: at,
    seenAt: at,
  }
}

// Plays 1080p H.264 and AAC in MP4, and takes encodes in H.264.
const device: PlaybackDevice = {
  containers: ["mp4"],
  video: [
    {
      codec: "h264",
      maxWidth: 1920,
      maxHeight: 1080,
      maxBitDepth: 8,
      profiles: ["High"],
      maxLevel: 41,
      hdr: null,
      dolbyVisionProfiles: null,
    },
  ],
  audio: ["aac"],
  streamAudio: ["aac", "opus"],
  encodeVideo: ["h264"],
  hls: true,
  selectAudio: true,
  subtitles: ["webvtt"],
  sidecarSubtitles: [],
  embeddedSubtitles: [],
  language: "en",
}

const wishes: DownloadWishes = {
  container: "mp4",
  preset: null,
  codec: null,
  keepHdr: false,
  audio: "preferred",
  audioIndices: [],
  subtitles: "used",
}

const context = {
  access: { transcode: true },
  preferences: DEFAULT_PLAYBACK_PREFERENCES,
  originalLanguage: null,
  videoCodecs: ["h264"],
  audioCodecs: ["aac", "opus"],
}

const noTranscode = {
  ...context,
  access: { transcode: false },
  videoCodecs: [],
}

const copyAll: DownloadSpec = {
  container: "mp4",
  video: { mode: "copy" },
  audio: [{ index: 1, mode: "copy" }],
  subtitles: [],
  burnIn: null,
}

function encodeAt(height: number, bitrate: number): DownloadSpec {
  return {
    ...copyAll,
    video: {
      mode: "encode",
      codec: "h264",
      maxHeight: height,
      bitrate,
      keepHdr: false,
    },
  }
}

const kinds = (
  options: { kind: string; preset: { height: number } | null }[],
) =>
  options.map((option) =>
    option.preset ? `${option.kind}:${option.preset.height}` : option.kind,
  )

test("options are the device's, every size any file fits largest first, then the files", () => {
  const { options } = scopeCells(device, wishes, [file("a", 1, hd)], context)
  // A 1080p file has no 2160p encode.
  assert.deepEqual(kinds(options), [
    "device",
    ...DOWNLOAD_VIDEO_PRESETS.filter((preset) => preset.height <= 1080).map(
      (preset) => `preset:${preset.height}`,
    ),
    "original",
  ])
  const both = scopeCells(
    device,
    wishes,
    [file("a", 1, hd), file("b", 1, uhd)],
    context,
  ).options
  assert.deepEqual(
    both.slice(1, -1).map((option) => option.preset),
    [...DOWNLOAD_VIDEO_PRESETS],
  )
})

test("a file the probe hasn't read yet is sized only as it is", () => {
  // A stale probe from before the file changed doesn't count.
  const rows = [file("a", 1, hd), file("b", 1, null), file("c", 1, uhd, false)]
  const { options, cells } = scopeCells(device, wishes, rows, context)
  for (const id of ["b", "c"]) {
    assert.deepEqual(cells.get(id), {
      probed: false,
      originalPlays: true,
      bytes: options.map((option) =>
        option.kind === "original" ? 1_000_000_000 : null,
      ),
    })
  }
  // Only the probed 1080p file adds sizes.
  assert.ok(!options.some((option) => option.preset?.height === 2160))
})

test("each probed file is sized for every option", () => {
  const { options, cells } = scopeCells(
    device,
    wishes,
    [file("a", 1, hd)],
    context,
  )
  const cell = cells.get("a")
  // Matroska isn't one of the device's containers.
  assert.equal(cell?.probed, true)
  assert.equal(cell?.originalPlays, false)
  // The file's 8 Mb/s fits 1080p at 10 Mb/s, which keeps its video.
  const kept = (option: {
    preset: { height: number; bitrate: number } | null
  }) =>
    !option.preset ||
    (option.preset.height === 1080 && option.preset.bitrate === 10_000_000)
  assert.deepEqual(
    cell?.bytes,
    options.map((option) =>
      option.kind === "original"
        ? 1_000_000_000
        : estimateDownloadBytes(
            hd,
            1_000_000_000,
            !kept(option) && option.preset
              ? encodeAt(option.preset.height, option.preset.bitrate)
              : copyAll,
          ),
    ),
  )
})

test("without transcoding there are no sizes, and video the device can't keep has no download", () => {
  const rows = [file("a", 1, hd), file("b", 1, uhd)]
  const { options, cells } = scopeCells(device, wishes, rows, noTranscode)
  assert.deepEqual(kinds(options), ["device", "original"])
  assert.deepEqual(cells.get("a")?.bytes, [
    estimateDownloadBytes(hd, 1_000_000_000, copyAll),
    1_000_000_000,
  ])
  // The device doesn't play HEVC, and the video can't be converted.
  assert.deepEqual(cells.get("b")?.bytes, [null, 1_000_000_000])
})

test("a smaller file under a larger size keeps its video, and one above the rate is encoded", () => {
  const rows = [file("a", 1, hd), file("c", 1, sd)]
  const { options, cells } = scopeCells(device, wishes, rows, context)
  const at = (height: number, bitrate: number) =>
    options.findIndex(
      (option) =>
        option.preset?.height === height && option.preset.bitrate === bitrate,
    )
  const at1080 = at(1080, 10_000_000)
  assert.ok(at1080 > 0)
  // The 720p file's 3 Mb/s is under 10 Mb/s: encoding would only cost.
  assert.equal(
    cells.get("c")?.bytes[at1080],
    estimateDownloadBytes(sd, 1_000_000_000, copyAll),
  )
  // Its picture fits 720p, but 2.5 Mb/s is under its rate.
  assert.equal(
    cells.get("c")?.bytes[at(720, 2_500_000)],
    estimateDownloadBytes(sd, 1_000_000_000, encodeAt(720, 2_500_000)),
  )
})

test("a show without files has no seasons and only the plain options", () => {
  const { options, cells } = scopeCells(device, wishes, [], context)
  assert.deepEqual(kinds(options), ["device", "original"])
  assert.equal(cells.size, 0)
  assert.deepEqual(scopeSeasons([], { showSpecials: false }), [])
})

test("specials are hidden only from a viewer who hides them, beside other seasons", () => {
  const rows = [
    file("s0", 0, hd),
    file("s1", 1, hd),
    file("s1b", 1, hd),
    file("x", null, hd),
  ]
  const seasons = (list: MediaItemRow[], showSpecials: boolean) =>
    scopeSeasons(list, { showSpecials }).map((season) => ({
      number: season.number,
      hidden: season.hidden,
      ids: season.rows.map((row) => row.id),
    }))
  assert.deepEqual(seasons(rows, false), [
    { number: 0, hidden: true, ids: ["s0"] },
    { number: 1, hidden: false, ids: ["s1", "s1b"] },
    { number: null, hidden: false, ids: ["x"] },
  ])
  assert.ok(seasons(rows, true).every((season) => !season.hidden))
  // Specials alone are the whole show.
  assert.deepEqual(seasons([file("s0", 0, hd)], false), [
    { number: 0, hidden: false, ids: ["s0"] },
  ])
})
