import assert from "node:assert/strict"
import test from "node:test"

import { isDismissedFromHome } from "./watchlist"

test("isDismissedFromHome hides titles dismissed at or after latest activity", () => {
  const watchedAt = new Date("2026-05-01T12:00:00Z")
  const sameInstant = new Date("2026-05-01T12:00:00Z")
  const dismissedAfter = new Date("2026-05-01T12:05:00Z")

  assert.equal(isDismissedFromHome(null, watchedAt), false)
  assert.equal(isDismissedFromHome(sameInstant, watchedAt), true)
  assert.equal(isDismissedFromHome(dismissedAfter, watchedAt), true)
})

test("a new play strictly after dismissal restores the title on Home", () => {
  const dismissedAt = new Date("2026-05-01T12:05:00Z")
  const playedAgainAt = new Date("2026-05-02T18:30:00Z")

  assert.equal(isDismissedFromHome(dismissedAt, playedAgainAt), false)
})
