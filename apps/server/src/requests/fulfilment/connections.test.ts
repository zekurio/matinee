import assert from "node:assert/strict"
import test from "node:test"

import type { TitleFacts } from "./types"

// The module builds a pool on import, which a condition check never asks
// to connect; it only needs the URL to exist.
process.env.DATABASE_URL ??= "postgres://matinee@localhost/matinee"
const { matchedConditions } = await import("./connections")

const facts: TitleFacts = {
  kind: "movie",
  anime: false,
  genres: [28],
  language: "en",
  keywords: [],
}

/** No condition, for a rule told apart by the ones a test fills in. */
const none = {
  matchUsers: false,
  users: [],
  genres: [],
  languages: [],
  keywords: [],
}

test("a rule whose accounts all went matches nobody", () => {
  // Scoped to `alice`, then deleted: `fulfilment_rule_user` cascaded her
  // row away, leaving the scope and no account in it. The rule must not
  // widen to everyone's requests.
  const orphaned = { ...none, matchUsers: true, genres: [28] }
  assert.equal(matchedConditions(orphaned, facts, null), 0)
  assert.equal(matchedConditions(orphaned, facts, "alice"), 0)
})

test("a rule matches the accounts it names, and only them", () => {
  const scoped = { ...none, matchUsers: true, users: ["alice", "bob"] }
  assert.equal(matchedConditions(scoped, facts, "alice"), 1)
  assert.equal(matchedConditions(scoped, facts, "bob"), 1)
  assert.equal(matchedConditions(scoped, facts, "carol"), 0)
  assert.equal(matchedConditions(scoped, facts, null), 0)
})

test("a rule about anyone counts its other conditions", () => {
  assert.equal(matchedConditions({ ...none, genres: [28] }, facts, null), 1)
  assert.equal(matchedConditions({ ...none, genres: [35] }, facts, "alice"), 0)
  assert.equal(
    matchedConditions(
      { ...none, matchUsers: true, users: ["alice"], genres: [28] },
      facts,
      "alice",
    ),
    2,
  )
})
