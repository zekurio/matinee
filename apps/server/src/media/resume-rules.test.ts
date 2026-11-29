import assert from "node:assert/strict"
import { test } from "node:test"

import { RESUME_DEFAULTS } from "@matinee/contracts"

import { resumeDecision, resumeMarks } from "./resume-rules"

const EPISODE = 1_800
const CLIP = 120

/** A report from a sitting that played a minute; `closed` ends it. */
const decide = (
  position: number,
  duration: number | null,
  closed = true,
  settings = RESUME_DEFAULTS,
) =>
  resumeDecision(
    { positionSeconds: position, playedSeconds: 60, closed },
    duration,
    settings,
  )

test("a stop up to 5% leaves nothing to resume", () => {
  assert.equal(decide(60, EPISODE), "clear")
  assert.equal(decide(90, EPISODE), "clear")
  assert.equal(decide(0, EPISODE), "clear")
})

test("only the closing report clears", () => {
  // A player reports near the start before it seeks to the resume point.
  assert.equal(decide(1, EPISODE, false), "skip")
})

test("a sitting that didn't play doesn't clear", () => {
  const stop = (playedSeconds?: number) =>
    resumeDecision(
      { positionSeconds: 0, playedSeconds, closed: true },
      EPISODE,
      RESUME_DEFAULTS,
    )
  // The stream failed, or the person backed out before the seek landed.
  assert.equal(stop(0), "skip")
  assert.equal(stop(1.5), "skip")
  assert.equal(stop(undefined), "skip")
  assert.equal(stop(2), "clear")
})

test("between 5% and 90% the position is kept", () => {
  assert.equal(decide(91, EPISODE), "save")
  assert.equal(decide(1_620, EPISODE), "save")
  assert.equal(decide(900, EPISODE, false), "save")
})

test("the last report wins, even before the resume point kept", () => {
  // Kept at 1,200 s, then a seek back to 300 s: it resumes there.
  assert.equal(decide(1_200, EPISODE, false), "save")
  assert.equal(decide(300, EPISODE, false), "save")
  assert.equal(decide(300, EPISODE), "save")
})

test("past 90% the file is watched, on any report", () => {
  assert.equal(decide(1_621, EPISODE), "complete")
  assert.equal(decide(1_621, EPISODE, false), "complete")
})

test("the last second counts as the end", () => {
  const settings = { ...RESUME_DEFAULTS, maxPercent: 100 }
  assert.equal(decide(1_799.5, EPISODE, true, settings), "complete")
  assert.equal(decide(1_799, EPISODE, true, settings), "save")
})

test("a short file is watched once a sitting past 5% ends", () => {
  assert.equal(decide(6, CLIP), "clear")
  assert.equal(decide(6.1, CLIP), "complete")
  assert.equal(decide(7, CLIP, false), "save")
  assert.equal(decide(110, CLIP, false), "complete")
  assert.deepEqual(resumeMarks(CLIP, RESUME_DEFAULTS), {
    resumeFrom: 6,
    watchedFrom: 6,
  })
})

test("the marks are where the decision changes", () => {
  const cases = [
    { duration: EPISODE, settings: RESUME_DEFAULTS },
    { duration: CLIP, settings: RESUME_DEFAULTS },
    { duration: CLIP, settings: { ...RESUME_DEFAULTS, minPercent: 0 } },
    { duration: EPISODE, settings: { ...RESUME_DEFAULTS, minPercent: 0 } },
  ]
  for (const { duration, settings } of cases) {
    const marks = resumeMarks(duration, settings)
    assert.ok(marks)
    const at = (position: number) => decide(position, duration, true, settings)
    assert.equal(at(marks.resumeFrom), "clear")
    assert.notEqual(at(marks.resumeFrom + 0.01), "clear")
    assert.notEqual(at(marks.watchedFrom), "complete")
    assert.equal(at(marks.watchedFrom + 0.01), "complete")
  }
})

test("with no minimum share, only the start leaves nothing to resume", () => {
  const settings = { ...RESUME_DEFAULTS, minPercent: 0 }
  assert.equal(decide(0, CLIP, true, settings), "clear")
  assert.equal(decide(0.5, CLIP, true, settings), "complete")
  assert.equal(decide(0.5, EPISODE, true, settings), "save")
})

test("a file of unknown runtime keeps its position and is never watched", () => {
  assert.equal(decide(5_000, null), "save")
  assert.equal(decide(0, null, false), "skip")
  assert.equal(resumeMarks(null, RESUME_DEFAULTS), null)
})

test("a closing report at the start clears a file of unknown runtime", () => {
  assert.equal(decide(0, null), "clear")
  assert.equal(
    resumeDecision(
      { positionSeconds: 0, playedSeconds: 0, closed: true },
      null,
      RESUME_DEFAULTS,
    ),
    "skip",
  )
})

test("no minimum duration makes no file short", () => {
  const settings = { ...RESUME_DEFAULTS, minDurationSeconds: 0 }
  assert.deepEqual(resumeMarks(CLIP, settings), {
    resumeFrom: 6,
    watchedFrom: 108,
  })
})
