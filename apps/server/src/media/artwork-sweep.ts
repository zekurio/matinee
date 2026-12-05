import { rm } from "node:fs/promises"
import { join } from "node:path"

import { ARTWORK_SIZES } from "@matinee/contracts"
import {
  artwork,
  collection,
  credit,
  episode,
  person,
  request,
  season,
  title,
} from "@matinee/db"
import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  or,
  type SQL,
  sql,
} from "drizzle-orm"
import type { PgColumn, PgTable } from "drizzle-orm/pg-core"

import { db } from "../db"
import type { Priority } from "../jobs/queue"
import { log } from "../log"
import {
  ARTWORK_DIR,
  artworkJobKey,
  artworkJobs,
  uploadedArtwork,
} from "./artwork"

type Prefetch = Exclude<Priority, "high">

// A provider image nothing has shown for this long is deleted, row and
// files. It costs only a download to get back.
const ARTWORK_RETENTION_DAYS = 30
const SWEEP_BATCH_SIZE = 500

/** Whether a title, season, episode, person, request, or collection still shows the image. */
async function inUse(id: string): Promise<boolean> {
  const [titles, seasons, episodes, people, requests, collections] =
    await Promise.all([
      // ACCESS: Upload cleanup must check all titles before deleting shared artwork.
      db
        .select({ id: title.id })
        .from(title)
        .where(
          or(
            eq(title.posterId, id),
            eq(title.backdropId, id),
            eq(title.logoId, id),
          ),
        )
        .limit(1),
      db
        .select({ id: season.titleId })
        .from(season)
        .where(eq(season.posterId, id))
        .limit(1),
      db
        .select({ id: episode.titleId })
        .from(episode)
        .where(eq(episode.stillId, id))
        .limit(1),
      db
        .select({ id: person.id })
        .from(person)
        .where(eq(person.photoId, id))
        .limit(1),
      db
        .select({ id: request.id })
        .from(request)
        .where(eq(request.posterId, id))
        .limit(1),
      db
        .select({ id: collection.id })
        .from(collection)
        .where(or(eq(collection.posterId, id), eq(collection.backdropId, id)))
        .limit(1),
    ])
  return (
    titles.length +
      seasons.length +
      episodes.length +
      people.length +
      requests.length +
      collections.length >
    0
  )
}

/** Delete the original and every scaled copy of the artwork `id`. */
async function removeFiles(id: string): Promise<void> {
  const formats = ["jpg", "png", "webp"] as const
  const names = formats.flatMap((format) => [
    `${id}.${format}`,
    ...ARTWORK_SIZES.map((size) => `${id}-${size}.${format}`),
  ])
  await Promise.all(
    names.map((name) => rm(join(ARTWORK_DIR, name), { force: true })),
  ).catch((cause: unknown) =>
    log.warn(`Couldn't delete the files of artwork ${id}`, cause),
  )
}

/**
 * Delete the uploads among `ids` that nothing shows any more, rows and
 * files. Provider images stay, since they cost only a download to get
 * back.
 */
export async function dropUnusedUploads(
  ids: Iterable<string | null>,
): Promise<void> {
  for (const id of await uploadedArtwork(ids)) {
    if (await inUse(id)) continue
    await db.delete(artwork).where(eq(artwork.id, id))
    await removeFiles(id)
  }
}

/** Whether no row of `table` has `artwork.id` in `column`. */
function unusedBy(table: PgTable, column: PgColumn): SQL {
  return notExists(
    db
      .select({ one: sql`1` })
      .from(table)
      .where(eq(column, artwork.id)),
  )
}

/**
 * Delete the people no title credits any more, then the provider images
 * older than `ARTWORK_RETENTION_DAYS` that no title, season, episode,
 * person, request, or collection shows, with their files.
 */
export async function sweepUnusedArtwork(): Promise<{
  people: number
  artwork: number
}> {
  let people = 0
  for (;;) {
    const orphans = db
      .select({ id: person.id })
      .from(person)
      .where(
        notExists(
          db
            .select({ one: sql`1` })
            .from(credit)
            .where(eq(credit.personId, person.id)),
        ),
      )
      .limit(SWEEP_BATCH_SIZE)
      .for("update", { skipLocked: true })
    const deleted = await db
      .delete(person)
      .where(inArray(person.id, orphans))
      .returning({ id: person.id })
    people += deleted.length
    if (deleted.length < SWEEP_BATCH_SIZE) break
  }

  let images = 0
  const cutoff = new Date(Date.now() - ARTWORK_RETENTION_DAYS * 24 * 3600_000)
  for (;;) {
    // ACCESS: The sweep checks every title, whoever can see it.
    const unused = db
      .select({ id: artwork.id })
      .from(artwork)
      .where(
        and(
          isNotNull(artwork.url),
          lt(artwork.createdAt, cutoff),
          unusedBy(title, title.posterId),
          unusedBy(title, title.backdropId),
          unusedBy(title, title.logoId),
          unusedBy(season, season.posterId),
          unusedBy(episode, episode.stillId),
          unusedBy(person, person.photoId),
          unusedBy(request, request.posterId),
          unusedBy(collection, collection.posterId),
          unusedBy(collection, collection.backdropId),
        ),
      )
      .limit(SWEEP_BATCH_SIZE)
      .for("update", { skipLocked: true })
    const deleted = await db
      .delete(artwork)
      .where(inArray(artwork.id, unused))
      .returning({ id: artwork.id })
    for (const { id } of deleted) await removeFiles(id)
    images += deleted.length
    if (deleted.length < SWEEP_BATCH_SIZE) break
  }

  if (people > 0 || images > 0) {
    log.info(
      `Deleted ${people} uncredited ${people === 1 ? "person" : "people"} and ${images} unused provider image${images === 1 ? "" : "s"}`,
    )
  }
  return { people, artwork: images }
}

/** Artwork that `column` of `table` uses and that lacks a placeholder. */
function lackingPlaceholder(table: PgTable, column: PgColumn) {
  return db
    .selectDistinct({ id: artwork.id })
    .from(table)
    .innerJoin(artwork, eq(artwork.id, column))
    .where(isNull(artwork.blurhash))
}

/**
 * Download every image a title, season, episode, person, or collection uses
 * that the server has no placeholder for. Title posters and backdrops go first.
 */
export async function prefetchArtwork(
  options: { signal?: AbortSignal; progress?: (fraction: number) => void } = {},
): Promise<void> {
  const [covers, rest] = await Promise.all([
    Promise.all([
      lackingPlaceholder(title, title.posterId),
      lackingPlaceholder(title, title.backdropId),
    ]),
    Promise.all([
      lackingPlaceholder(season, season.posterId),
      lackingPlaceholder(episode, episode.stillId),
      lackingPlaceholder(title, title.logoId),
      lackingPlaceholder(person, person.photoId),
      lackingPlaceholder(collection, collection.posterId),
      lackingPlaceholder(collection, collection.backdropId),
    ]),
  ])
  const due = new Map<string, Prefetch>()
  for (const { id } of covers.flat()) due.set(id, "normal")
  for (const { id } of rest.flat()) if (!due.has(id)) due.set(id, "low")
  let done = 0
  const jobs = [...due].map(([id, priority]) =>
    artworkJobs
      .run({ id, size: "small" }, { priority })
      .catch(() => {
        // Logged by the queue.
      })
      .finally(() => options.progress?.(++done / due.size)),
  )
  options.signal?.addEventListener("abort", () => {
    for (const id of due.keys()) {
      artworkJobs.cancel(artworkJobKey({ id, size: "small" }))
    }
  })
  await Promise.all(jobs)
}
