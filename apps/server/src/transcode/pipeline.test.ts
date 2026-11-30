import assert from "node:assert/strict"
import { test } from "node:test"

import type {
  TranscodingCapabilities,
  TranscodingSettings,
  VideoStream,
} from "@matinee/contracts"

import {
  buildVideoPipeline,
  escapeFilterPath,
  textSubtitleFilter,
  videoMapArgs,
} from "./pipeline"

const baseVideo: VideoStream = {
  index: 0,
  codec: "h264",
  codecTag: "avc1",
  profile: "High",
  level: 41,
  width: 1920,
  height: 1080,
  frameRate: 23.976,
  bitRate: 10_000_000,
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
  enableTonemapping: false,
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

const softwareCaps: TranscodingCapabilities = {
  ffmpegPath: "/usr/bin/ffmpeg",
  version: "7.1.1-Jellyfin",
  versionNumbers: [7, 1, 1],
  jellyfin: true,
  error: null,
  detectedAt: new Date("2026-01-01T00:00:00Z"),
  hwaccels: [],
  encoders: ["libx264", "libx265"],
  filters: ["ass", "subtitles"],
  features: {
    tonemapx: false,
    pauseKeys: false,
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
    encoderDolbyVisionOption: false,
  },
  hardware: [],
}

test("escapeFilterPath escapes libavfilter two-level special characters", () => {
  const raw = "/media/Show [1080p]/Ep 1: It's a, test; 1\\2.ass"
  const escaped = escapeFilterPath(raw)

  // Every delimiter that breaks libavfilter option or graph parsing is escaped.
  assert.ok(escaped.includes("\\[1080p\\]"))
  assert.ok(escaped.includes("\\\\:"))
  assert.ok(escaped.includes("\\\\\\'"))
  assert.ok(escaped.includes("\\,"))
  assert.ok(escaped.includes("\\;"))
  assert.ok(escaped.includes("\\\\\\\\"))
})

test("textSubtitleFilter selects ass= with optional fontsdir= or subtitles= for SRT/VTT", () => {
  const assWithFonts = textSubtitleFilter({
    path: "/tmp/sub:1.ass",
    ass: true,
    fontsDir: "/tmp/fonts [1]",
  })
  assert.equal(
    assWithFonts,
    "ass=filename=/tmp/sub\\\\:1.ass:fontsdir=/tmp/fonts \\[1\\]",
  )

  const assNoFonts = textSubtitleFilter({
    path: "/tmp/track.ass",
    ass: true,
    fontsDir: null,
  })
  assert.equal(assNoFonts, "ass=filename=/tmp/track.ass")

  const srt = textSubtitleFilter({
    path: "/tmp/It's.srt",
    ass: false,
    fontsDir: null,
  })
  assert.equal(srt, "subtitles=filename=/tmp/It\\\\\\'s.srt")
})

test("buildVideoPipeline and videoMapArgs wire textBurnIn into -vf before final pixel format", () => {
  const pipeline = buildVideoPipeline(
    baseVideo,
    {
      codec: "h264",
      segmentSeconds: 4,
      startSeconds: 0,
      keepHdr: false,
      textBurnIn: {
        path: "/tmp/cache/sub.ass",
        ass: true,
        fontsDir: "/tmp/cache/fonts.d",
      },
    },
    baseSettings,
    softwareCaps,
  )

  assert.equal(pipeline.overlay, null)
  const mapArgs = videoMapArgs(0, pipeline)
  assert.equal(mapArgs[0], "-map")
  assert.equal(mapArgs[1], "0:0")
  const vfIndex = mapArgs.indexOf("-vf")
  assert.notEqual(vfIndex, -1)
  const vf = mapArgs[vfIndex + 1] ?? ""
  const subAt = vf.indexOf(
    "ass=filename=/tmp/cache/sub.ass:fontsdir=/tmp/cache/fonts.d",
  )
  const formatAt = vf.lastIndexOf("format=yuv420p")
  assert.notEqual(subAt, -1)
  assert.ok(
    formatAt > subAt,
    `Expected final format=yuv420p after ass filter, got: ${vf}`,
  )
  assert.ok(!mapArgs.includes("-filter_complex"))
})
