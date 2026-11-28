import assert from "node:assert/strict"
import { test } from "node:test"

import { growthScale, shareOf, watchScaleTop } from "./scale"

/*
 * The charts' scales, which both clients draw as they come. Each case is
 * one a client got wrong, or two clients got differently, before.
 */

test("watch time tops out at whole minutes up to an hour", () => {
  assert.equal(watchScaleTop(0), 60)
  assert.equal(watchScaleTop(25 * 60), 25 * 60)
  assert.equal(watchScaleTop(26 * 60), 30 * 60)
  assert.equal(watchScaleTop(60 * 60), 60 * 60)
})

test("watch time past an hour tops out at round hours", () => {
  // 70 minutes stood at 1.5 hours on the web and 2 in the app.
  assert.equal(watchScaleTop(70 * 60), 1.5 * 3600)
  assert.equal(watchScaleTop(7 * 3600), 8 * 3600)
  assert.equal(watchScaleTop(110 * 3600), 150 * 3600)
})

test("growth starts from zero for a library that grew from little", () => {
  assert.deepEqual(growthScale([0, 3, 12]), { bottom: 0, top: 15 })
  assert.deepEqual(growthScale([]), { bottom: 0, top: 1 })
})

test("growth starts under the lowest count for a library that grew by little", () => {
  // A count is a number of files, not of seconds, and the line is drawn
  // between these, so its changes show.
  const scale = growthScale([1180, 1190, 1204])
  assert.ok(scale.bottom > 0 && scale.bottom <= 1180, `${scale.bottom}`)
  assert.ok(scale.top >= 1204, `${scale.top}`)
  assert.ok(Number.isInteger(scale.bottom) && Number.isInteger(scale.top))
})

test("growth of a library that didn't change keeps whole files", () => {
  assert.deepEqual(growthScale([10, 10]), { bottom: 9, top: 11 })
})

test("shares", () => {
  assert.equal(shareOf(1, 4), 0.25)
  assert.equal(shareOf(1, 0), 0)
})
