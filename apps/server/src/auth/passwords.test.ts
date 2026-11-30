import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  hashPassword,
  parsePhcArgon2id,
  verifyPassword,
  verifyPasswordOrDummy,
} from "./passwords"

describe("Argon2id password hashing", () => {
  it("encodes hashes in standard PHC format with OWASP defaults", async () => {
    const hash = await hashPassword("correct-horse-battery-staple")
    assert.match(
      hash,
      /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/,
    )
    const parsed = parsePhcArgon2id(hash)
    assert.ok(parsed)
    assert.equal(parsed.memory, 65536)
    assert.equal(parsed.passes, 3)
    assert.equal(parsed.parallelism, 1)
    assert.equal(parsed.salt.length, 16)
    assert.equal(parsed.hash.length, 32)
  })

  it("uses a fresh random salt per hash", async () => {
    const first = await hashPassword("same-password-123")
    const second = await hashPassword("same-password-123")
    assert.notEqual(first, second)
    assert.equal(await verifyPassword("same-password-123", first), true)
    assert.equal(await verifyPassword("same-password-123", second), true)
  })

  it("verifies matching passwords and rejects mismatches without trimming", async () => {
    const password = "  pässwörd with spaces 🎬  "
    const hash = await hashPassword(password)
    assert.equal(await verifyPassword(password, hash), true)
    assert.equal(await verifyPassword(password.trim(), hash), false)
    assert.equal(await verifyPassword("wrong-password", hash), false)
    assert.equal(await verifyPassword("", hash), false)
  })

  it("rejects malformed or unsafe PHC hashes", async () => {
    const invalid = [
      "",
      "plain-text",
      "$argon2i$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "$argon2id$v=18$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      // Memory above the safety cap (262144 KiB)
      "$argon2id$v=19$m=999999,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      // Passes above safety cap
      "$argon2id$v=19$m=65536,t=99,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      // Salt too short (4 bytes)
      "$argon2id$v=19$m=65536,t=3,p=1$AAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      // Non-canonical base64
      "$argon2id$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAB$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    ]
    for (const candidate of invalid) {
      assert.equal(parsePhcArgon2id(candidate), null, candidate)
      assert.equal(await verifyPassword("anything", candidate), false)
    }
  })

  it("runs dummy verification when hash is null and returns false", async () => {
    const ok = await verifyPasswordOrDummy("some-password", null)
    assert.equal(ok, false)

    const real = await hashPassword("real-password-42")
    assert.equal(await verifyPasswordOrDummy("real-password-42", real), true)
    assert.equal(await verifyPasswordOrDummy("wrong-password-42", real), false)
  })
})
