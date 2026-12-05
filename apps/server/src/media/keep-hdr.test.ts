import assert from "node:assert/strict"
import test from "node:test"

import {
  DEFAULT_PLAYBACK_PREFERENCES,
  DownloadWishes,
  PlaybackDevice,
  type AudioTrack,
  type HdrFormat,
  type VideoStream,
} from "@matinee/contracts"

import type { StartFacts } from "./playback-start"

// The modules reach the database settings on import; these tests never connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { resolveDownload } = await import("./download-resolve")
const { decidePlayback, shouldKeepHdr } = await import("./playback-start")

const hdr10: VideoStream = {
  index: 0,
  codec: "hevc",
  codecTag: "hvc1",
  profile: "Main 10",
  level: 153,
  width: 3840,
  height: 2160,
  frameRate: 23.976,
  bitRate: 40_000_000,
  pixelFormat: "yuv420p10le",
  bitDepth: 10,
  colorTransfer: "smpte2084",
  colorPrimaries: "bt2020",
  colorSpace: "bt2020nc",
  colorRange: "tv",
  interlaced: false,
  hdr: "hdr10",
  dolbyVisionProfile: null,
  dolbyVision: null,
  hdr10Plus: false,
  masteringDisplay: true,
  contentLightLevel: null,
}

const hlg: VideoStream = {
  ...hdr10,
  colorTransfer: "arib-std-b67",
  hdr: "hlg",
  masteringDisplay: false,
}

// Dolby Vision profile 8.1: an HDR10 base layer under the metadata.
const dolbyVision8: VideoStream = {
  ...hdr10,
  hdr: "dolby-vision",
  dolbyVisionProfile: 8,
  dolbyVision: {
    profile: 8,
    level: 6,
    rpuPresent: true,
    elPresent: false,
    blPresent: true,
    blCompatibilityId: 1,
  },
}

// Dolby Vision profile 5: no base layer another format can show.
const dolbyVision5: VideoStream = {
  ...hdr10,
  codecTag: "dvh1",
  colorTransfer: null,
  colorPrimaries: null,
  colorSpace: null,
  hdr: "dolby-vision",
  dolbyVisionProfile: 5,
  dolbyVision: {
    profile: 5,
    level: 6,
    rpuPresent: true,
    elPresent: false,
    blPresent: true,
    blCompatibilityId: 0,
  },
}

const sdr: VideoStream = {
  ...hdr10,
  profile: "Main",
  pixelFormat: "yuv420p",
  bitDepth: 8,
  colorTransfer: "bt709",
  colorPrimaries: "bt709",
  colorSpace: "bt709",
  hdr: null,
  masteringDisplay: false,
}

/**
 * Plays 10-bit HEVC of any HDR format from a file, as both clients
 * report it, and takes encodes in HEVC. `screen` is its `screenHdr`;
 * left out, the report is an older build's, which doesn't say.
 */
function deviceWith(screen?: HdrFormat[]): PlaybackDevice {
  const device: PlaybackDevice = {
    containers: ["mp4"],
    video: [
      {
        codec: "hevc",
        maxWidth: 3840,
        maxHeight: 2160,
        maxBitDepth: 10,
        profiles: null,
        maxLevel: null,
        hdr: null,
        dolbyVisionProfiles: null,
      },
      {
        codec: "h264",
        maxWidth: 3840,
        maxHeight: 2160,
        maxBitDepth: 8,
        profiles: null,
        maxLevel: null,
        hdr: null,
        dolbyVisionProfiles: null,
      },
    ],
    audio: ["aac"],
    streamAudio: ["aac"],
    encodeVideo: ["hevc", "h264"],
    hls: true,
    selectAudio: true,
    subtitles: ["webvtt"],
    sidecarSubtitles: [],
    embeddedSubtitles: [],
    language: "en",
  }
  if (screen) device.screenHdr = screen
  return device
}

const unknownScreen = deviceWith()
const sdrScreen = deviceWith([])
const hdrScreen = deviceWith(["hdr10", "hlg"])

const audio: AudioTrack = {
  index: 1,
  label: "English",
  language: "en",
  title: null,
  codec: "aac",
  format: "AAC",
  channels: 2,
  layout: "Stereo",
  detail: { format: "AAC", layout: "Stereo", channels: null },
  primary: true,
}

function factsOf(video: VideoStream): StartFacts {
  return {
    probe: {
      format: { name: "mov,mp4", durationSeconds: 1400, bitRate: 41_000_000 },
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
      chapters: [],
    },
    sizeBytes: 7_000_000_000,
    durationSeconds: 1400,
    access: { maxBitrate: null, transcode: true },
    container: "mp4",
    audio: [audio],
    subtitles: [],
    preferences: DEFAULT_PLAYBACK_PREFERENCES,
    picks: { audio: null, subtitle: null },
    originalLanguage: null,
    resume: 0,
    audioCodecs: ["aac"],
    videoCodecs: ["hevc", "h264"],
  }
}

test("an encode keeps HDR only in a format the screen shows", () => {
  assert.equal(shouldKeepHdr(hdrScreen, hdr10, "hevc"), true)
  assert.equal(shouldKeepHdr(hdrScreen, hlg, "hevc"), true)
  assert.equal(shouldKeepHdr(sdrScreen, hdr10, "hevc"), false)
  assert.equal(shouldKeepHdr(sdrScreen, hlg, "hevc"), false)
  // A screen that shows HDR10 and not HLG, as some televisions are.
  const hdr10Only = deviceWith(["hdr10"])
  assert.equal(shouldKeepHdr(hdr10Only, hdr10, "hevc"), true)
  assert.equal(shouldKeepHdr(hdr10Only, hlg, "hevc"), false)
})

test("Dolby Vision is kept as its base layer, so it goes by that format", () => {
  // An encode carries HDR10, so the screen needn't show Dolby Vision.
  assert.equal(shouldKeepHdr(deviceWith(["hdr10"]), dolbyVision8, "hevc"), true)
  assert.equal(
    shouldKeepHdr(deviceWith(["dolby-vision"]), dolbyVision8, "hevc"),
    false,
  )
  assert.equal(
    shouldKeepHdr(deviceWith(["hdr10", "dolby-vision"]), dolbyVision5, "hevc"),
    false,
  )
})

test("a report that doesn't say what the screen shows keeps HDR as before", () => {
  assert.equal(shouldKeepHdr(unknownScreen, hdr10, "hevc"), true)
  assert.equal(shouldKeepHdr(unknownScreen, hlg, "hevc"), true)
})

test("the screen doesn't keep HDR where the source, codec, or decoder can't", () => {
  assert.equal(shouldKeepHdr(hdrScreen, sdr, "hevc"), false)
  assert.equal(shouldKeepHdr(hdrScreen, hdr10, "h264"), false)
  // No decoder for the encode's codec.
  assert.equal(shouldKeepHdr(hdrScreen, hdr10, "av1"), false)
  const eightBit: PlaybackDevice = {
    ...hdrScreen,
    video: hdrScreen.video.map((decoder) => ({ ...decoder, maxBitDepth: 8 })),
  }
  assert.equal(shouldKeepHdr(eightBit, hdr10, "hevc"), false)
  // A decoder that plays HLG only doesn't take an HDR10 encode.
  const hlgDecoder: PlaybackDevice = {
    ...hdrScreen,
    video: hdrScreen.video.map((decoder) => ({ ...decoder, hdr: ["hlg"] })),
  }
  assert.equal(shouldKeepHdr(hlgDecoder, hdr10, "hevc"), false)
  assert.equal(shouldKeepHdr(hlgDecoder, hlg, "hevc"), true)
})

function start(device: PlaybackDevice, quality?: "1080p-10") {
  const decision = decidePlayback(
    {
      itemId: "00000000-0000-4000-8000-000000000001",
      sessionId: "00000000-0000-4000-8000-000000000002",
      device,
      quality,
      snap: "before",
      failed: [],
    },
    factsOf(hdr10),
  )
  assert.ok(decision && !("restricted" in decision))
  return decision
}

test("an HDR file still plays as it is on an SDR screen", () => {
  for (const device of [sdrScreen, hdrScreen, unknownScreen]) {
    const decision = start(device)
    assert.equal(decision.method, "direct")
    assert.deepEqual(decision.reasons, [])
  }
})

test("a streamed encode keeps HDR by the screen", () => {
  const keeps = (device: PlaybackDevice) => {
    const decision = start(device, "1080p-10")
    assert.equal(decision.method, "transcode")
    assert.equal(decision.convertedVideo, "hevc")
    return new URL(decision.url, "http://server").searchParams.has("keepHdr")
  }
  assert.equal(keeps(hdrScreen), true)
  assert.equal(keeps(sdrScreen), false)
  assert.equal(keeps(unknownScreen), true)
})

const wishes: DownloadWishes = {
  container: "mp4",
  preset: { height: 1080, bitrate: 10_000_000 },
  codec: null,
  audio: "preferred",
  audioIndices: [],
  subtitles: "used",
}

function downloaded(device: PlaybackDevice, video: VideoStream = hdr10) {
  const { spec } = resolveDownload(device, wishes, factsOf(video))
  assert.equal(spec.video.mode, "encode")
  return spec.video
}

test("a download's encode keeps HDR by the same report as a stream", () => {
  assert.deepEqual(downloaded(hdrScreen), {
    mode: "encode",
    codec: "hevc",
    maxHeight: 1080,
    bitrate: 10_000_000,
    keepHdr: true,
  })
  assert.equal(downloaded(sdrScreen).keepHdr, false)
  assert.equal(downloaded(unknownScreen).keepHdr, true)
  assert.equal(downloaded(deviceWith(["hdr10"]), hlg).keepHdr, false)
  assert.equal(downloaded(hdrScreen, sdr).keepHdr, false)
})

test("a download in a codec that can't hold HDR is tone mapped", () => {
  const { spec } = resolveDownload(
    hdrScreen,
    { ...wishes, codec: "h264" },
    factsOf(hdr10),
  )
  assert.equal(spec.video.mode === "encode" && spec.video.keepHdr, false)
})

test("reports from before `screenHdr` and wishes with `keepHdr` still parse", () => {
  const older = PlaybackDevice.safeParse(unknownScreen)
  assert.equal(older.success, true)
  assert.equal(older.success && "screenHdr" in older.data, false)
  assert.equal(PlaybackDevice.safeParse(sdrScreen).success, true)
  assert.equal(
    PlaybackDevice.safeParse({ ...sdrScreen, screenHdr: ["dolby"] }).success,
    false,
  )
  // A web tab from before the update sends the wish the server now ignores.
  assert.equal(
    DownloadWishes.safeParse({ ...wishes, keepHdr: true }).success,
    true,
  )
})
