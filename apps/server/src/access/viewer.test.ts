import assert from "node:assert/strict"
import test from "node:test"

import {
  type AccessPolicy,
  DEVICE_PERMISSIONS,
  MANAGES_NOTHING,
  type Permission,
} from "@matinee/contracts"

import type { Credential } from "../auth/session"
import { clampAccess, EVERYTHING, toAccess } from "./policy"
import { actsForWholeAccount, heldBy } from "./viewer"

const member: AccessPolicy = {
  libraries: { all: true, ids: [] },
  maxBitrate: null,
  transcode: true,
  maxStreams: null,
  downloads: true,
  requests: "ask",
  requestLimit: null,
  apiTokens: true,
  parental: null,
  manages: MANAGES_NOTHING,
  maxProfiles: 2,
}

const full: Credential = {
  kind: "session",
  id: "s",
  scope: "full",
  pinnedProfileId: null,
}
const device: Credential = {
  kind: "session",
  id: "s",
  scope: "device",
  pinnedProfileId: null,
  permissions: DEVICE_PERMISSIONS,
}

function token(permissions: readonly Permission[]): Credential {
  return { kind: "apiToken", id: "t", permissions, profileId: null }
}

test("only a full session as the primary profile, or an all token, acts for the account", () => {
  const primary = { profile: { isPrimary: true } }
  const other = { profile: { isPrimary: false } }
  assert.equal(actsForWholeAccount({ ...primary, credential: full }), true)
  assert.equal(actsForWholeAccount({ ...other, credential: full }), false)
  assert.equal(actsForWholeAccount({ ...primary, credential: device }), false)
  assert.equal(
    actsForWholeAccount({ ...primary, credential: token(["all"]) }),
    true,
  )
  assert.equal(
    actsForWholeAccount({ ...primary, credential: token(["media.play"]) }),
    false,
  )
})

test("heldBy names what the profile and the credential both allow", () => {
  const account = toAccess(member)
  const held = heldBy(account, full)
  assert.ok(held.includes("apiToken.create"))
  assert.ok(held.includes("media.download"))

  const onDevice = heldBy(account, device)
  assert.ok(onDevice.includes("media.play"))
  assert.ok(!onDevice.includes("apiToken.create"))
  assert.ok(!onDevice.includes("account.update"))

  const kid = clampAccess(account, { downloads: false }, false)
  const kidHeld = heldBy(kid, full)
  assert.ok(kidHeld.includes("media.play"))
  assert.ok(!kidHeld.includes("media.download"))
  assert.ok(!kidHeld.includes("account.update"))

  // An admin on a device session holds what such a session may.
  const admin = toAccess(EVERYTHING, true)
  assert.deepEqual(
    [...heldBy(admin, device)].sort(),
    [...DEVICE_PERMISSIONS].sort(),
  )
})
