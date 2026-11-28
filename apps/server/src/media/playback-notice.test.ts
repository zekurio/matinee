import assert from "node:assert/strict"
import { test } from "node:test"

import type { AudioTrack, VideoStream } from "@matinee/contracts"

import { playbackNotice } from "./playback-start"

const truehd = {
  index: 1,
  label: "English",
  language: "en",
  title: null,
  codec: "truehd",
  format: "TrueHD",
  channels: 8,
  layout: "7.1",
  detail: { format: "TrueHD", layout: "7.1", channels: null },
  primary: true,
} satisfies AudioTrack
// SAFETY: playbackNotice reads only the codec.
const hevc = { codec: "hevc" } as VideoStream

const plan = {
  method: "direct",
  reasons: [],
  quality: "original",
  audio: truehd,
  standIn: null,
  convertedAudio: null,
  convertedVideo: null,
  subtitleMode: null,
} satisfies Parameters<typeof playbackNotice>[0]

test("a file that plays as it is says nothing", () => {
  assert.equal(playbackNotice(plan, hevc), null)
})

test("an encode the device needs says what it does", () => {
  assert.deepEqual(
    playbackNotice(
      {
        ...plan,
        method: "transcode",
        reasons: ["video"],
        quality: "1080p-20",
        convertedVideo: "h264",
        convertedAudio: "opus",
      },
      hevc,
    ),
    {
      kind: "transcode",
      video: { from: "HEVC", codec: "H.264", height: 1080 },
      audio: { from: "TrueHD", codec: "Opus", stereo: true },
    },
  )
})

test("a quality the viewer picked says nothing", () => {
  assert.equal(
    playbackNotice(
      {
        ...plan,
        method: "transcode",
        reasons: ["quality"],
        quality: "1080p-20",
        convertedVideo: "h264",
      },
      hevc,
    ),
    null,
  )
})

test("a burned-in subtitle says so even at a picked quality", () => {
  assert.equal(
    playbackNotice(
      {
        ...plan,
        method: "transcode",
        reasons: ["quality", "subtitle"],
        quality: "1080p-20",
        convertedVideo: "h264",
        subtitleMode: "burn-in",
      },
      hevc,
    )?.kind,
    "burn-in",
  )
})

test("a remux that converts the audio says so", () => {
  assert.deepEqual(
    playbackNotice(
      { ...plan, method: "remux", reasons: ["audio"], convertedAudio: "aac" },
      hevc,
    ),
    {
      kind: "audio",
      video: null,
      audio: { from: "TrueHD", codec: "AAC", stereo: true },
    },
  )
})
