import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  ACCOUNT_DISABLED,
  ACCOUNT_EXPIRED,
  accountInactiveMessage,
  accountInactiveReason,
  isAccountActive,
} from "./status"

describe("account active/disabled/expired status", () => {
  const now = new Date("2026-06-01T12:00:00Z")

  it("treats accounts with no disabledAt and no expiresAt as active", () => {
    const account = { disabledAt: null, expiresAt: null }
    assert.equal(accountInactiveReason(account, now), null)
    assert.equal(isAccountActive(account, now), true)
  })

  it("treats accounts expiring in the future as active", () => {
    const account = {
      disabledAt: null,
      expiresAt: new Date("2026-06-01T12:00:01Z"),
    }
    assert.equal(accountInactiveReason(account, now), null)
    assert.equal(isAccountActive(account, now), true)
  })

  it("rejects accounts expired at or before now", () => {
    for (const expiresAt of [
      new Date("2026-06-01T12:00:00Z"),
      new Date("2026-05-01T00:00:00Z"),
    ]) {
      const account = { disabledAt: null, expiresAt }
      assert.equal(accountInactiveReason(account, now), "expired")
      assert.equal(isAccountActive(account, now), false)
    }
    assert.equal(accountInactiveMessage("expired"), ACCOUNT_EXPIRED)
  })

  it("rejects disabled accounts and prefers disabled over expired", () => {
    const disabledOnly = {
      disabledAt: new Date("2026-05-01T00:00:00Z"),
      expiresAt: null,
    }
    assert.equal(accountInactiveReason(disabledOnly, now), "disabled")
    assert.equal(isAccountActive(disabledOnly, now), false)

    const disabledAndExpired = {
      disabledAt: new Date("2026-05-01T00:00:00Z"),
      expiresAt: new Date("2026-05-15T00:00:00Z"),
    }
    assert.equal(accountInactiveReason(disabledAndExpired, now), "disabled")
    assert.equal(accountInactiveMessage("disabled"), ACCOUNT_DISABLED)
  })
})
