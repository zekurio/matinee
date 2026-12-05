import assert from "node:assert/strict"
import test from "node:test"

import type {
  AudioStream,
  DownloadSpec,
  MediaProbe,
  VideoStream,
} from "@matinee/contracts"

import { estimateDownloadBytes } from "./download-estimate"

const video: VideoStream = {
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

function audio(index: number, codec: string, channels: number): AudioStream {
  return {
    index,
    codec,
    profile: null,
    channels,
    channelLayout: null,
    language: "eng",
    title: null,
    default: index === 1,
  }
}

function probe(extra: Partial<MediaProbe> = {}): MediaProbe {
  return {
    format: {
      name: "matroska,webm",
      durationSeconds: 1000,
      bitRate: 10_000_000,
    },
    video,
    audio: [audio(1, "ac3", 6), audio(2, "aac", 2)],
    subtitles: [],
    ...extra,
  }
}

function spec(
  videoPart: DownloadSpec["video"],
  audioPart: DownloadSpec["audio"],
): DownloadSpec {
  return {
    container: "mp4",
    video: videoPart,
    audio: audioPart,
    subtitles: [],
    burnIn: null,
  }
}

// Bytes for a total rate over the 1000 s file, with MP4's overhead.
const bytes = (rate: number) => Math.round(((rate * 1000) / 8) * 1.02)

test("a copy sums the video and each kept track's share of the file", () => {
  // AC-3 5.1 and AAC stereo split the 2 Mb/s the video leaves 448:128.
  const kept = (448_000 / 576_000) * 2_000_000
  assert.equal(
    estimateDownloadBytes(
      probe(),
      1,
      spec({ mode: "copy" }, [{ index: 1, mode: "copy" }]),
    ),
    bytes(8_000_000 + kept),
  )
})

test("an encode sums its video rate and the converted audio's", () => {
  const encoded = spec(
    {
      mode: "encode",
      codec: "h264",
      maxHeight: 720,
      bitrate: 4_000_000,
      keepHdr: false,
    },
    [{ index: 1, mode: "encode", codec: "aac", channels: 2 }],
  )
  // AAC stereo gets 160 kb/s.
  assert.equal(estimateDownloadBytes(probe(), 1, encoded), bytes(4_160_000))
})

test("an encode never aims above the source's video rate", () => {
  const encoded = spec(
    {
      mode: "encode",
      codec: "h264",
      maxHeight: 2160,
      bitrate: 20_000_000,
      keepHdr: false,
    },
    [],
  )
  assert.equal(estimateDownloadBytes(probe(), 1, encoded), bytes(8_000_000))
})

test("without probed rates the file's size and length stand in", () => {
  const bare = probe({
    format: { name: "matroska,webm", durationSeconds: 1000, bitRate: null },
    video: { ...video, bitRate: null },
    audio: [audio(1, "aac", 2)],
  })
  // 1 GB over 1000 s is 8 Mb/s: AAC stereo's nominal 128 kb/s, and the
  // video the rest.
  assert.equal(
    estimateDownloadBytes(
      bare,
      1_000_000_000,
      spec({ mode: "copy" }, [{ index: 1, mode: "copy" }]),
    ),
    bytes(8_000_000),
  )
})

test("there's no estimate without video or a length", () => {
  const copy = spec({ mode: "copy" }, [])
  assert.equal(estimateDownloadBytes(probe({ video: null }), 1, copy), null)
  for (const durationSeconds of [null, 0]) {
    const unknown = probe({
      format: { name: "matroska,webm", durationSeconds, bitRate: 10_000_000 },
    })
    assert.equal(estimateDownloadBytes(unknown, 1, copy), null)
  }
})

test("a conversion never counts more channels than its source has", () => {
  const stereo = probe({ audio: [audio(1, "aac", 2)] })
  const to = (channels: number) =>
    estimateDownloadBytes(
      stereo,
      1,
      spec({ mode: "copy" }, [
        { index: 1, mode: "encode", codec: "aac", channels },
      ]),
    )
  assert.equal(to(8), to(2))
  assert.equal(to(2), bytes(8_000_000 + 160_000))
})
