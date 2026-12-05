import type {
  MetadataKeySource,
  MetadataSettings,
  MetadataSettingsUpdate,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"

import { log } from "../log"
import { primeSecretFiles, readSecretFile } from "../overrides"
import { defineSettingStore } from "../settings-store"

/*
 * Metadata provider credentials saved in Postgres over environment variables
 * and `*_FILE` secret files. Saved overrides take precedence, followed by
 * live-read `MATINEE_*_FILE` files (hot-reloaded from disk on read), followed
 * by `MATINEE_*` environment variables.
 */

const MetadataProviderSecrets = t.object({
  tmdbApiKey: t.string().nullable(),
  tvdbApiKey: t.string().nullable(),
  tvdbPin: t.string().nullable(),
})
export type MetadataProviderSecrets = t.infer<typeof MetadataProviderSecrets>

const EMPTY_SECRETS: MetadataProviderSecrets = {
  tmdbApiKey: null,
  tvdbApiKey: null,
  tvdbPin: null,
}

const VARIABLES = new Map<keyof MetadataProviderSecrets, string>([
  ["tmdbApiKey", "MATINEE_TMDB_API_KEY"],
  ["tvdbApiKey", "MATINEE_TVDB_API_KEY"],
  ["tvdbPin", "MATINEE_TVDB_PIN"],
])

const store = defineSettingStore<MetadataProviderSecrets>({
  key: "metadata_providers",
  label: "metadata provider",
  schema: MetadataProviderSecrets.partial(),
  defaults: () => ({ ...EMPTY_SECRETS }),
  overridesOnly: true,
  variables: VARIABLES,
})

let savedCache: MetadataProviderSecrets = { ...EMPTY_SECRETS }
const listeners = new Set<() => void>()

/** Register a callback invoked when saved metadata keys change (e.g., to drop cached tokens). */
export function onMetadataSettingsChange(listener: () => void): void {
  listeners.add(listener)
}

function defaultReadFile(path: string): string {
  return readSecretFile(path)
}

/**
 * Read a secret from `NAME_FILE` (hot-reloaded from disk on every read) or
 * from `NAME` in `envMap`. Returns null when unset, empty, or unreadable.
 */
export function resolveEnvSecret(
  name: string,
  envMap: Readonly<Record<string, string | undefined>> = process.env,
  readFile: (path: string) => string = defaultReadFile,
): string | null {
  const file = envMap[`${name}_FILE`]?.trim()
  if (file) {
    try {
      const value = readFile(file).trim()
      return value || null
    } catch (cause) {
      log.warn(`Couldn't read ${name}_FILE (${file})`, cause)
      return null
    }
  }
  const direct = envMap[name]?.trim()
  return direct || null
}

type ResolvedField = {
  value: string | null
  source: MetadataKeySource
  hasEnv: boolean
}

function resolveField(
  saved: string | null,
  envName: string,
  envMap: Readonly<Record<string, string | undefined>>,
  readFile: (path: string) => string,
): ResolvedField {
  const envValue = resolveEnvSecret(envName, envMap, readFile)
  const trimmedSaved = saved?.trim() || null
  if (trimmedSaved) {
    return { value: trimmedSaved, source: "saved", hasEnv: envValue !== null }
  }
  if (envValue) {
    return { value: envValue, source: "env", hasEnv: true }
  }
  return { value: null, source: "none", hasEnv: false }
}

export type ResolvedMetadataSecrets = {
  tmdbApiKey: ResolvedField
  tvdbApiKey: ResolvedField
  tvdbPin: ResolvedField
}

/** Resolve effective metadata secrets and sources from saved DB overrides and live env/files. */
export function resolveMetadataSecrets(
  saved: MetadataProviderSecrets,
  envMap: Readonly<Record<string, string | undefined>> = process.env,
  readFile: (path: string) => string = defaultReadFile,
): ResolvedMetadataSecrets {
  return {
    tmdbApiKey: resolveField(
      saved.tmdbApiKey,
      "MATINEE_TMDB_API_KEY",
      envMap,
      readFile,
    ),
    tvdbApiKey: resolveField(
      saved.tvdbApiKey,
      "MATINEE_TVDB_API_KEY",
      envMap,
      readFile,
    ),
    tvdbPin: resolveField(saved.tvdbPin, "MATINEE_TVDB_PIN", envMap, readFile),
  }
}

/** Public status view of metadata provider settings (never includes secret values). */
export function describeMetadataSecrets(
  saved: MetadataProviderSecrets,
  envMap: Readonly<Record<string, string | undefined>> = process.env,
  readFile: (path: string) => string = defaultReadFile,
): MetadataSettings {
  const resolved = resolveMetadataSecrets(saved, envMap, readFile)
  return {
    tmdbConfigured: resolved.tmdbApiKey.value !== null,
    tmdbSource: resolved.tmdbApiKey.source,
    tmdbHasEnv: resolved.tmdbApiKey.hasEnv,
    tvdbConfigured: resolved.tvdbApiKey.value !== null,
    tvdbSource: resolved.tvdbApiKey.source,
    tvdbHasEnv: resolved.tvdbApiKey.hasEnv,
    tvdbPinConfigured: resolved.tvdbPin.value !== null,
    tvdbPinSource: resolved.tvdbPin.source,
    tvdbPinHasEnv: resolved.tvdbPin.hasEnv,
  }
}

/** Load saved metadata settings from Postgres into memory (single-flight cached). */
export async function loadMetadataSettings(): Promise<MetadataProviderSecrets> {
  const [loaded] = await Promise.all([
    store.read(),
    primeSecretFiles(VARIABLES.values()),
  ])
  savedCache = loaded
  return loaded
}

/** Effective status of metadata provider keys without exposing secrets. */
export async function metadataSettingsStatus(): Promise<MetadataSettings> {
  const saved = await loadMetadataSettings()
  return describeMetadataSecrets(saved)
}

/** Persist partial updates to saved metadata provider keys and notify listeners immediately. */
export async function saveMetadataSettings(
  input: MetadataSettingsUpdate,
): Promise<MetadataSettings> {
  const current = await loadMetadataSettings()
  const next: MetadataProviderSecrets = {
    tmdbApiKey:
      input.tmdbApiKey === undefined
        ? current.tmdbApiKey
        : input.tmdbApiKey?.trim() || null,
    tvdbApiKey:
      input.tvdbApiKey === undefined
        ? current.tvdbApiKey
        : input.tvdbApiKey?.trim() || null,
    tvdbPin:
      input.tvdbPin === undefined
        ? current.tvdbPin
        : input.tvdbPin?.trim() || null,
  }
  const saved = await store.save(next)
  savedCache = saved
  for (const listener of listeners) listener()
  return describeMetadataSecrets(saved)
}

/** Effective TMDB API key using cached DB overrides plus live `*_FILE` / env lookup. */
export function tmdbApiKeySync(): string | null {
  return resolveField(
    savedCache.tmdbApiKey,
    "MATINEE_TMDB_API_KEY",
    process.env,
    defaultReadFile,
  ).value
}

/** Ensure DB overrides are loaded, then return the effective TMDB API key. */
export async function tmdbApiKey(): Promise<string | null> {
  await loadMetadataSettings()
  return tmdbApiKeySync()
}

/** Whether a TMDB API key is currently available (synchronous, after boot load). */
export function isTmdbConfigured(): boolean {
  return tmdbApiKeySync() !== null
}

/** Ensure DB overrides are loaded, then check whether TMDB is configured. */
export async function hasTmdbApiKey(): Promise<boolean> {
  return (await tmdbApiKey()) !== null
}

export type TvdbCredentials = {
  apiKey: string | null
  pin: string | null
}

/** Effective TheTVDB credentials using cached DB overrides plus live `*_FILE` / env lookup. */
export function tvdbCredentialsSync(): TvdbCredentials {
  const resolved = resolveMetadataSecrets(
    savedCache,
    process.env,
    defaultReadFile,
  )
  return {
    apiKey: resolved.tvdbApiKey.value,
    pin: resolved.tvdbPin.value,
  }
}

/** Ensure DB overrides are loaded, then return the effective TheTVDB credentials. */
export async function tvdbCredentials(): Promise<TvdbCredentials> {
  await loadMetadataSettings()
  return tvdbCredentialsSync()
}

/** Whether a TheTVDB API key is currently available (synchronous, after boot load). */
export function isTvdbConfigured(): boolean {
  return tvdbCredentialsSync().apiKey !== null
}

/** Ensure DB overrides are loaded, then check whether TheTVDB is configured. */
export async function hasTvdbApiKey(): Promise<boolean> {
  return (await tvdbCredentials()).apiKey !== null
}
