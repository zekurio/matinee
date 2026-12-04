import assert from "node:assert/strict"
import test from "node:test"

import { oneByAccount, undoable } from "./rules"

const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 12, minute))

test("two profiles of one account following a request are one asker", () => {
  const followers = [
    { userId: "parent", profileId: "kid", createdAt: at(5) },
    { userId: "other", profileId: "other", createdAt: at(3) },
    { userId: "parent", profileId: "parent", createdAt: at(1) },
  ]
  const askers = oneByAccount(followers)
  // The account's first ask stands for it, and the order is who asked first.
  assert.deepEqual(
    askers.map((f) => [f.userId, f.profileId]),
    [
      ["parent", "parent"],
      ["other", "other"],
    ],
  )

  const sent = {
    status: "approved" as const,
    fulfilmentState: "queued" as const,
    sentAt: null,
  }
  // The household alone asked, so it may still take the request back.
  const household = followers.filter((f) => f.userId === "parent")
  assert.equal(household.length, 2)
  assert.equal(undoable(sent, oneByAccount(household).length), true)
  // Someone else asked too, so it stays.
  assert.equal(undoable(sent, askers.length), false)
})
