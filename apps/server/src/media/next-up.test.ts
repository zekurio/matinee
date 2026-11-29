import assert from "node:assert/strict"
import { test } from "node:test"

import { furthestWatched, nextUpSince } from "./next-up"

const ep = (season: number | null, episode: number | null) => [
  { seasonNumber: season, episodeNumber: episode },
]

// In episode order: the specials, then the seasons, then a file without
// numbers.
const SHOW = [ep(0, 1), ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1), ep(null, null)]

test("the furthest watched episode, not the latest, is the reference", () => {
  assert.equal(furthestWatched(SHOW, new Set([3, 1])), 3)
  assert.equal(furthestWatched(SHOW, new Set([4, 2])), 4)
})

test("specials are the reference only when nothing else is watched", () => {
  assert.equal(furthestWatched(SHOW, new Set([0, 1])), 1)
  assert.equal(furthestWatched(SHOW, new Set([0])), 0)
  assert.equal(furthestWatched(SHOW, new Set()), undefined)
})

test("of the specials alone, the furthest is the reference", () => {
  // S0E1, S0E2, S0E3, then S1E1. Watched S0E1 and S0E3, S0E1 again last.
  const show = [ep(0, 1), ep(0, 2), ep(0, 3), ep(1, 1)]
  assert.equal(furthestWatched(show, new Set([0, 2])), 2)
  assert.equal(furthestWatched(show, new Set([2, 0])), 2)
})

test("a numbered episode is further than a file without numbers", () => {
  assert.equal(furthestWatched(SHOW, new Set([5, 2])), 2)
  assert.equal(furthestWatched(SHOW, new Set([5])), 5)
})

test("a folder's files go by their order", () => {
  const folder = [ep(null, null), ep(null, null), ep(null, null)]
  assert.equal(furthestWatched(folder, new Set([0, 2, 1])), 2)
})

test("0 days in Next Up is no limit", () => {
  const now = new Date("2026-11-29T12:00:00Z")
  assert.equal(nextUpSince(0, now).getTime(), 0)
  assert.equal(nextUpSince(365, now).toISOString(), "2025-11-29T12:00:00.000Z")
})
