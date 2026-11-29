import assert from "node:assert/strict"
import test from "node:test"

import { DEFAULT_LOCAL_NETWORKS, MIN_BITRATE_LIMIT } from "@matinee/contracts"

import { overridesOf } from "../overrides"
import {
  firstInvalidRange,
  invalidRange,
  LocalNetworksEnv,
  MAX_NETWORK_RANGES,
  MAX_UPLOAD_BITRATE,
  networkDefaultsFrom,
  parseRange,
  parseRangeList,
  rulesOf,
  TrustedProxiesEnv,
  UploadBitrateEnv,
} from "./ranges"

test("parseRange accepts valid IPv4/IPv6 addresses and CIDRs and rejects malformed inputs", () => {
  assert.deepEqual(parseRange("127.0.0.1"), {
    address: "127.0.0.1",
    prefix: 32,
    family: "ipv4",
  })
  assert.deepEqual(parseRange("10.0.0.0/8"), {
    address: "10.0.0.0",
    prefix: 8,
    family: "ipv4",
  })
  assert.deepEqual(parseRange("0.0.0.0/0"), {
    address: "0.0.0.0",
    prefix: 0,
    family: "ipv4",
  })
  assert.deepEqual(parseRange("::1"), {
    address: "::1",
    prefix: 128,
    family: "ipv6",
  })
  assert.deepEqual(parseRange("fc00::/7"), {
    address: "fc00::",
    prefix: 7,
    family: "ipv6",
  })
  assert.deepEqual(parseRange("::/0"), {
    address: "::",
    prefix: 0,
    family: "ipv6",
  })

  // Malformed prefixes, empty suffixes, out-of-range masks, and non-IPs.
  for (const bad of [
    "",
    "not-an-ip",
    "256.0.0.1",
    "192.168.1.0/",
    "192.168.1.0/-1",
    "192.168.1.0/33",
    "192.168.1.0/0x10",
    "192.168.1.0/1e1",
    "192.168.1.0/24/8",
    "fc00::/129",
    " 127.0.0.1",
    "127.0.0.1 ",
  ]) {
    assert.equal(
      parseRange(bad),
      null,
      `expected ${JSON.stringify(bad)} invalid`,
    )
  }
})

test("parseRangeList splits comma-separated CIDRs and ignores empty segments", () => {
  assert.deepEqual(parseRangeList(""), [])
  assert.deepEqual(parseRangeList(" , , "), [])
  assert.deepEqual(parseRangeList("127.0.0.1, ::1, 172.16.0.0/12,"), [
    "127.0.0.1",
    "::1",
    "172.16.0.0/12",
  ])
})

test("TrustedProxiesEnv and LocalNetworksEnv validate and normalize env values", () => {
  assert.deepEqual(TrustedProxiesEnv.parse(undefined), [])
  assert.deepEqual(TrustedProxiesEnv.parse(""), [])
  assert.deepEqual(TrustedProxiesEnv.parse("  "), [])
  assert.deepEqual(TrustedProxiesEnv.parse("127.0.0.1, 172.16.0.0/12, ::1"), [
    "127.0.0.1",
    "172.16.0.0/12",
    "::1",
  ])
  assert.equal(TrustedProxiesEnv.safeParse("127.0.0.1, bogus").success, false)
  assert.equal(TrustedProxiesEnv.safeParse("192.168.1.0/").success, false)
  assert.equal(TrustedProxiesEnv.safeParse(",").success, false)

  const tooMany = Array.from(
    { length: MAX_NETWORK_RANGES + 1 },
    (_, i) => `10.0.0.${i}`,
  ).join(",")
  assert.equal(TrustedProxiesEnv.safeParse(tooMany).success, false)

  assert.equal(LocalNetworksEnv.parse(undefined), undefined)
  assert.equal(LocalNetworksEnv.parse(""), undefined)
  assert.equal(LocalNetworksEnv.parse("   "), undefined)
  assert.deepEqual(LocalNetworksEnv.parse("192.168.1.0/24, fd00::/8"), [
    "192.168.1.0/24",
    "fd00::/8",
  ])
  assert.equal(LocalNetworksEnv.safeParse("10.0.0.0/99").success, false)
  assert.equal(LocalNetworksEnv.safeParse(",,").success, false)
})

test("UploadBitrateEnv allows empty for unlimited and enforces integer bounds", () => {
  assert.equal(UploadBitrateEnv.parse(undefined), undefined)
  assert.equal(UploadBitrateEnv.parse(""), undefined)
  assert.equal(UploadBitrateEnv.parse("   "), undefined)
  assert.equal(
    UploadBitrateEnv.parse(String(MIN_BITRATE_LIMIT)),
    MIN_BITRATE_LIMIT,
  )
  assert.equal(UploadBitrateEnv.parse(" 50000000 "), 50_000_000)
  assert.equal(
    UploadBitrateEnv.parse(String(MAX_UPLOAD_BITRATE)),
    MAX_UPLOAD_BITRATE,
  )

  for (const bad of [
    "0",
    "999999",
    "-1000000",
    "1000000.5",
    "1e6",
    "abc",
    String(MAX_UPLOAD_BITRATE + 1),
  ]) {
    assert.equal(
      UploadBitrateEnv.safeParse(bad).success,
      false,
      `expected ${JSON.stringify(bad)} rejected`,
    )
  }
})

test("networkDefaultsFrom applies env defaults and preserves DB override semantics", () => {
  const base = networkDefaultsFrom({})
  assert.deepEqual(base.localNetworks, DEFAULT_LOCAL_NETWORKS)
  assert.deepEqual(base.trustedProxies, [])
  assert.equal(base.uploadBitrate, null)

  const fromEnv = networkDefaultsFrom({
    localNetworks: ["192.168.10.0/24"],
    trustedProxies: ["127.0.0.1", "172.18.0.0/16"],
    uploadBitrate: 40_000_000,
  })
  assert.deepEqual(fromEnv, {
    localNetworks: ["192.168.10.0/24"],
    trustedProxies: ["127.0.0.1", "172.18.0.0/16"],
    uploadBitrate: 40_000_000,
  })

  // Only fields that differ from env defaults are stored as DB overrides.
  const overrides = overridesOf(
    {
      ...fromEnv,
      uploadBitrate: 25_000_000,
    },
    fromEnv,
  )
  assert.deepEqual(overrides, { uploadBitrate: 25_000_000 })

  // Merging DB overrides over env defaults keeps untouched env values intact.
  const effective = { ...fromEnv, ...overrides }
  assert.deepEqual(effective.trustedProxies, ["127.0.0.1", "172.18.0.0/16"])
  assert.deepEqual(effective.localNetworks, ["192.168.10.0/24"])
  assert.equal(effective.uploadBitrate, 25_000_000)

  // Clearing a field back to match env defaults drops the override completely.
  assert.deepEqual(overridesOf(fromEnv, fromEnv), {})
})

test("rulesOf builds matching BlockLists and invalidRange reports the first bad entry", () => {
  const rules = rulesOf(
    networkDefaultsFrom({
      localNetworks: ["192.168.1.0/24", "fd00::/8"],
      trustedProxies: ["127.0.0.1", "172.20.0.0/16"],
    }),
  )

  assert.equal(rules.local.check("192.168.1.42", "ipv4"), true)
  assert.equal(rules.local.check("192.168.2.42", "ipv4"), false)
  assert.equal(rules.local.check("fd12::1", "ipv6"), true)
  assert.equal(rules.local.check("2001:db8::1", "ipv6"), false)

  assert.equal(rules.trusted.check("127.0.0.1", "ipv4"), true)
  assert.equal(rules.trusted.check("172.20.5.9", "ipv4"), true)
  assert.equal(rules.trusted.check("10.0.0.1", "ipv4"), false)

  assert.equal(
    firstInvalidRange(["127.0.0.1", "bad-cidr", "also-bad"]),
    "bad-cidr",
  )
  assert.equal(
    invalidRange({
      localNetworks: ["10.0.0.0/8"],
      trustedProxies: ["127.0.0.1", "192.168.0.0/"],
      uploadBitrate: null,
    }),
    "192.168.0.0/",
  )
})
