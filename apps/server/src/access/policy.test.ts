import assert from "node:assert/strict"
import test from "node:test"

import {
  type AccessPolicy,
  MANAGES_NOTHING,
  MIN_BITRATE_LIMIT,
} from "@matinee/contracts"

import {
  allowsPermission,
  EVERYTHING,
  mostGenerous,
  overridePermissions,
  toAccess,
  withOverride,
} from "./policy"

function policy(overrides: Partial<AccessPolicy> = {}): AccessPolicy {
  return {
    libraries: { all: false, ids: [] },
    maxBitrate: null,
    transcode: true,
    maxStreams: null,
    downloads: false,
    requests: "off",
    requestLimit: null,
    apiTokens: false,
    manages: MANAGES_NOTHING,
    ...overrides,
  }
}

test("empty policy list yields tightest possible defaults", () => {
  const result = mostGenerous([])
  assert.deepEqual(result.libraries, { all: false, ids: [] })
  assert.equal(result.maxBitrate, MIN_BITRATE_LIMIT)
  assert.equal(result.transcode, false)
  assert.equal(result.maxStreams, 1)
  assert.equal(result.downloads, false)
  assert.equal(result.requests, "off")
  assert.equal(result.apiTokens, false)
})

test("a non-library group does not lift streaming limits of library-opening groups", () => {
  // E.g. built-in Everyone has its libraries removed, while a limited group
  // opens one library with strict bitrate and stream caps.
  const everyoneOptIn = policy({
    libraries: { all: false, ids: [] },
    maxBitrate: null,
    transcode: true,
    maxStreams: null,
    apiTokens: true,
    requests: "ask",
  })
  const family = policy({
    libraries: { all: false, ids: ["lib-movies"] },
    maxBitrate: 8_000_000,
    transcode: false,
    maxStreams: 2,
  })

  const combined = mostGenerous([everyoneOptIn, family])
  assert.deepEqual(combined.libraries, { all: false, ids: ["lib-movies"] })
  assert.equal(combined.maxBitrate, 8_000_000)
  assert.equal(combined.transcode, false)
  assert.equal(combined.maxStreams, 2)
  // Non-streaming capabilities still combine across every group.
  assert.equal(combined.apiTokens, true)
  assert.equal(combined.requests, "ask")
})

test("mostGenerous picks highest rate and shorter window for request quotas", () => {
  const slow = policy({
    requests: "ask",
    requestLimit: { titles: 2, days: 14 },
  })
  const fast = policy({ requests: "ask", requestLimit: { titles: 2, days: 7 } })
  const sameRateLong = policy({
    requests: "ask",
    requestLimit: { titles: 4, days: 14 },
  })
  const unlimited = policy({ requests: "add", requestLimit: null })
  const disabledUnlimited = policy({ requests: "off", requestLimit: null })

  // A group that doesn't grant requests does not make the quota unlimited.
  assert.deepEqual(mostGenerous([slow, disabledUnlimited]).requestLimit, {
    titles: 2,
    days: 14,
  })
  // Higher rate wins.
  assert.deepEqual(mostGenerous([slow, fast]).requestLimit, {
    titles: 2,
    days: 7,
  })
  // Equal rate prefers the shorter rolling window.
  assert.deepEqual(mostGenerous([sameRateLong, fast]).requestLimit, {
    titles: 2,
    days: 7,
  })
  // Unlimited on a granting group wins.
  assert.equal(mostGenerous([fast, unlimited]).requestLimit, null)
})

test("withOverride distinguishes explicit null from omitted fields", () => {
  const base = policy({
    libraries: { all: false, ids: ["lib-1"] },
    maxBitrate: 4_000_000,
    maxStreams: 1,
    manages: { ...MANAGES_NOTHING, requests: "view" },
  })

  const updated = withOverride(base, {
    maxBitrate: null,
    manages: { connections: "manage" },
  })
  assert.equal(updated.maxBitrate, null)
  assert.equal(updated.maxStreams, 1)
  assert.equal(updated.manages.requests, "view")
  assert.equal(updated.manages.connections, "manage")
})

test("overridePermissions splits granted and denied permissions for privilege checks", () => {
  const { allow, deny } = overridePermissions({
    downloads: false,
    requests: "ask",
    manages: { requests: "view" },
  })
  assert.equal(allow.includes("request.create"), true)
  assert.equal(allow.includes("adminRequest.read"), true)
  assert.equal(deny.includes("media.download"), true)
  assert.equal(deny.includes("request.autoApprove"), true)
  assert.equal(deny.includes("adminRequest.approve"), true)
  // Unset areas appear in neither allow nor deny.
  assert.equal(allow.includes("library.scan"), false)
  assert.equal(deny.includes("library.scan"), false)
})

test("allowsPermission caps API tokens to the intersection of account and token permissions", () => {
  const regular = toAccess(
    policy({ downloads: true, requests: "ask", apiTokens: true }),
    false,
  )
  const admin = toAccess(EVERYTHING, true)

  // Session holds everything the account holds.
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "session" },
      "media.download",
    ),
    true,
  )
  assert.equal(
    allowsPermission(regular.permissions, { kind: "session" }, "library.scan"),
    false,
  )

  // API token narrows account permissions.
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "apiToken", permissions: ["media.download"] },
      "media.download",
    ),
    true,
  )
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "apiToken", permissions: ["media.download"] },
      "request.create",
    ),
    false,
  )

  // API token can never grant a permission the account lost or never had.
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "apiToken", permissions: ["all"] },
      "library.scan",
    ),
    false,
  )

  // Admin with a scoped token is still bounded by the token.
  assert.equal(
    allowsPermission(
      admin.permissions,
      { kind: "apiToken", permissions: ["library.scan"] },
      "library.scan",
    ),
    true,
  )
  assert.equal(
    allowsPermission(
      admin.permissions,
      { kind: "apiToken", permissions: ["library.scan"] },
      "adminUser.delete",
    ),
    false,
  )
})
