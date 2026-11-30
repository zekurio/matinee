import assert from "node:assert/strict"
import { test } from "node:test"

// ffprobe imports env.ts, which validates DATABASE_URL on load.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { readProbe } = await import("./ffprobe")
const { frameCaptureSeekSeconds } = await import("./frame-capture")

const baseStream = {
  index: 0,
  codec_type: "video",
  codec_name: "h264",
  width: 1920,
  height: 1080,
  avg_frame_rate: "24000/1001",
}

test("readProbe parses chapters, trims titles case-insensitively, and sorts by start time", () => {
  const stdout = JSON.stringify({
    format: { format_name: "matroska,webm", duration: "1800.0" },
    streams: [baseStream],
    chapters: [
      {
        start_time: "600.5",
        end_time: "1750",
        tags: { TITLE: "  Act Two  " },
      },
      {
        start_time: "0.000000",
        end_time: "120.25",
        tags: { title: "Opening" },
      },
      {
        start_time: "120.25",
        end_time: "600.5",
        tags: { title: "   " },
      },
      {
        start_time: "1750",
        end_time: "1800",
      },
    ],
  })

  const probe = readProbe(stdout)
  assert.deepEqual(probe.chapters, [
    { title: "Opening", startSeconds: 0, endSeconds: 120.25 },
    { title: null, startSeconds: 120.25, endSeconds: 600.5 },
    { title: "Act Two", startSeconds: 600.5, endSeconds: 1750 },
    { title: null, startSeconds: 1750, endSeconds: 1800 },
  ])
})

test("readProbe drops invalid, negative, or inverted chapter entries and defaults to empty array", () => {
  const stdout = JSON.stringify({
    format: { format_name: "mp4", duration: "900" },
    streams: [baseStream],
    chapters: [
      { start_time: "-5", end_time: "10", tags: { title: "Negative" } },
      { start_time: "200", end_time: "200", tags: { title: "Zero length" } },
      { start_time: "300", end_time: "250", tags: { title: "Inverted" } },
      { start_time: "N/A", end_time: "100", tags: { title: "Missing start" } },
      { start_time: "50", end_time: "150", tags: { title: "Valid" } },
    ],
  })

  const probe = readProbe(stdout)
  assert.deepEqual(probe.chapters, [
    { title: "Valid", startSeconds: 50, endSeconds: 150 },
  ])

  const withoutChapters = readProbe(
    JSON.stringify({
      format: { format_name: "mp4", duration: "900" },
      streams: [baseStream],
    }),
  )
  assert.deepEqual(withoutChapters.chapters, [])
  assert.equal(withoutChapters.attachedPicIndex, null)
  assert.equal(withoutChapters.tags, null)
})

test("readProbe records attached_pic cover art index and prefers cover/poster stream", () => {
  const stdout = JSON.stringify({
    format: { format_name: "matroska,webm", duration: "5400" },
    streams: [
      baseStream,
      {
        index: 2,
        codec_type: "video",
        codec_name: "mjpeg",
        width: 600,
        height: 900,
        disposition: { attached_pic: 1 },
        tags: { filename: "back.jpg" },
      },
      {
        index: 3,
        codec_type: "video",
        codec_name: "png",
        width: 1000,
        height: 1500,
        disposition: { attached_pic: 1 },
        tags: { filename: "cover.png" },
      },
    ],
  })

  const probe = readProbe(stdout)
  assert.equal(probe.video?.index, 0)
  assert.equal(probe.attachedPicIndex, 3)
})

test("readProbe parses embedded format.tags case-insensitively and ignores creation_time", () => {
  const stdout = JSON.stringify({
    format: {
      format_name: "mov,mp4,m4a,3gp,3g2,mj2",
      duration: "6000",
      tags: {
        TITLE: "  Home Movie  ",
        DESCRIPTION: "Summer trip footage.",
        DATE: "2019-07-14",
        creation_time: "2026-01-01T00:00:00Z",
      },
    },
    streams: [baseStream],
  })

  const probe = readProbe(stdout)
  assert.deepEqual(probe.tags, {
    title: "Home Movie",
    overview: "Summer trip footage.",
    year: 2019,
  })

  const onlyCreationTime = readProbe(
    JSON.stringify({
      format: {
        format_name: "mp4",
        duration: "600",
        tags: { creation_time: "2026-01-01T00:00:00Z" },
      },
      streams: [baseStream],
    }),
  )
  assert.equal(onlyCreationTime.tags, null)
})

test("frameCaptureSeekSeconds picks 10% duration or 10s for short/unknown clips", () => {
  assert.equal(frameCaptureSeekSeconds(null), 10)
  assert.equal(frameCaptureSeekSeconds(0), 10)
  assert.equal(frameCaptureSeekSeconds(5), 0.5)
  assert.equal(frameCaptureSeekSeconds(45), 10)
  assert.equal(frameCaptureSeekSeconds(3600), 360)
})
