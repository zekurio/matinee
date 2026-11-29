import { BlockList, isIP } from "node:net"

import { DEFAULT_LOCAL_NETWORKS, NetworkSettings } from "@matinee/contracts"
import { setting } from "@matinee/db"
import { eq } from "drizzle-orm"

import { db } from "../db"
import { log } from "../log"
import { cachedLoader, upsertSetting } from "../settings-store"

/*
 * The network as an admin described it, see `NetworkSettings`. Loaded
 * once and changed only through `saveNetwork`, with the ranges built into
 * lists already, since every request asks whether it is local.
 */

const KEY = "network"
const SavedNetwork = NetworkSettings.partial()

const NETWORK_DEFAULTS: NetworkSettings = {
  localNetworks: [...DEFAULT_LOCAL_NETWORKS],
  trustedProxies: [],
  uploadBitrate: null,
}

export type NetworkRules = {
  settings: NetworkSettings
  local: BlockList
  trusted: BlockList
}

type Range = { address: string; prefix: number; family: "ipv4" | "ipv6" }

/** An address or CIDR range, or null for text that is neither. */
function parseRange(text: string): Range | null {
  const [address = "", bits, ...rest] = text.split("/")
  const version = isIP(address)
  if (version === 0 || rest.length > 0) return null
  const widest = version === 4 ? 32 : 128
  const prefix = bits === undefined ? widest : Number(bits)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > widest) return null
  return { address, prefix, family: version === 4 ? "ipv4" : "ipv6" }
}

/** The first entry that isn't an address or a range, for telling the admin. */
export function invalidRange(settings: NetworkSettings): string | null {
  return (
    [...settings.localNetworks, ...settings.trustedProxies].find(
      (entry) => parseRange(entry) === null,
    ) ?? null
  )
}

function listOf(ranges: readonly string[]): BlockList {
  const list = new BlockList()
  for (const text of ranges) {
    const range = parseRange(text)
    if (range) list.addSubnet(range.address, range.prefix, range.family)
  }
  return list
}

function rulesOf(settings: NetworkSettings): NetworkRules {
  return {
    settings,
    local: listOf(settings.localNetworks),
    trusted: listOf(settings.trustedProxies),
  }
}

const cache = cachedLoader<NetworkRules>(async () => {
  const [row] = await db.select().from(setting).where(eq(setting.key, KEY))
  const parsed = SavedNetwork.safeParse(row?.value ?? {})
  if (!parsed.success) {
    log.warn(
      "Ignoring saved network settings that no longer validate",
      parsed.error,
    )
  }
  return rulesOf(
    parsed.success ? { ...NETWORK_DEFAULTS, ...parsed.data } : NETWORK_DEFAULTS,
  )
})

/** The settings in use, with their ranges ready to check addresses against. */
export function networkRules(): Promise<NetworkRules> {
  return cache.load()
}

export async function saveNetwork(
  input: NetworkSettings,
): Promise<NetworkRules> {
  await upsertSetting(KEY, input)
  const rules = rulesOf(input)
  cache.set(rules)
  return rules
}
