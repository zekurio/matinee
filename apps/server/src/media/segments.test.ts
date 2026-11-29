import assert from "node:assert/strict"
import { test } from "node:test"

import type {
  MediaChapter,
  MediaSegmentKind,
  StoredMediaSegment,
} from "@matinee/contracts"

// segments imports db.ts -> env.ts, which validates DATABASE_URL on load.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const {
  detectChapterSegments,
  markChapterFirstAppearances,
  offer,
  preserveManualSegments,
  readStoredSegments,
  validateManualSegments,
} = await import("./segments")

test("preserveManualSegments keeps manual edits across re-analysis and fills unedited kinds", () => {
  const existing: StoredMediaSegment[] = [
    { kind: "intro", start: 42, end: 132, source: "manual" },
    { kind: "credits", start: 1200, end: 1290, source: "audio" },
  ]
  const detected: StoredMediaSegment[] = [
    {
      kind: "intro",
      start: 50,
      end: 140,
      source: "audio",
      firstAppearance: false,
    },
    { kind: "recap", start: 0, end: 35, source: "chapters" },
    {
      kind: "credits",
      start: 1210,
      end: 1300,
      source: "chapters",
      firstAppearance: false,
    },
  ]

  const merged = preserveManualSegments(existing, detected)
  assert.deepEqual(merged, [
    { kind: "recap", start: 0, end: 35, source: "chapters" },
    { kind: "intro", start: 42, end: 132, source: "manual" },
    {
      kind: "credits",
      start: 1210,
      end: 1300,
      source: "chapters",
      firstAppearance: false,
    },
  ])
})

test("detectChapterSegments and offer support movie credits with post-credits scenes", () => {
  const movieDuration = 7200
  const chapters: MediaChapter[] = [
    { title: "Chapter 1: Prologue", startSeconds: 0, endSeconds: 600 },
    { title: "Opening Credits", startSeconds: 600, endSeconds: 720 },
    { title: "Main Feature", startSeconds: 720, endSeconds: 6600 },
    { title: "End Credits", startSeconds: 6600, endSeconds: 7100 },
    { title: "Post-Credits Scene", startSeconds: 7100, endSeconds: 7200 },
  ]

  const detected = detectChapterSegments(chapters, movieDuration)
  assert.deepEqual(detected, [
    { kind: "intro", start: 600, end: 720, source: "chapters" },
    { kind: "credits", start: 6600, end: 7100, source: "chapters" },
  ])

  // Post-credits scene leaves 100s after credits (>= 5s), so movie credits are offered to skip.
  const offeredWithPostCredits = offer(
    detected.map((segment) => ({ ...segment, firstAppearance: true })),
    movieDuration,
    false,
  )
  assert.equal(offeredWithPostCredits.upNextAt, null)
  assert.deepEqual(offeredWithPostCredits.segments, [
    { kind: "intro", start: 600, end: 720, firstAppearance: true },
    { kind: "credits", start: 6600, end: 7100, firstAppearance: true },
  ])

  // Credits running all the way to EOF are not offered as a skip button.
  const eofCredits: StoredMediaSegment[] = [
    {
      kind: "credits",
      start: 6600,
      end: 7198,
      source: "chapters",
      firstAppearance: true,
    },
  ]
  const offeredEof = offer(eofCredits, movieDuration, false)
  assert.deepEqual(offeredEof.segments, [])
})

test("markChapterFirstAppearances marks episode 1 and newly introduced kinds as firstAppearance", () => {
  const seen = new Set<MediaSegmentKind>()
  const ep1 = markChapterFirstAppearances(
    [
      { kind: "intro", start: 10, end: 95, source: "chapters" },
      { kind: "credits", start: 1300, end: 1380, source: "chapters" },
    ],
    0,
    seen,
  )
  assert.equal(ep1[0]?.firstAppearance, true)
  assert.equal(ep1[1]?.firstAppearance, true)
  for (const segment of ep1) seen.add(segment.kind)

  const ep2 = markChapterFirstAppearances(
    [
      { kind: "recap", start: 0, end: 30, source: "chapters" },
      { kind: "intro", start: 30, end: 115, source: "chapters" },
      { kind: "credits", start: 1300, end: 1380, source: "chapters" },
    ],
    1,
    seen,
  )
  assert.equal(ep2[0]?.firstAppearance, true)
  assert.equal(ep2[1]?.firstAppearance, false)
  assert.equal(ep2[2]?.firstAppearance, false)

  const offered = offer(ep2, 1400, true)
  assert.equal(offered.upNextAt, 1300)
  assert.deepEqual(offered.segments, [
    { kind: "recap", start: 0, end: 30, firstAppearance: true },
    { kind: "intro", start: 30, end: 115, firstAppearance: false },
    { kind: "credits", start: 1300, end: 1380, firstAppearance: false },
  ])
})

test("validateManualSegments sorts, stamps manual source, and rejects invalid bounds", () => {
  const valid = validateManualSegments(
    [
      { kind: "credits", start: 1200, end: 1300.2 },
      { kind: "intro", start: 15, end: 90 },
    ],
    1300,
  )
  assert.deepEqual(valid, [
    { kind: "intro", start: 15, end: 90, source: "manual" },
    { kind: "credits", start: 1200, end: 1300, source: "manual" },
  ])

  assert.throws(() =>
    validateManualSegments([{ kind: "intro", start: 100, end: 100 }], 1300),
  )
  assert.throws(() =>
    validateManualSegments([{ kind: "intro", start: 100, end: 90 }], 1300),
  )
  assert.throws(() =>
    validateManualSegments([{ kind: "intro", start: -1, end: 50 }], 1300),
  )
  assert.throws(() =>
    validateManualSegments([{ kind: "credits", start: 1200, end: 1310 }], 1300),
  )

  const parsed = readStoredSegments([
    { kind: "intro", start: 15, end: 90, source: "manual" },
    {
      kind: "credits",
      start: 1200,
      end: 1300,
      source: "audio",
      firstAppearance: true,
    },
  ])
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0]?.source, "manual")
  assert.equal(parsed[1]?.firstAppearance, true)
})
