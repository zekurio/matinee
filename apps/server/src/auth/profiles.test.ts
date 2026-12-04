import assert from "node:assert/strict"
import test from "node:test"

import {
  afterPinAttempt,
  isProfileId,
  limitsOf,
  PIN_LOCK_MAX_MS,
  PIN_LOCK_MS,
  PIN_MAX_FAILURES,
  pinWait,
} from "./profile-rules"

const now = new Date("2026-12-01T12:00:00Z")

test("wrong PINs lock the profile on the fifth in a row", () => {
  let row = afterPinAttempt({ pinFailures: 0 }, true, now)
  for (let i = 1; i < PIN_MAX_FAILURES; i++) {
    row = afterPinAttempt(row, false, now)
    assert.equal(row.pinFailures, i)
    assert.equal(row.pinLockedUntil, null)
    assert.equal(pinWait(row, now), 0)
  }
  row = afterPinAttempt(row, false, now)
  assert.equal(row.pinFailures, PIN_MAX_FAILURES)
  assert.equal(row.pinLockedUntil?.getTime(), now.getTime() + PIN_LOCK_MS)
  assert.equal(pinWait(row, now), PIN_LOCK_MS / 1000)
  // The lock runs out on its own.
  const later = new Date(now.getTime() + PIN_LOCK_MS)
  assert.equal(pinWait(row, later), 0)
  // Rounds up, so a client never retries a moment too soon.
  assert.equal(pinWait(row, new Date(later.getTime() - 1)), 1)
})

test("each wrong PIN after a lock doubles it, up to a day", () => {
  let row = afterPinAttempt({ pinFailures: PIN_MAX_FAILURES - 1 }, false, now)
  const waits = [pinWait(row, now)]
  for (let i = 0; i < 10; i++) {
    // Tried once the last lock ran out; the count doesn't start again.
    row = afterPinAttempt(row, false, now)
    waits.push(pinWait(row, now))
  }
  const lock = PIN_LOCK_MS / 1000
  assert.deepEqual(waits.slice(0, 4), [lock, lock * 2, lock * 4, lock * 8])
  assert.equal(Math.max(...waits), PIN_LOCK_MAX_MS / 1000)
  assert.equal(waits.at(-1), PIN_LOCK_MAX_MS / 1000)
  assert.equal(row.pinFailures, PIN_MAX_FAILURES + 10)
  // A right PIN starts over from nothing.
  row = afterPinAttempt(row, true, now)
  assert.deepEqual(row, { pinFailures: 0, pinLockedUntil: null })
  row = afterPinAttempt(row, false, now)
  assert.deepEqual(row, { pinFailures: 1, pinLockedUntil: null })
})

test("a right PIN clears the count", () => {
  const row = afterPinAttempt({ pinFailures: 3 }, true, now)
  assert.deepEqual(row, { pinFailures: 0, pinLockedUntil: null })
})

test("profile ids and limits are parsed before use", () => {
  const id = "8a6e0804-2bd0-4672-b79d-d97027f9071a"
  assert.equal(isProfileId(id), true)
  assert.equal(isProfileId("not-a-uuid"), false)
  assert.equal(isProfileId(""), false)
  assert.equal(limitsOf({ id, limits: null }), null)
  assert.deepEqual(limitsOf({ id, limits: { maxStreams: 1 } }), {
    maxStreams: 1,
  })
})

test("limits that don't parse deny everything rather than follow the account", () => {
  const id = "8a6e0804-2bd0-4672-b79d-d97027f9071a"
  for (const limits of [
    "all",
    { libraries: { all: "yes" } },
    { requests: "always" },
  ]) {
    const parsed = limitsOf({ id, limits })
    assert.notEqual(parsed, null)
    assert.deepEqual(parsed?.libraries, { all: false, ids: [] })
    assert.equal(parsed?.downloads, false)
    assert.equal(parsed?.requests, "off")
    assert.equal(parsed?.parties, false)
    assert.equal(parsed?.transcode, false)
  }
})
