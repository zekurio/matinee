import type { TitleKind } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import {
  recommendation,
  recommendationDismissal,
  title,
  titleFeatures,
  profileTitleSignal,
} from "@matinee/db"
import { and, eq, lt, notExists, sql } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"

import { db } from "../db"
import { defineQueue } from "../jobs/queue"
import { hasTmdbApiKey } from "../metadata/settings"
import { fetchFeatures } from "../metadata/tmdb/features"
import { keyOf } from "./keys"

export { keyOf } from "./keys"

export const Feature = t.object({
  kind: t.enum(["movie", "show"]),
  tmdbId: t.string(),
  genreIds: t.array(t.number()),
  keywordIds: t.array(t.number()),
  companyIds: t.array(t.number()),
  people: t.array(
    t.object({
      id: t.string(),
      name: t.string(),
      role: t.enum(["director", "creator", "writer", "actor"]),
    }),
  ),
  originalLanguage: t.string().nullable(),
  year: t.number().nullable(),
  runtimeMinutes: t.number().nullable(),
  ratings: t
    .array(t.object({ country: t.string(), rating: t.string() }))
    .nullable(),
  rating: t.number().nullable(),
  votes: t.number(),
  popularity: t.number(),
  fetchedAt: t.date(),
})
/** How long a title's features stay before they're fetched again. */
const FRESH_MS = 30 * 86400000
/** How long features nothing uses stay before they're deleted. */
const UNUSED_MS = 90 * 86400000
/** Title keys read from `title_features` per statement, a pair each. */
const CHUNK = 500

/** Fetches a title's features from TMDB into `title_features`. */
export const featureJobs = defineQueue({
  id: "title-features",
  name: "Title features",
  description:
    "Fetch the genres, keywords, and people of titles from TMDB, for recommendations.",
  concurrency: 2,
  retryAfterMs: 3600000,
  key: keyOf,
  label: keyOf,
  run: async (ref: { kind: TitleKind; tmdbId: string }) => {
    if (!(await hasTmdbApiKey())) return null
    const value = await fetchFeatures(ref.kind, ref.tmdbId)
    if (value)
      await db
        .insert(titleFeatures)
        .values(value)
        .onConflictDoUpdate({
          target: [titleFeatures.kind, titleFeatures.tmdbId],
          set: value,
        })
    return value
  },
})
/**
 * The stored features of `refs`, by `keyOf`. Missing ones are fetched:
 * waited for with `wait`, which a job of another queue may do, or else
 * queued for next time. Old ones, month-old or from before ratings were
 * fetched, are queued and serve until then, so a refresh of many never
 * holds up a list.
 */
export async function featuresFor(
  refs: { kind: TitleKind; tmdbId: string }[],
  wait = false,
) {
  const unique = [...new Map(refs.map((ref) => [keyOf(ref), ref])).values()]
  const stored = []
  for (let i = 0; i < unique.length; i += CHUNK) {
    const chunk = unique.slice(i, i + CHUNK)
    // Row-value `IN`: Postgres reads the composite primary key's index
    // for it, where an `or` per title grows the statement with the list.
    stored.push(
      ...(await db
        .select()
        .from(titleFeatures)
        .where(
          sql`(${titleFeatures.kind}, ${titleFeatures.tmdbId}) in (${sql.join(
            chunk.map((ref) => sql`(${ref.kind}::text, ${ref.tmdbId}::text)`),
            sql`, `,
          )})`,
        )),
    )
  }
  const result = new Map(stored.map((row) => [keyOf(row), Feature.parse(row)]))
  await Promise.all(
    unique.map(async (ref) => {
      const old = result.get(keyOf(ref))
      if (
        old &&
        old.ratings !== null &&
        old.fetchedAt.getTime() > Date.now() - FRESH_MS
      )
        return
      if (wait && !old) {
        try {
          const value = await featureJobs.run(ref, { priority: "low" })
          if (value) result.set(keyOf(ref), value)
        } catch {
          // The feature queue logs the failure. Keep stale features, or skip this title.
        }
      } else featureJobs.push(ref, { priority: "low" })
    }),
  )
  return result
}

/** Whether a row of another table keys the same title. */
function sameTitle(kind: AnyPgColumn, tmdbId: AnyPgColumn) {
  return and(eq(kind, titleFeatures.kind), eq(tmdbId, titleFeatures.tmdbId))
}

/**
 * Deletes the features of titles nothing uses any more: not watched, not
 * recommended, not dismissed, and in no library. `title_features` has no
 * foreign key to point at, so a title taken out of a library, or one only
 * a request asked for, would otherwise stay for good.
 */
export async function forgetUnusedTitleFeatures(): Promise<void> {
  const cutoff = new Date(Date.now() - UNUSED_MS)
  await db.delete(titleFeatures).where(
    and(
      lt(titleFeatures.fetchedAt, cutoff),
      notExists(
        db
          .select({ tmdbId: profileTitleSignal.tmdbId })
          .from(profileTitleSignal)
          .where(sameTitle(profileTitleSignal.kind, profileTitleSignal.tmdbId)),
      ),
      notExists(
        db
          .select({ tmdbId: recommendation.tmdbId })
          .from(recommendation)
          .where(sameTitle(recommendation.kind, recommendation.tmdbId)),
      ),
      notExists(
        db
          .select({ tmdbId: recommendationDismissal.tmdbId })
          .from(recommendationDismissal)
          .where(
            sameTitle(
              recommendationDismissal.kind,
              recommendationDismissal.tmdbId,
            ),
          ),
      ),
      // ACCESS: A sweep, not a request path: it keeps the features of any
      // title a library has, whoever can see it.
      notExists(
        db
          .select({ id: title.id })
          .from(title)
          .where(
            and(
              eq(title.kind, titleFeatures.kind),
              eq(title.provider, "tmdb"),
              eq(title.providerId, titleFeatures.tmdbId),
            ),
          ),
      ),
    ),
  )
}
