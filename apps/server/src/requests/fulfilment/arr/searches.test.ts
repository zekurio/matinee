import assert from "node:assert/strict"
import { test } from "node:test"

import { searchCooldown } from "./searches"

test("a title searches once per cooldown", () => {
  let now = 0
  const searches = searchCooldown(1000, () => now)
  assert.equal(searches.claim("radarr:movie:1"), true)
  assert.equal(searches.claim("radarr:movie:1"), false)
  // Another title, or the same title on another connection, is its own.
  assert.equal(searches.claim("radarr:movie:2"), true)
  assert.equal(searches.claim("other:movie:1"), true)
  now = 999
  assert.equal(searches.claim("radarr:movie:1"), false)
  now = 1000
  assert.equal(searches.claim("radarr:movie:1"), true)
  assert.equal(searches.claim("radarr:movie:1"), false)
})
