import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_PLAYBACK_PREFERENCES,
  type DownloadVideoPreset,
  type DownloadWishes,
  type MediaProbe,
  type PlaybackDevice,
  type VideoStream,
} from "@matinee/contracts"

// The modules reach the database settings on import; these tests never connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { resolveDownload } = await import("./download-resolve")
const { audioTracksOf } = await import("./playback")

const h264: VideoStream = {
  index: 0,
  codec: "h264",
  codecTag: "avc1",
  profile: "High",
  level: 41,
  width: 1280,
  height: 720,
  frameRate: 23.976,
  bitRate: 3_000_000,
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

function probeOf(
  video: VideoStream,
  fileRate: number | null = null,
): MediaProbe {
  return {
    format: {
      name: "matroska,webm",
      durationSeconds: 1400,
      bitRate: fileRate,
    },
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

function factsOf(probe: MediaProbe, sizeBytes = 1_000_000_000) {
  return {
    probe,
    sizeBytes,
    audio: audioTracksOf(probe),
    subtitles: [],
    picks: { audio: null, subtitle: null },
    container: "mkv",
    preferences: DEFAULT_PLAYBACK_PREFERENCES,
    originalLanguage: null,
    resume: 0,
    access: { transcode: true },
    audioCodecs: ["aac", "opus"],
    videoCodecs: ["h264", "hevc"],
  }
}

// Plays 1080p H.264 and AAC in MP4, and takes encodes in H.264 or HEVC.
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
  encodeVideo: ["h264", "hevc"],
  hls: true,
  selectAudio: true,
  subtitles: ["webvtt"],
  sidecarSubtitles: [],
  embeddedSubtitles: [],
  language: "en",
}

function wishesAt(preset: DownloadVideoPreset): DownloadWishes {
  return {
    container: "mp4",
    preset,
    codec: null,
    keepHdr: false,
    audio: "preferred",
    audioIndices: [],
    subtitles: "used",
  }
}

const mode = (
  probe: MediaProbe,
  preset: DownloadVideoPreset,
  change: Partial<DownloadWishes> = {},
  on = device,
) =>
  resolveDownload(on, { ...wishesAt(preset), ...change }, factsOf(probe)).spec
    .video.mode

test("a preset keeps video already within its size and rate", () => {
  const sd = probeOf(h264)
  assert.equal(mode(sd, { height: 1080, bitrate: 10_000_000 }), "copy")
  assert.equal(mode(sd, { height: 720, bitrate: 4_000_000 }), "copy")
  // Wider than 16:9 fits by its width.
  const scope = probeOf({ ...h264, width: 1920, height: 800 })
  assert.equal(mode(scope, { height: 1080, bitrate: 10_000_000 }), "copy")
})

test("a preset encodes video whose rate is above its own, however small the picture", () => {
  assert.equal(
    mode(probeOf(h264), { height: 1080, bitrate: 2_500_000 }),
    "encode",
  )
  // Without a video rate, the file's rate less its audio counts.
  const busy = probeOf({ ...h264, bitRate: null }, 12_000_000)
  assert.equal(mode(busy, { height: 1080, bitrate: 10_000_000 }), "encode")
  const calm = probeOf({ ...h264, bitRate: null }, 3_000_000)
  assert.equal(mode(calm, { height: 1080, bitrate: 10_000_000 }), "copy")
})

test("a preset encodes video larger than its box", () => {
  const hd = probeOf({ ...h264, width: 1920, height: 1080 })
  assert.equal(mode(hd, { height: 720, bitrate: 20_000_000 }), "encode")
  // Taller than 16:9 overflows by its height.
  const tall = probeOf({ ...h264, width: 1080, height: 1080 })
  assert.equal(mode(tall, { height: 720, bitrate: 20_000_000 }), "encode")
})

test("a preset encodes when the rate can't be told", () => {
  const unknown = probeOf({ ...h264, bitRate: null })
  unknown.format.durationSeconds = null
  assert.equal(mode(unknown, { height: 1080, bitrate: 10_000_000 }), "encode")
})

test("a preset encodes video the device or container can't keep, or the wishes change", () => {
  const preset = { height: 1080, bitrate: 10_000_000 }
  // The device doesn't play HEVC.
  const hevc = probeOf({ ...h264, codec: "hevc", codecTag: "hvc1" })
  assert.equal(mode(hevc, preset), "encode")
  // MP4 can't hold MPEG-2, though the device plays anything.
  const mpeg2 = probeOf({ ...h264, codec: "mpeg2video", codecTag: null })
  const anything = {
    ...device,
    video: device.video.map((entry) => ({ ...entry, codec: "*" })),
  }
  assert.equal(mode(mpeg2, preset, {}, anything), "encode")
  assert.equal(mode(probeOf(h264), preset, { codec: "hevc" }), "encode")
  assert.equal(mode(probeOf(h264), preset, { codec: "h264" }), "copy")
  // HDR is kept when the device's report says it plays it, as with no preset.
  const hdr = probeOf({ ...h264, hdr: "hdr10" })
  const hdrDevice: PlaybackDevice = {
    ...device,
    video: device.video.map((entry) => ({ ...entry, hdr: ["hdr10"] })),
  }
  const sdrDevice: PlaybackDevice = {
    ...device,
    video: device.video.map((entry) => ({ ...entry, hdr: [] })),
  }
  assert.equal(mode(hdr, preset, {}, hdrDevice), "copy")
  assert.equal(mode(hdr, preset, {}, sdrDevice), "encode")
})
