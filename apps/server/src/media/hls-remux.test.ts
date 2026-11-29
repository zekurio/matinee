import assert from "node:assert/strict"
import { test } from "node:test"

import {
  DEFAULT_PLAYBACK_PREFERENCES,
  type AudioTrack,
  type MediaChapter,
  type PlaybackDevice,
  type PlaybackStartInput,
  type VideoStream,
} from "@matinee/contracts"

import { decidePlayback, type StartFacts } from "./playback-start"

// hls-encode imports env.ts, which validates DATABASE_URL on load.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { hlsEncodeKey } = await import("./hls-encode")

const hevcVideo: VideoStream = {
  index: 0,
  codec: "hevc",
  codecTag: "hvc1",
  profile: "Main 10",
  level: 120,
  width: 1920,
  height: 1080,
  frameRate: 23.976,
  bitRate: 12_000_000,
  pixelFormat: "yuv420p10le",
  bitDepth: 10,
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

const truehdTrack: AudioTrack = {
  index: 1,
  label: "English",
  language: "en",
  title: "TrueHD 7.1",
  codec: "truehd",
  format: "TrueHD",
  channels: 8,
  layout: "7.1",
  detail: { format: "TrueHD", layout: "7.1", channels: null },
  primary: true,
}

const sampleChapters: MediaChapter[] = [
  { title: "Opening", startSeconds: 0, endSeconds: 90 },
  { title: "Act I", startSeconds: 90, endSeconds: 1800 },
]

function makeFacts(overrides: Partial<StartFacts> = {}): StartFacts {
  return {
    probe: {
      format: {
        name: "matroska,webm",
        durationSeconds: 1800,
        bitRate: 15_000_000,
      },
      video: hevcVideo,
      audio: [
        {
          index: 1,
          codec: "truehd",
          profile: null,
          channels: 8,
          channelLayout: "7.1",
          language: "eng",
          title: "TrueHD 7.1",
          default: true,
        },
      ],
      subtitles: [],
      chapters: sampleChapters,
    },
    sizeBytes: 3_000_000_000,
    durationSeconds: 1800,
    access: { maxBitrate: null, transcode: true },
    container: "mkv",
    audio: [truehdTrack],
    subtitles: [],
    preferences: DEFAULT_PLAYBACK_PREFERENCES,
    picks: { audio: null, subtitle: null },
    originalLanguage: "en",
    resume: 0,
    audioCodecs: ["opus", "aac", "eac3", "ac3"],
    videoCodecs: ["h264", "hevc"],
    ...overrides,
  }
}

function makeDevice(overrides: Partial<PlaybackDevice> = {}): PlaybackDevice {
  return {
    containers: ["mp4"],
    video: [
      {
        codec: "hevc",
        maxWidth: null,
        maxHeight: null,
        maxBitDepth: 10,
        profiles: ["Main", "Main 10"],
        maxLevel: null,
        hdr: null,
        dolbyVisionProfiles: null,
      },
    ],
    audio: ["aac", "ac3", "eac3"],
    streamAudio: ["opus", "aac", "ac3", "eac3"],
    encodeVideo: ["hevc", "h264"],
    hls: true,
    selectAudio: true,
    subtitles: ["webvtt"],
    sidecarSubtitles: [],
    embeddedSubtitles: [],
    language: "en",
    ...overrides,
  }
}

function makeInput(
  device: PlaybackDevice,
  overrides: Partial<PlaybackStartInput> = {},
): PlaybackStartInput {
  return {
    itemId: "00000000-0000-4000-8000-000000000001",
    sessionId: "00000000-0000-4000-8000-000000000002",
    device,
    quality: "original",
    snap: "before",
    failed: [],
    ...overrides,
  }
}

test("decidePlayback serves HLS remux (quality=original) with chapters when device supports HLS", () => {
  const decision = decidePlayback(makeInput(makeDevice()), makeFacts())
  assert.ok(decision && !("restricted" in decision))
  assert.equal(decision.method, "remux")
  assert.equal(decision.hls, true)
  assert.ok(decision.url.includes("/hls/main.m3u8?"))
  assert.ok(decision.url.includes("quality=original"))
  assert.equal(decision.convertedVideo, null)
  assert.deepEqual(decision.chapters, sampleChapters)
})

test("decidePlayback falls back to progressive remux when device.hls is false", () => {
  const decision = decidePlayback(
    makeInput(makeDevice({ hls: false })),
    makeFacts(),
  )
  assert.ok(decision && !("restricted" in decision))
  assert.equal(decision.method, "remux")
  assert.equal(decision.hls, false)
  assert.ok(decision.url.includes("/play?"))
  assert.ok(!decision.url.includes("/hls/main.m3u8"))
})

test("decidePlayback negotiates 5.1 E-AC-3 surround audio and threads audioChannels=6", () => {
  const surround = decidePlayback(
    makeInput(makeDevice({ maxAudioChannels: 6 })),
    makeFacts(),
  )
  assert.ok(surround && !("restricted" in surround))
  assert.equal(surround.method, "remux")
  assert.equal(surround.hls, true)
  assert.equal(surround.convertedAudio, "eac3")
  assert.equal(surround.notice?.audio?.stereo, false)
  assert.ok(surround.url.includes("audioChannels=6"))

  const stereo = decidePlayback(
    makeInput(makeDevice({ maxAudioChannels: 2 })),
    makeFacts(),
  )
  assert.ok(stereo && !("restricted" in stereo))
  assert.equal(stereo.convertedAudio, "opus")
  assert.equal(stereo.notice?.audio?.stereo, true)
  assert.ok(!stereo.url.includes("audioChannels="))
})

test("hlsEncodeKey separates remux vs transcode modes and audio channel counts", () => {
  const base: Parameters<typeof hlsEncodeKey>[0] = {
    mode: "remux",
    ffmpeg: "/usr/bin/ffmpeg",
    path: "/media/Movie (2024)/Movie.mkv",
    size: 3_000_000_000,
    modified: 1_700_000_000_000,
    segmentSeconds: 4,
    keepHdr: false,
    input: [],
    video: ["-map", "0:0", "-c:v", "copy", "-tag:v", "hvc1"],
    audio: [1, "-c:a", "eac3", "-ac", "6", "-b:a", "640000"],
    subtitle: null,
  }
  const remuxKey = hlsEncodeKey(base)
  const transcodeKey = hlsEncodeKey({
    ...base,
    mode: "transcode",
    video: ["-map", "0:0", "-c:v", "libx264"],
  })
  const stereoRemuxKey = hlsEncodeKey({
    ...base,
    audio: [1, "-c:a", "libopus", "-ac", "2", "-b:a", "192000"],
  })
  assert.notEqual(remuxKey, transcodeKey)
  assert.notEqual(remuxKey, stereoRemuxKey)
})
