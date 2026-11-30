import { BlockList, isIP } from "node:net"

import {
  DEFAULT_LOCAL_NETWORKS,
  MIN_BITRATE_LIMIT,
  type NetworkSettings,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"

/*
 * Pure IP/CIDR range parsing and environment schemas for network settings.
 * Kept free of `env` and `db` so `env.ts`, `network/settings.ts`, and unit
 * tests can all import it without circular dependencies.
 */

export const MAX_NETWORK_RANGES = 64
export const MAX_UPLOAD_BITRATE = 100_000_000_000

const RANGE_ERROR_HINT = "Use an address or a range like 192.168.0.0/16."

export type Range = {
  address: string
  prefix: number
  family: "ipv4" | "ipv6"
}

export type NetworkRules = {
  settings: NetworkSettings
  local: BlockList
  trusted: BlockList
}

export type NetworkEnvDefaults = {
  localNetworks?: readonly string[]
  trustedProxies?: readonly string[]
  uploadBitrate?: number
}

/** An address or CIDR range, or null for text that is neither. */
export function parseRange(text: string): Range | null {
  const [address = "", bits, ...rest] = text.split("/")
  const version = isIP(address)
  if (version === 0 || rest.length > 0) return null
  if (bits !== undefined && !/^\d{1,3}$/.test(bits)) return null
  const widest = version === 4 ? 32 : 128
  const prefix = bits === undefined ? widest : Number(bits)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > widest) return null
  return { address, prefix, family: version === 4 ? "ipv4" : "ipv6" }
}

/** Split a comma-separated CIDR/IP list, trimming spaces and skipping empties. */
export function parseRangeList(raw: string): string[] {
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
}

/** The first entry in `ranges` that isn't a valid IP or CIDR range, or null. */
export function firstInvalidRange(ranges: readonly string[]): string | null {
  return ranges.find((entry) => parseRange(entry) === null) ?? null
}

/** The first entry that isn't an address or a range, for telling the admin. */
export function invalidRange(settings: NetworkSettings): string | null {
  return firstInvalidRange([
    ...settings.localNetworks,
    ...settings.trustedProxies,
  ])
}

function validateRangeList(raw: string): string | null {
  if (!raw) return null
  const entries = parseRangeList(raw)
  if (entries.length === 0) return RANGE_ERROR_HINT
  if (entries.length > MAX_NETWORK_RANGES) {
    return `Use at most ${MAX_NETWORK_RANGES} addresses or ranges.`
  }
  const invalid = firstInvalidRange(entries)
  if (invalid !== null) {
    return `${invalid} isn't an address or a range like 192.168.0.0/16.`
  }
  return null
}

export const TrustedProxiesEnv = t
  .string()
  .trim()
  .$default("")
  .superRefine((value, ctx) => {
    const error = validateRangeList(value)
    if (error) ctx.addIssue({ path: [], message: error })
  })
  .transform((value) => (value ? parseRangeList(value) : []))

export const LocalNetworksEnv = t
  .string()
  .trim()
  .superRefine((value, ctx) => {
    const error = validateRangeList(value)
    if (error) ctx.addIssue({ path: [], message: error })
  })
  .transform((value) => (value ? parseRangeList(value) : undefined))
  .optional()

export const UploadBitrateEnv = t
  .string()
  .trim()
  .superRefine((value, ctx) => {
    if (!value) return
    if (!/^\d+$/.test(value)) {
      ctx.addIssue({
        path: [],
        message:
          "Use a whole number of bits per second, or leave empty for unlimited.",
      })
      return
    }
    const bps = Number(value)
    if (
      !Number.isSafeInteger(bps) ||
      bps < MIN_BITRATE_LIMIT ||
      bps > MAX_UPLOAD_BITRATE
    ) {
      ctx.addIssue({
        path: [],
        message: `Use between ${MIN_BITRATE_LIMIT} and ${MAX_UPLOAD_BITRATE} bits per second, or leave empty for unlimited.`,
      })
    }
  })
  .transform((value) => (value ? Number(value) : undefined))
  .optional()

export function networkDefaultsFrom(
  values: NetworkEnvDefaults,
): NetworkSettings {
  return {
    localNetworks: values.localNetworks
      ? [...values.localNetworks]
      : [...DEFAULT_LOCAL_NETWORKS],
    trustedProxies: values.trustedProxies ? [...values.trustedProxies] : [],
    uploadBitrate: values.uploadBitrate ?? null,
  }
}

export function listOf(ranges: readonly string[]): BlockList {
  const list = new BlockList()
  for (const text of ranges) {
    const range = parseRange(text)
    if (range) list.addSubnet(range.address, range.prefix, range.family)
  }
  return list
}

export function rulesOf(settings: NetworkSettings): NetworkRules {
  return {
    settings,
    local: listOf(settings.localNetworks),
    trusted: listOf(settings.trustedProxies),
  }
}
