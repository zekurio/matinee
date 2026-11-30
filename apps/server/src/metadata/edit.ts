import type { TitleCreditInput, TitleTrailerInput } from "@matinee/contracts"
import {
  credit,
  type ExternalIds,
  person,
  type YouTubeTrailer,
} from "@matinee/db"
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm"

import type { Tx } from "../auth/users"
import { isYouTubeId, youTubeId } from "./trailers"

const BATCH_SIZE = 500

export class InvalidTrailerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "InvalidTrailerError"
  }
}

/**
 * Compute the final ordered list of locked fields after a metadata edit:
 * - `lockAll === true` locks every lockable field.
 * - `lockAll === false` unlocks every lockable field.
 * - Explicit `explicit` replaces the lock set verbatim (deduplicated, ordered).
 * - Otherwise, existing locks are preserved and `edited` fields are auto-locked
 *   (minus any `unlocked` fields such as clearing a custom sort name).
 */
export function resolveLocks<Field extends string>(options: {
  all: readonly Field[]
  current: readonly Field[]
  edited: readonly Field[]
  explicit?: readonly Field[]
  lockAll?: boolean
  unlocked?: readonly Field[]
}): Field[] {
  const { all, current, edited, explicit, lockAll, unlocked = [] } = options
  if (lockAll === true) return [...all]
  if (lockAll === false) return []
  const next =
    explicit !== undefined
      ? new Set<Field>(explicit)
      : new Set<Field>([...current, ...edited])
  if (explicit === undefined) {
    for (const field of unlocked) next.delete(field)
  }
  return all.filter((field) => next.has(field))
}

/** Convert user-supplied YouTube URLs or 11-char IDs into stored trailers. */
export function parseTrailerInputs(
  inputs: readonly TitleTrailerInput[],
): YouTubeTrailer[] {
  const seen = new Set<string>()
  const result: YouTubeTrailer[] = []
  for (const item of inputs) {
    const trimmed = item.url.trim()
    const key = isYouTubeId(trimmed) ? trimmed : youTubeId(trimmed)
    if (!key) {
      throw new InvalidTrailerError("Enter a valid YouTube link or video ID.")
    }
    if (seen.has(key)) continue
    seen.add(key)
    result.push({
      key,
      name: item.name?.trim() || null,
      language: item.language ?? null,
    })
  }
  return result
}

/** Trim a nullable text field, turning blank strings into null. */
export function cleanNullableText(
  value: string | null | undefined,
): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

/** Deduplicate trimmed tag lists while preserving order. */
export function cleanTagList(values: readonly string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const value of values) {
    const trimmed = value.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

/** Normalize external IDs map, trimming keys/values and dropping empties. */
export function cleanExternalIds(values: Readonly<ExternalIds>): ExternalIds {
  const cleaned: ExternalIds = {}
  for (const [rawKey, rawValue] of Object.entries(values)) {
    const key = rawKey.trim().toLowerCase()
    const value = rawValue.trim()
    if (!key || !value) continue
    cleaned[key] = value
  }
  return cleaned
}

/**
 * Replace a title's credits from manual admin edits, keeping existing person
 * rows and portraits where matched by TMDB ID or existing title credit name.
 */
export async function saveManualCredits(
  tx: Tx,
  titleId: string,
  credits: readonly TitleCreditInput[],
): Promise<void> {
  const existing = await tx
    .select({ id: person.id, name: person.name })
    .from(credit)
    .innerJoin(person, eq(person.id, credit.personId))
    .where(eq(credit.titleId, titleId))
  const existingByName = new Map<string, string>()
  for (const row of existing) {
    const key = row.name.toLowerCase()
    if (!existingByName.has(key)) existingByName.set(key, row.id)
  }

  await tx.delete(credit).where(eq(credit.titleId, titleId))
  if (credits.length === 0) return

  const byTmdb = new Map<string, string>()
  const tmdbNames = new Map<string, string>()
  const unknownNames = new Map<string, string>()

  for (const entry of credits) {
    const name = entry.name.trim()
    if (!name) continue
    const tmdbId = entry.tmdbId?.trim() || null
    if (tmdbId) {
      if (!tmdbNames.has(tmdbId)) tmdbNames.set(tmdbId, name)
    } else if (!existingByName.has(name.toLowerCase())) {
      const lower = name.toLowerCase()
      if (!unknownNames.has(lower)) unknownNames.set(lower, name)
    }
  }

  const tmdbRows = [...tmdbNames]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([providerId, name]) => ({
      provider: "tmdb" as const,
      providerId,
      name,
      photoId: null,
    }))
  for (let i = 0; i < tmdbRows.length; i += BATCH_SIZE) {
    const rows = await tx
      .insert(person)
      .values(tmdbRows.slice(i, i + BATCH_SIZE))
      .onConflictDoUpdate({
        target: [person.provider, person.providerId],
        targetWhere: isNotNull(person.provider),
        set: { name: sql`excluded.name` },
      })
      .returning({ id: person.id, providerId: person.providerId })
    for (const row of rows) {
      if (row.providerId !== null) byTmdb.set(row.providerId, row.id)
    }
  }

  const byName = new Map<string, string>(existingByName)
  if (unknownNames.size > 0) {
    const names = [...unknownNames.values()]
    await tx
      .insert(person)
      .values(
        names.map((name) => ({
          provider: null,
          providerId: null,
          name,
          photoId: null,
        })),
      )
      .onConflictDoNothing()
    const rows = await tx
      .select({ id: person.id, name: person.name })
      .from(person)
      .where(
        and(
          isNull(person.provider),
          sql`lower(${person.name}) in (select lower(n) from unnest(${sql.param(names)}::text[]) as n)`,
        ),
      )
    for (const row of rows) {
      byName.set(row.name.toLowerCase(), row.id)
    }
  }

  const rows = credits.flatMap((entry, position) => {
    const name = entry.name.trim()
    if (!name) return []
    const tmdbId = entry.tmdbId?.trim() || null
    const personId = tmdbId
      ? byTmdb.get(tmdbId)
      : byName.get(name.toLowerCase())
    if (!personId) return []
    return [
      {
        titleId,
        position,
        personId,
        kind: entry.kind,
        role: entry.role?.trim() || null,
      },
    ]
  })
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    await tx.insert(credit).values(rows.slice(i, i + BATCH_SIZE))
  }
}
