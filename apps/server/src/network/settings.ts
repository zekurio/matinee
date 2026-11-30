import { NetworkSettings } from "@matinee/contracts"

import { env } from "../env"
import { defineSettingStore } from "../settings-store"
import {
  invalidRange,
  networkDefaultsFrom,
  type NetworkRules,
  rulesOf,
} from "./ranges"

export { invalidRange, type NetworkRules }

/*
 * The network as an admin described it, over MATINEE_LOCAL_NETWORKS,
 * MATINEE_TRUSTED_PROXIES, and MATINEE_UPLOAD_BITRATE. Only fields that
 * differ from the environment defaults are saved. Loaded once and changed
 * only through `saveNetwork`, with the ranges built into BlockLists already,
 * since every request asks whether it is local or behind a trusted proxy.
 */

const VARIABLES = new Map<keyof NetworkSettings, string>([
  ["localNetworks", "MATINEE_LOCAL_NETWORKS"],
  ["trustedProxies", "MATINEE_TRUSTED_PROXIES"],
  ["uploadBitrate", "MATINEE_UPLOAD_BITRATE"],
])

/** What the environment sets, falling back to Matinee's private-network defaults. */
export function networkDefaults(): NetworkSettings {
  return networkDefaultsFrom({
    localNetworks: env.MATINEE_LOCAL_NETWORKS,
    trustedProxies: env.MATINEE_TRUSTED_PROXIES,
    uploadBitrate: env.MATINEE_UPLOAD_BITRATE,
  })
}

const store = defineSettingStore<NetworkSettings>({
  key: "network",
  label: "network",
  schema: NetworkSettings.partial(),
  defaults: networkDefaults,
  overridesOnly: true,
  variables: VARIABLES,
})

let cached: NetworkRules | null = null

/** The settings in use, with their ranges ready to check addresses against. */
export async function networkRules(): Promise<NetworkRules> {
  if (cached !== null) return cached
  const settings = await store.read()
  // Preserve a newer save if one completed while the initial load awaited Postgres.
  cached ??= rulesOf(settings)
  return cached
}

/** Save only what differs from the environment defaults. */
export async function saveNetwork(
  input: NetworkSettings,
): Promise<NetworkRules> {
  await store.loadSaved()
  const settings = await store.save(input)
  const rules = rulesOf(settings)
  cached = rules
  return rules
}
