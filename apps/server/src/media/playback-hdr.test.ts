import assert from "node:assert/strict"
import { test } from "node:test"

import {
  DEFAULT_PLAYBACK_PREFERENCES,
  type AudioTrack,
  type PlaybackDecoder,
  type PlaybackDevice,
  type PlaybackStartInput,
  type TranscodingCapabilities,
  type TranscodingSettings,
  type VideoStream,
} from "@matinee/contracts"

import { buildVideoPipeline, videoMapArgs } from "../transcode/pipeline"
import {
  decidePlayback,
  shouldKeepHdr,
  type StartFacts,
} from "./playback-start"

// hls-encode imports env.ts, which validates DATABASE_URL on load.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { hlsEncodeKey } = await import("./hls-encode")

function makeVideo(overrides: Partial<VideoStream> = {}): VideoStream {
  return {
    index: 0,
    codec: "hevc",
    codecTag: "hvc1",
    profile: "Main 10",
    level: 150,
    width: 3840,
    height: 2160,
    frameRate: 23.976,
    bitRate: 30_000_000,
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
    contentLightLevel: { maxCll: 1000, maxFall: 400 },
    ...overrides,
  }
}

const hdr10Video = makeVideo()

const hlgVideo = makeVideo({
  colorTransfer: "arib-std-b67",
  hdr: "hlg",
  masteringDisplay: false,
  contentLightLevel: null,
})

const doviProfile5Video = makeVideo({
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
})

const doviProfile8Hdr10Video = makeVideo({
  codecTag: "dvh1",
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
})

const doviProfile8HlgVideo = makeVideo({
  codecTag: "dvh1",
  colorTransfer: "arib-std-b67",
  hdr: "dolby-vision",
  dolbyVisionProfile: 8,
  dolbyVision: {
    profile: 8,
    level: 6,
    rpuPresent: true,
    elPresent: false,
    blPresent: true,
    blCompatibilityId: 4,
  },
})

const sdrVideo = makeVideo({
  profile: "Main",
  pixelFormat: "yuv420p",
  bitDepth: 8,
  colorTransfer: "bt709",
  colorPrimaries: "bt709",
  colorSpace: "bt709",
  hdr: null,
  masteringDisplay: false,
  contentLightLevel: null,
})

function makeDecoder(
  overrides: Partial<PlaybackDecoder> = {},
): PlaybackDecoder {
  return {
    codec: "hevc",
    maxWidth: null,
    maxHeight: null,
    maxBitDepth: 10,
    profiles: ["Main", "Main 10"],
    maxLevel: null,
    hdr: ["hdr10", "hlg"],
    dolbyVisionProfiles: null,
    ...overrides,
  }
}

function makeDevice(overrides: Partial<PlaybackDevice> = {}): PlaybackDevice {
  return {
    containers: ["mp4"],
    video: [makeDecoder()],
    audio: ["aac"],
    streamAudio: ["aac"],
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

const aacTrack: AudioTrack = {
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

function makeFacts(video: VideoStream): StartFacts {
  return {
    probe: {
      format: {
        name: "matroska,webm",
        durationSeconds: 3600,
        bitRate: 35_000_000,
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
    },
    sizeBytes: 15_000_000_000,
    durationSeconds: 3600,
    access: { maxBitrate: null, transcode: true },
    container: "mkv",
    audio: [aacTrack],
    subtitles: [],
    preferences: DEFAULT_PLAYBACK_PREFERENCES,
    picks: { audio: null, subtitle: null },
    originalLanguage: "en",
    resume: 0,
    audioCodecs: ["opus", "aac"],
    videoCodecs: ["h264", "hevc", "av1"],
  }
}

function makeStartInput(
  device: PlaybackDevice,
  overrides: Partial<PlaybackStartInput> = {},
): PlaybackStartInput {
  return {
    itemId: "00000000-0000-4000-8000-000000000001",
    sessionId: "00000000-0000-4000-8000-000000000002",
    device,
    quality: "1080p-20",
    snap: "before",
    failed: [],
    ...overrides,
  }
}

const baseSettings: TranscodingSettings = {
  hardwareAcceleration: "none",
  vaapiDevice: "/dev/dri/renderD128",
  qsvDevice: "",
  enableHardwareEncoding: true,
  enableIntelLowPowerH264HwEncoder: false,
  enableIntelLowPowerHevcHwEncoder: false,
  hardwareDecodingCodecs: ["h264", "hevc"],
  enableDecodingColorDepth10Hevc: true,
  enableDecodingColorDepth10Vp9: true,
  enableDecodingColorDepth10HevcRext: false,
  enableDecodingColorDepth12HevcRext: false,
  allowHevcEncoding: true,
  allowAv1Encoding: true,
  encoderPreset: "veryfast",
  h264Crf: 23,
  hevcCrf: 28,
  enableTonemapping: true,
  enableVppTonemapping: false,
  enableVideoToolboxTonemapping: false,
  tonemappingAlgorithm: "bt2390",
  tonemappingMode: "auto",
  tonemappingRange: "auto",
  tonemappingDesat: 0,
  tonemappingPeak: 100,
  tonemappingParam: 0,
  vppTonemappingBrightness: 16,
  vppTonemappingContrast: 1,
  deinterlaceMethod: "yadif",
  deinterlaceDoubleRate: false,
  downMixStereoAlgorithm: "none",
  downMixAudioBoost: 2,
  enableAudioVbr: false,
  enableThrottling: false,
  throttleDelaySeconds: 180,
  enableSegmentDeletion: false,
  segmentKeepSeconds: 300,
}

const softwareCapabilities: TranscodingCapabilities = {
  ffmpegPath: "/usr/bin/ffmpeg",
  version: "7.1.1-Jellyfin",
  versionNumbers: [7, 1, 1],
  jellyfin: true,
  error: null,
  detectedAt: new Date("2026-01-01T00:00:00Z"),
  hwaccels: [],
  encoders: ["libx264", "libx265", "libsvtav1"],
  filters: ["scale", "tonemapx", "setparams"],
  features: {
    tonemapx: true,
    pauseKeys: true,
    tonemapOpenclBt2390: false,
    tonemapCudaName: false,
    scaleCudaFormat: false,
    overlayOpenclFrameSync: false,
    overlayVaapiFrameSync: false,
    hevcRemoveDovi: false,
    hevcRemoveHdr10Plus: false,
    av1RemoveDovi: false,
    av1RemoveHdr10Plus: false,
    doviRpuStrip: false,
    encoderDolbyVisionOption: true,
  },
  hardware: [],
}

test("shouldKeepHdr preserves HDR10 and HLG for matching 10-bit HEVC/AV1 devices", () => {
  const hdrHevc = makeDevice()
  assert.equal(shouldKeepHdr(hdrHevc, hdr10Video, "hevc"), true)
  assert.equal(shouldKeepHdr(hdrHevc, hlgVideo, "hevc"), true)
  assert.equal(shouldKeepHdr(hdrHevc, doviProfile8Hdr10Video, "hevc"), true)
  assert.equal(shouldKeepHdr(hdrHevc, doviProfile8HlgVideo, "hevc"), true)

  const hdrAv1 = makeDevice({
    video: [makeDecoder({ codec: "av1", profiles: ["Main"] })],
    encodeVideo: ["av1", "h264"],
  })
  assert.equal(shouldKeepHdr(hdrAv1, hlgVideo, "av1"), true)
  assert.equal(shouldKeepHdr(hdrAv1, hdr10Video, "av1"), true)

  // Wildcard decoder (such as mpv) accepts 10-bit HDR formats.
  const wildcard = makeDevice({
    video: [
      makeDecoder({
        codec: "*",
        maxBitDepth: null,
        profiles: null,
        hdr: null,
      }),
    ],
  })
  assert.equal(shouldKeepHdr(wildcard, hdr10Video, "hevc"), true)
  assert.equal(shouldKeepHdr(wildcard, hlgVideo, "av1"), true)
})

test("shouldKeepHdr tone maps when format, bit depth, codec, or source forbids HDR", () => {
  const hdrDevice = makeDevice()
  // H.264 is always 8-bit SDR.
  assert.equal(shouldKeepHdr(hdrDevice, hdr10Video, "h264"), false)
  // Dolby Vision Profile 5 has no HDR10/HLG base layer.
  assert.equal(shouldKeepHdr(hdrDevice, doviProfile5Video, "hevc"), false)
  // SDR source never sets keepHdr.
  assert.equal(shouldKeepHdr(hdrDevice, sdrVideo, "hevc"), false)
  // SDR-only client (empty hdr list).
  assert.equal(
    shouldKeepHdr(
      makeDevice({ video: [makeDecoder({ hdr: [] })] }),
      hdr10Video,
      "hevc",
    ),
    false,
  )
  // Client supports HDR10 only -> tone map HLG, preserve HDR10.
  const hdr10Only = makeDevice({ video: [makeDecoder({ hdr: ["hdr10"] })] })
  assert.equal(shouldKeepHdr(hdr10Only, hdr10Video, "hevc"), true)
  assert.equal(shouldKeepHdr(hdr10Only, hlgVideo, "hevc"), false)
  assert.equal(shouldKeepHdr(hdr10Only, doviProfile8HlgVideo, "hevc"), false)
  // Client supports HLG only -> tone map HDR10, preserve HLG.
  const hlgOnly = makeDevice({ video: [makeDecoder({ hdr: ["hlg"] })] })
  assert.equal(shouldKeepHdr(hlgOnly, hlgVideo, "hevc"), true)
  assert.equal(shouldKeepHdr(hlgOnly, hdr10Video, "hevc"), false)
  // 8-bit decoder or HEVC without Main 10 profile.
  assert.equal(
    shouldKeepHdr(
      makeDevice({ video: [makeDecoder({ maxBitDepth: 8 })] }),
      hdr10Video,
      "hevc",
    ),
    false,
  )
  assert.equal(
    shouldKeepHdr(
      makeDevice({ video: [makeDecoder({ profiles: ["Main"] })] }),
      hdr10Video,
      "hevc",
    ),
    false,
  )
})

test("decidePlayback includes keepHdr=1 in HLS and progressive URLs only when HDR is kept", () => {
  const hdrDevice = makeDevice()
  const hlsHdr = decidePlayback(
    makeStartInput(hdrDevice),
    makeFacts(hdr10Video),
  )
  assert.ok(hlsHdr && !("restricted" in hlsHdr))
  assert.equal(hlsHdr.method, "transcode")
  assert.equal(hlsHdr.hls, true)
  assert.equal(
    new URL(hlsHdr.url, "http://test").searchParams.get("keepHdr"),
    "1",
  )

  const progressiveHdr = decidePlayback(
    makeStartInput(makeDevice({ hls: false })),
    makeFacts(hdr10Video),
  )
  assert.ok(progressiveHdr && !("restricted" in progressiveHdr))
  assert.equal(progressiveHdr.method, "transcode")
  assert.equal(progressiveHdr.hls, false)
  assert.equal(
    new URL(progressiveHdr.url, "http://test").searchParams.get("keepHdr"),
    "1",
  )

  const sdrClient = decidePlayback(
    makeStartInput(makeDevice({ video: [makeDecoder({ hdr: [] })] })),
    makeFacts(hdr10Video),
  )
  assert.ok(sdrClient && !("restricted" in sdrClient))
  assert.equal(
    new URL(sdrClient.url, "http://test").searchParams.get("keepHdr"),
    null,
  )

  const h264Client = decidePlayback(
    makeStartInput(makeDevice({ encodeVideo: ["h264"] })),
    makeFacts(hdr10Video),
  )
  assert.ok(h264Client && !("restricted" in h264Client))
  assert.equal(
    new URL(h264Client.url, "http://test").searchParams.get("keepHdr"),
    null,
  )

  const dovi5 = decidePlayback(
    makeStartInput(hdrDevice),
    makeFacts(doviProfile5Video),
  )
  assert.ok(dovi5 && !("restricted" in dovi5))
  assert.equal(
    new URL(dovi5.url, "http://test").searchParams.get("keepHdr"),
    null,
  )
})

test("buildVideoPipeline preserves 10-bit HDR vs tone mapping and falls back without a 10-bit encoder", () => {
  const target = {
    codec: "hevc" as const,
    maxWidth: 1920,
    maxHeight: 1080,
    bitrate: 20_000_000,
    segmentSeconds: 3,
    startSeconds: 0,
  }
  const kept = buildVideoPipeline(
    hdr10Video,
    { ...target, keepHdr: true },
    baseSettings,
    softwareCapabilities,
  )
  assert.equal(kept.hdr, true)
  assert.equal(kept.toneMapper, null)
  assert.equal(kept.profile, "main10")
  assert.ok(kept.filters.some((f) => f.includes("yuv420p10le")))

  const tonemapped = buildVideoPipeline(
    hdr10Video,
    { ...target, keepHdr: false },
    baseSettings,
    softwareCapabilities,
  )
  assert.equal(tonemapped.hdr, false)
  assert.equal(tonemapped.toneMapper, "tonemapx")
  assert.equal(tonemapped.profile, "main")

  // Hardware HEVC with 8-bit only and no software libx265 falls back to SDR instead of throwing.
  const eightBitOnlyHardware: TranscodingCapabilities = {
    ...softwareCapabilities,
    encoders: ["libx264"],
    hwaccels: ["vaapi"],
    hardware: [
      {
        acceleration: "vaapi",
        device: { status: "ok", error: null },
        devicePath: "/dev/dri/renderD128",
        driver: "iHD",
        vendor: "intel-ihd",
        encoders: [
          {
            codec: "hevc",
            encoder: "hevc_vaapi",
            status: "ok",
            error: null,
            tenBit: "failed",
            lowPower: { status: "missing", error: null },
          },
        ],
        tonemap: { status: "missing", error: null },
        vppTonemap: { status: "missing", error: null },
        videoToolboxTonemap: { status: "missing", error: null },
      },
    ],
  }
  const fallback = buildVideoPipeline(
    hdr10Video,
    { ...target, keepHdr: true },
    { ...baseSettings, hardwareAcceleration: "vaapi" },
    eightBitOnlyHardware,
  )
  assert.equal(fallback.hdr, false)
  assert.equal(fallback.encoder, "hevc_vaapi")
})

test("hlsEncodeKey separates HDR-preserved and SDR-tonemapped encodes in cache", () => {
  const target = {
    codec: "hevc" as const,
    maxWidth: 1920,
    maxHeight: 1080,
    bitrate: 20_000_000,
    segmentSeconds: 3,
    startSeconds: 0,
  }
  const hdrPipeline = buildVideoPipeline(
    hdr10Video,
    { ...target, keepHdr: true },
    baseSettings,
    softwareCapabilities,
  )
  const sdrPipeline = buildVideoPipeline(
    hdr10Video,
    { ...target, keepHdr: false },
    baseSettings,
    softwareCapabilities,
  )
  const shared = {
    mode: "transcode" as const,
    ffmpeg: "/usr/bin/ffmpeg",
    path: "/media/Movie (2024)/Movie.mkv",
    size: 12_345_678,
    modified: 1_700_000_000_000,
    segmentSeconds: 3,
    audio: [1, "-c:a", "copy"] as const,
    subtitle: null,
  }
  const hdrKey = hlsEncodeKey({
    ...shared,
    keepHdr: hdrPipeline.hdr,
    input: hdrPipeline.inputArgs,
    video: [...videoMapArgs(0, hdrPipeline), ...hdrPipeline.outputArgs],
  })
  const sdrKey = hlsEncodeKey({
    ...shared,
    keepHdr: sdrPipeline.hdr,
    input: sdrPipeline.inputArgs,
    video: [...videoMapArgs(0, sdrPipeline), ...sdrPipeline.outputArgs],
  })
  assert.notEqual(hdrKey, sdrKey)

  // Even with identical command args, toggling keepHdr yields a distinct key.
  const keyTrue = hlsEncodeKey({
    ...shared,
    keepHdr: true,
    input: [],
    video: ["-map", "0:0"],
  })
  const keyFalse = hlsEncodeKey({
    ...shared,
    keepHdr: false,
    input: [],
    video: ["-map", "0:0"],
  })
  assert.notEqual(keyTrue, keyFalse)
  assert.equal(
    keyTrue,
    hlsEncodeKey({
      ...shared,
      keepHdr: true,
      input: [],
      video: ["-map", "0:0"],
    }),
  )
})
