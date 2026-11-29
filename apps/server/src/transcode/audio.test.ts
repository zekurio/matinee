import assert from "node:assert/strict"
import { test } from "node:test"

import type {
  AudioStream,
  TranscodingCapabilities,
  TranscodingSettings,
} from "@matinee/contracts"

import {
  buildAudioPipeline,
  encodableStreamAudioCodecs,
  pickStreamAudioCodec,
  streamAudioChannels,
} from "./audio"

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
  downMixStereoAlgorithm: "rfc7845",
  downMixAudioBoost: 2,
  enableAudioVbr: false,
  enableThrottling: false,
  throttleDelaySeconds: 180,
  enableSegmentDeletion: false,
  segmentKeepSeconds: 300,
}

const fullCapabilities: TranscodingCapabilities = {
  ffmpegPath: "/usr/bin/ffmpeg",
  version: "7.1.1-Jellyfin",
  versionNumbers: [7, 1, 1],
  jellyfin: true,
  error: null,
  detectedAt: new Date("2026-01-01T00:00:00Z"),
  hwaccels: [],
  encoders: ["libx264", "libopus", "aac", "eac3", "ac3"],
  filters: [],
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

function makeAudio(overrides: Partial<AudioStream> = {}): AudioStream {
  return {
    index: 1,
    codec: "truehd",
    profile: null,
    channels: 6,
    channelLayout: "5.1(side)",
    language: "eng",
    title: "TrueHD 5.1",
    default: true,
    ...overrides,
  }
}

test("stereo devices downmix 5.1 and 7.1 tracks with downmix filter and boost", () => {
  const result = buildAudioPipeline(
    makeAudio({ codec: "truehd", channels: 8, channelLayout: "7.1" }),
    ["opus", "aac"],
    baseSettings,
    fullCapabilities,
  )
  assert.equal(result.encoder, "libopus")
  assert.equal(result.channels, 2)
  assert.ok(result.args.includes("libopus"))
  assert.ok(result.args.includes("192000"))
  const afIndex = result.args.indexOf("-af")
  assert.notEqual(afIndex, -1)
  const af = result.args[afIndex + 1] ?? ""
  assert.ok(af.includes("pan=stereo"))
  assert.ok(af.includes("volume=2"))
  assert.ok(!result.args.includes("-ac"))
})

test("mono tracks stay mono at 128k without downmix filters", () => {
  const result = buildAudioPipeline(
    makeAudio({ codec: "dts", channels: 1, channelLayout: "mono" }),
    ["aac"],
    baseSettings,
    fullCapabilities,
    [],
    6,
  )
  assert.equal(result.encoder, "aac")
  assert.equal(result.channels, 1)
  assert.deepEqual(result.args, ["-c:a", "aac", "-ac", "1", "-b:a", "128000"])
})

test("5.1 surround devices prefer E-AC-3 (640k) then AC-3 (448k) and downmix 7.1 to 5.1 without stereo boost", () => {
  const eac3 = buildAudioPipeline(
    makeAudio({ codec: "truehd", channels: 8, channelLayout: "7.1" }),
    ["opus", "aac", "ac3", "eac3"],
    baseSettings,
    fullCapabilities,
    [],
    6,
  )
  assert.equal(eac3.encoder, "eac3")
  assert.equal(eac3.channels, 6)
  assert.ok(eac3.args.includes("640000"))
  const afIndex = eac3.args.indexOf("-af")
  assert.notEqual(afIndex, -1)
  const af = eac3.args[afIndex + 1] ?? ""
  assert.ok(af.includes("pan=5.1(side)"))
  assert.ok(!af.includes("volume="))

  const ac3 = buildAudioPipeline(
    makeAudio({ codec: "dts", channels: 6, channelLayout: "5.1" }),
    ["opus", "aac", "ac3"],
    baseSettings,
    fullCapabilities,
    [],
    6,
  )
  assert.equal(ac3.encoder, "ac3")
  assert.equal(ac3.channels, 6)
  assert.deepEqual(ac3.args, ["-c:a", "ac3", "-ac", "6", "-b:a", "448000"])
})

test("5.1 surround devices fall back to 5.1 Opus (384k) or AAC (512k) when AC-3/E-AC-3 are absent", () => {
  const opus = buildAudioPipeline(
    makeAudio({ codec: "dts", channels: 6, channelLayout: "5.1" }),
    ["opus", "aac"],
    baseSettings,
    fullCapabilities,
    [],
    6,
  )
  assert.equal(opus.encoder, "libopus")
  assert.equal(opus.channels, 6)
  assert.deepEqual(opus.args, ["-c:a", "libopus", "-ac", "6", "-b:a", "384000"])

  const aac = buildAudioPipeline(
    makeAudio({ codec: "dts", channels: 6, channelLayout: "5.1" }),
    ["aac"],
    baseSettings,
    fullCapabilities,
    [],
    6,
  )
  assert.equal(aac.encoder, "aac")
  assert.equal(aac.channels, 6)
  assert.deepEqual(aac.args, ["-c:a", "aac", "-ac", "6", "-b:a", "512000"])
})

test("stereo source on a surround-capable device uses stereo Opus/AAC rather than E-AC-3", () => {
  const stereo = buildAudioPipeline(
    makeAudio({ codec: "dts", channels: 2, channelLayout: "stereo" }),
    ["opus", "aac", "ac3", "eac3"],
    baseSettings,
    fullCapabilities,
    [],
    6,
  )
  assert.equal(stereo.encoder, "libopus")
  assert.equal(stereo.channels, 2)
  assert.deepEqual(stereo.args, [
    "-c:a",
    "libopus",
    "-ac",
    "2",
    "-b:a",
    "192000",
  ])
})

test("copied tracks keep source channels and add aac_adtstoasc for AAC", () => {
  const copied = buildAudioPipeline(
    makeAudio({ codec: "aac", channels: 6, channelLayout: "5.1" }),
    ["aac"],
    baseSettings,
    fullCapabilities,
    [],
    6,
  )
  assert.equal(copied.encoder, null)
  assert.equal(copied.channels, 6)
  assert.deepEqual(copied.args, ["-c:a", "copy", "-bsf:a", "aac_adtstoasc"])
})

test("encodableStreamAudioCodecs, streamAudioChannels, and pickStreamAudioCodec respect limits", () => {
  assert.deepEqual(encodableStreamAudioCodecs(fullCapabilities), [
    "opus",
    "aac",
    "eac3",
    "ac3",
  ])
  assert.equal(streamAudioChannels(8, 2), 2)
  assert.equal(streamAudioChannels(8, 6), 6)
  assert.equal(streamAudioChannels(8, 8), 6)
  assert.equal(streamAudioChannels(1, 6), 1)
  assert.equal(
    pickStreamAudioCodec(
      6,
      ["opus", "aac", "ac3", "eac3"],
      ["opus", "aac", "ac3", "eac3"],
      6,
    ),
    "eac3",
  )
  assert.equal(
    pickStreamAudioCodec(
      6,
      ["opus", "aac", "ac3", "eac3"],
      ["opus", "aac", "ac3", "eac3"],
      2,
    ),
    "opus",
  )
})
