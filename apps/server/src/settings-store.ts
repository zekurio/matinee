import { isDeepStrictEqual } from "node:util"

import type { SafeParseResult } from "@matinee/contracts/schema-validation"
import { setting } from "@matinee/db"
import { eq } from "drizzle-orm"

import { db } from "./db"
import { log } from "./log"
import { logOverridden, overridesOf } from "./overrides"

/*
 * Shared persistence and single-flight caching for admin settings stored in
 * the `setting` table. Every setting module loads once, deduplicates concurrent
 * boot reads, warns on invalid stored rows, and updates its cache on save.
 */

type SettingExecutor = Pick<typeof db, "insert" | "delete">
type SettingValue = NonNullable<typeof setting.$inferInsert.value>

/** Upsert a JSON value into the `setting` table. */
export async function upsertSetting(
  key: string,
  value: SettingValue,
  executor: SettingExecutor = db,
): Promise<void> {
  await executor
    .insert(setting)
    .values({ key, value })
    .onConflictDoUpdate({
      target: setting.key,
      set: { value, updatedAt: new Date() },
    })
}

/** Delete a row from the `setting` table. */
export async function deleteSetting(
  key: string,
  executor: SettingExecutor = db,
): Promise<void> {
  await executor.delete(setting).where(eq(setting.key, key))
}

/**
 * Single-flight cached loader: deduplicates concurrent initial loads, drops
 * failed promises so the next caller retries, and lets saves replace the value.
 */
export function cachedLoader<T>(read: () => Promise<T>) {
  let value: T | null = null
  let loading: Promise<T> | null = null

  async function load(): Promise<T> {
    if (value !== null) return value
    loading ??= read()
      .then((loaded) => {
        value = loaded
        return loaded
      })
      .finally(() => {
        loading = null
      })
    return loading
  }

  function set(next: T): void {
    value = next
  }

  return { load, set }
}

type SettingSchema<T> = {
  safeParse: (value: SettingValue) => SafeParseResult<T>
}

type SettingStoreOptions<T extends SettingValue> = {
  key: string
  /** Human label for invalid-row warning logs (e.g. "transcoding"). */
  label: string
  schema: SettingSchema<Partial<T>>
  defaults: () => T
  /**
   * When true, only fields differing from `defaults()` are persisted; an empty
   * override object deletes the row. On load, stale overrides that now match
   * defaults are trimmed back to the database.
   */
  overridesOnly?: boolean
  /** Env variable names for fields that can be overridden, logged on boot. */
  variables?: ReadonlyMap<keyof T, string>
}

/**
 * Define a cached, database-backed settings store for a single key in the
 * `setting` table.
 */
export function defineSettingStore<T extends SettingValue>(
  options: SettingStoreOptions<T>,
) {
  const { key, label, schema, defaults, overridesOnly = false } = options

  async function write(next: Partial<T>): Promise<void> {
    if (overridesOnly && Object.keys(next).length === 0) {
      await deleteSetting(key)
      return
    }
    await upsertSetting(key, next)
  }

  const cache = cachedLoader<Partial<T>>(async () => {
    const [row] = await db.select().from(setting).where(eq(setting.key, key))
    const parsed = schema.safeParse(row?.value ?? {})
    if (!parsed.success) {
      log.warn(
        `Ignoring saved ${label} settings that no longer validate`,
        parsed.error,
      )
    }
    const stored = parsed.success ? parsed.data : {}
    if (!overridesOnly) return stored
    // Drop overrides that now match the current environment defaults.
    const overrides = overridesOf(stored, defaults())
    if (row && !isDeepStrictEqual(overrides, stored)) await write(overrides)
    if (options.variables) logOverridden(overrides, options.variables)
    return overrides
  })

  /** The saved partial overrides (loads once from Postgres). */
  async function loadSaved(): Promise<Partial<T>> {
    return cache.load()
  }

  /** Effective settings: saved values merged over current defaults. */
  async function read(): Promise<T> {
    return { ...defaults(), ...(await cache.load()) }
  }

  /** Persist `input` (or only its overrides when `overridesOnly` is set). */
  async function save(input: Partial<T>): Promise<T> {
    const base = defaults()
    const next = overridesOnly ? overridesOf(input, base) : { ...input }
    await write(next)
    cache.set(next)
    return { ...base, ...next }
  }

  return { loadSaved, read, save }
}
