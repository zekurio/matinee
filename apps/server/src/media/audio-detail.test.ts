import assert from "node:assert/strict"
import { test } from "node:test"

import { audioDetail } from "./audio-detail"

const track = {
  title: null,
  codec: "eac3",
  format: "E-AC-3",
  channels: 6,
  layout: "5.1",
}

test("an untitled track gets its format and layout", () => {
  assert.deepEqual(audioDetail(track), {
    format: "E-AC-3",
    layout: "5.1",
    channels: null,
  })
})

test("a title that says the format and layout leaves nothing", () => {
  assert.deepEqual(
    audioDetail({
      ...track,
      title: "German FLAC Stereo",
      codec: "flac",
      format: "FLAC",
      channels: 2,
      layout: "Stereo",
    }),
    { format: null, layout: null, channels: null },
  )
  assert.deepEqual(
    audioDetail({
      ...track,
      title: "AAC 2.0",
      codec: "aac",
      format: "AAC",
      channels: 2,
      layout: "Stereo",
    }),
    { format: null, layout: null, channels: null },
  )
})

test("a count no layout fits goes to the client", () => {
  assert.deepEqual(audioDetail({ ...track, channels: 9, layout: null }), {
    format: "E-AC-3",
    layout: null,
    channels: 9,
  })
})
