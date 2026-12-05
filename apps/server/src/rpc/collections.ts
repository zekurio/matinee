import type {
  Artwork,
  CatalogTitleSummary,
  Collection,
  CollectionEntry,
  CollectionItem,
  CollectionSummary,
} from "@matinee/contracts"
import type { t } from "@matinee/contracts/schema"
import {
  collection,
  collectionItem,
  type CollectionRow,
  title,
  type TitleRow,
} from "@matinee/db"
import { and, asc, eq, inArray, not, sql } from "drizzle-orm"

import { can, type Viewer } from "../access/viewer"
import { visibleTitles } from "../access/visible"
import { collectionProvider } from "../catalog/cache"
import { catalogCards } from "../catalog/cards"
import { db } from "../db"
import { log } from "../log"
import { placeholders, toArtwork } from "../media/artwork"
import { toSummaries } from "../media/items"
import { sortName } from "../media/title"
import { cleanNullableText } from "../metadata/edit"
import { hasTmdbApiKey } from "../metadata/settings"
import { destinations, lookupLanguage } from "../requests/destinations"
import { authed, notFound } from "./base"

const COLLECTION_GONE = "Collection not found."

type SeriesEntries = {
  /** TMDB part ids in release order, interleaved with missing catalog cards. */
  partOrder: string[] | null
  missingByTmdbId: Map<string, t.infer<typeof CatalogTitleSummary>>
  overview: string | null
  stale: boolean
}

/**
 * Resolves the TMDB film series parts in release order and computes request
 * availability for parts not yet in any library visible to `viewer`. Fails
 * open when TMDB is unconfigured, unreachable, or the viewer lacks catalog
 * access.
 */
async function loadSeriesEntries(
  viewer: Viewer,
  provider: CollectionRow["provider"],
  providerId: string | null,
  memberRows: { title: TitleRow }[],
): Promise<SeriesEntries> {
  const empty: SeriesEntries = {
    partOrder: null,
    missingByTmdbId: new Map(),
    overview: null,
    stale: false,
  }
  if (provider !== "tmdb" || !providerId || !can(viewer, "catalog.read")) {
    return empty
  }
  if (!(await hasTmdbApiKey())) return empty

  try {
    const movieDestinations = await destinations(viewer, "movie")
    const language = lookupLanguage(movieDestinations)
    const series = await collectionProvider(language, providerId)
    const ownedTmdbIds = new Set<string>()
    for (const entry of memberRows) {
      const tmdbId =
        entry.title.provider === "tmdb"
          ? entry.title.providerId
          : entry.title.externalIds.tmdb
      if (tmdbId) ownedTmdbIds.add(tmdbId)
    }
    const candidates = series.value.parts.filter(
      (part) => !ownedTmdbIds.has(part.id),
    )
    const missingByTmdbId = new Map<
      string,
      t.infer<typeof CatalogTitleSummary>
    >()
    if (candidates.length > 0) {
      const cards = await catalogCards(viewer, "movie", candidates)
      for (const { row, card } of cards) {
        if (card.availability.state === "here") continue
        missingByTmdbId.set(row.id, {
          ref: card.ref,
          name: card.name,
          year: card.year,
          poster: card.poster,
          availability: card.availability,
        })
      }
    }
    return {
      partOrder: series.value.parts.map((part) => part.id),
      missingByTmdbId,
      overview: series.value.overview ?? null,
      stale: series.stale,
    }
  } catch (cause) {
    log.warn(`Couldn't load TMDB collection ${providerId}`, cause)
    return empty
  }
}

/**
 * Interleaves owned collection items and missing TMDB parts in series release
 * order when there are missing entries. Falls back to the collection's stored
 * item order for manual or already-complete collections.
 */
function buildCollectionEntries(
  items: CollectionItem[],
  memberRows: { title: TitleRow }[],
  series: SeriesEntries,
): CollectionEntry[] {
  if (!series.partOrder || series.missingByTmdbId.size === 0) {
    return items.map((item) => ({ item, missing: null }))
  }

  const ownedByTmdbId = new Map<string, CollectionItem>()
  for (const [index, entry] of memberRows.entries()) {
    const item = items[index]
    if (!item) continue
    const tmdbId =
      entry.title.provider === "tmdb"
        ? entry.title.providerId
        : entry.title.externalIds.tmdb
    if (tmdbId && !ownedByTmdbId.has(tmdbId)) {
      ownedByTmdbId.set(tmdbId, item)
    }
  }

  const placedTitleIds = new Set<string>()
  const entries: CollectionEntry[] = []

  for (const tmdbId of series.partOrder) {
    const owned = ownedByTmdbId.get(tmdbId)
    if (owned) {
      placedTitleIds.add(owned.title.id)
      entries.push({ item: owned, missing: null })
      continue
    }
    const missing = series.missingByTmdbId.get(tmdbId)
    if (missing) {
      entries.push({ item: null, missing })
    }
  }

  for (const item of items) {
    if (!placedTitleIds.has(item.title.id)) {
      entries.push({ item, missing: null })
    }
  }

  return entries
}

async function loadCollection(viewer: Viewer, id: string): Promise<Collection> {
  const [row] = await db
    .select()
    .from(collection)
    .where(eq(collection.id, id))
    .limit(1)
  if (!row) throw notFound(COLLECTION_GONE)

  const memberRows = await db
    .select({
      title,
      position: collectionItem.position,
      addedAt: collectionItem.addedAt,
    })
    .from(collectionItem)
    .innerJoin(title, eq(title.id, collectionItem.titleId))
    .where(and(eq(collectionItem.collectionId, row.id), visibleTitles(viewer)))
    .orderBy(asc(collectionItem.position), asc(collectionItem.addedAt))

  // Non-editors cannot see collections that hold no titles visible to them.
  if (memberRows.length === 0 && !can(viewer, "title.update")) {
    throw notFound(COLLECTION_GONE)
  }

  const previewIds = memberRows
    .map((entry) => entry.title.posterId)
    .filter((posterId): posterId is string => posterId !== null)
    .slice(0, 4)

  const [summaries, art, series] = await Promise.all([
    toSummaries(
      memberRows.map((entry) => entry.title),
      viewer,
    ),
    placeholders([row.posterId, row.backdropId, ...previewIds]),
    loadSeriesEntries(viewer, row.provider, row.providerId, memberRows),
  ])

  const previewPosters = previewIds.flatMap((posterId) => {
    const resolved = toArtwork(posterId, art)
    return resolved ? [resolved] : []
  })

  const items: CollectionItem[] = memberRows.map((entry, index) => ({
    title: summaries[index]!,
    position: entry.position,
    addedAt: entry.addedAt,
  }))

  return {
    id: row.id,
    name: row.name,
    sortName: row.sortName,
    overview: row.overview ?? series.overview,
    poster: toArtwork(row.posterId, art),
    backdrop: toArtwork(row.backdropId, art),
    provider: row.provider,
    providerId: row.providerId,
    itemCount: summaries.length,
    previewPosters,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    items,
    entries: buildCollectionEntries(items, memberRows, series),
    stale: series.stale,
  }
}

/**
 * Ensure the collection exists and that a library-scoped editor cannot mutate
 * or delete a collection holding titles outside their visible libraries.
 */
async function requireManagedCollection(
  viewer: Viewer,
  id: string,
): Promise<CollectionRow> {
  const [existing] = await db
    .select()
    .from(collection)
    .where(eq(collection.id, id))
    .limit(1)
  if (!existing) throw notFound(COLLECTION_GONE)
  if (viewer.access.libraries !== null) {
    const visible = visibleTitles(viewer)
    if (visible) {
      // ACCESS: verify every existing member title is visible to this editor.
      const [hidden] = await db
        .select({ titleId: collectionItem.titleId })
        .from(collectionItem)
        .innerJoin(title, eq(title.id, collectionItem.titleId))
        .where(and(eq(collectionItem.collectionId, id), not(visible)))
        .limit(1)
      if (hidden) throw notFound(COLLECTION_GONE)
    }
  }
  return existing
}

async function reorderCollectionItems(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  collectionId: string,
  titleIds: readonly string[],
): Promise<void> {
  if (titleIds.length === 0) return
  const values = sql.join(
    titleIds.map(
      (titleId, position) => sql`(${titleId}::uuid, ${position}::int)`,
    ),
    sql`, `,
  )
  await tx.execute(
    sql`update ${collectionItem} as ci set position = v.position from (values ${values}) as v(title_id, position) where ci.collection_id = ${collectionId}::uuid and ci.title_id = v.title_id`,
  )
}

export const collections = {
  list: authed.collections.list.handler(
    async ({ context, input }): Promise<CollectionSummary[]> => {
      const rows: CollectionRow[] = await db
        .select()
        .from(collection)
        .orderBy(asc(collection.sortName), asc(collection.id))
      if (rows.length === 0) return []

      const visibleMembers = await db
        .select({
          collectionId: collectionItem.collectionId,
          titleId: title.id,
          posterId: title.posterId,
        })
        .from(collectionItem)
        .innerJoin(title, eq(title.id, collectionItem.titleId))
        .where(visibleTitles(context.user))
        .orderBy(
          asc(collectionItem.collectionId),
          asc(collectionItem.position),
          asc(collectionItem.addedAt),
        )

      const byCollection = new Map<
        string,
        { count: number; posters: string[]; hasTitle: boolean }
      >()
      for (const member of visibleMembers) {
        const entry = byCollection.get(member.collectionId) ?? {
          count: 0,
          posters: [],
          hasTitle: false,
        }
        entry.count++
        if (member.posterId && entry.posters.length < 4) {
          entry.posters.push(member.posterId)
        }
        if (input.titleId && member.titleId === input.titleId) {
          entry.hasTitle = true
        }
        byCollection.set(member.collectionId, entry)
      }

      const mayEdit = can(context.user, "title.update")
      const shown = rows.filter(
        (row) => mayEdit || (byCollection.get(row.id)?.count ?? 0) > 0,
      )
      if (shown.length === 0) return []

      const artIds: (string | null)[] = []
      for (const row of shown) {
        artIds.push(row.posterId, row.backdropId)
        for (const posterId of byCollection.get(row.id)?.posters ?? []) {
          artIds.push(posterId)
        }
      }
      const art = await placeholders(artIds)

      return shown.map((row) => {
        const stats = byCollection.get(row.id)
        const previewPosters: Artwork[] = (stats?.posters ?? []).flatMap(
          (posterId) => {
            const resolved = toArtwork(posterId, art)
            return resolved ? [resolved] : []
          },
        )
        return {
          id: row.id,
          name: row.name,
          sortName: row.sortName,
          overview: row.overview,
          poster: toArtwork(row.posterId, art),
          backdrop: toArtwork(row.backdropId, art),
          provider: row.provider,
          providerId: row.providerId,
          itemCount: stats?.count ?? 0,
          previewPosters,
          hasTitle: stats?.hasTitle ?? false,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        }
      })
    },
  ),

  get: authed.collections.get.handler(({ context, input }) =>
    loadCollection(context.user, input.id),
  ),

  create: authed.collections.create.handler(async ({ context, input }) => {
    const requestedIds = [...new Set(input.titleIds ?? [])]
    const visibleIds =
      requestedIds.length > 0
        ? new Set(
            (
              await db
                .select({ id: title.id })
                .from(title)
                .where(
                  and(
                    visibleTitles(context.user),
                    inArray(title.id, requestedIds),
                  ),
                )
            ).map((row) => row.id),
          )
        : new Set<string>()
    const orderedIds = requestedIds.filter((id) => visibleIds.has(id))

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(collection)
        .values({
          name: input.name,
          sortName: input.sortName ?? sortName(input.name),
          overview: cleanNullableText(input.overview) ?? null,
          createdBy: context.user.id,
        })
        .returning({ id: collection.id })
      if (!created) throw new Error("Could not create collection.")
      if (orderedIds.length > 0) {
        await tx.insert(collectionItem).values(
          orderedIds.map((titleId, position) => ({
            collectionId: created.id,
            titleId,
            position,
          })),
        )
      }
      return created.id
    })

    return loadCollection(context.user, createdId)
  }),

  update: authed.collections.update.handler(async ({ context, input }) => {
    const existing = await requireManagedCollection(context.user, input.id)

    const nextName = input.name ?? existing.name
    const nextSortName =
      input.sortName === undefined
        ? input.name !== undefined
          ? sortName(nextName)
          : existing.sortName
        : input.sortName === null
          ? sortName(nextName)
          : input.sortName

    await db
      .update(collection)
      .set({
        name: nextName,
        sortName: nextSortName,
        overview:
          input.overview === undefined
            ? existing.overview
            : (cleanNullableText(input.overview) ?? null),
      })
      .where(eq(collection.id, existing.id))

    return loadCollection(context.user, existing.id)
  }),

  remove: authed.collections.remove.handler(async ({ context, input }) => {
    const existing = await requireManagedCollection(context.user, input.id)
    const deleted = await db
      .delete(collection)
      .where(eq(collection.id, existing.id))
      .returning({ id: collection.id })
    if (deleted.length === 0) throw notFound(COLLECTION_GONE)
  }),

  addItems: authed.collections.addItems.handler(async ({ context, input }) => {
    const existing = await requireManagedCollection(context.user, input.id)

    const uniqueIds = [...new Set(input.titleIds)]
    const visible = await db
      .select({ id: title.id })
      .from(title)
      .where(and(visibleTitles(context.user), inArray(title.id, uniqueIds)))
    const visibleSet = new Set(visible.map((row) => row.id))
    const toAdd = uniqueIds.filter((id) => visibleSet.has(id))
    if (toAdd.length === 0) {
      throw notFound("This title isn't in any library.")
    }

    await db.transaction(async (tx) => {
      const [posRow] = await tx
        .select({
          maxPos: sql<number>`coalesce(max(${collectionItem.position}), -1)`,
        })
        .from(collectionItem)
        .where(eq(collectionItem.collectionId, existing.id))
      let nextPos = (posRow?.maxPos ?? -1) + 1
      await tx
        .insert(collectionItem)
        .values(
          toAdd.map((titleId) => ({
            collectionId: existing.id,
            titleId,
            position: nextPos++,
          })),
        )
        .onConflictDoNothing()
      await tx
        .update(collection)
        .set({ updatedAt: new Date() })
        .where(eq(collection.id, existing.id))
    })

    return loadCollection(context.user, existing.id)
  }),

  removeItem: authed.collections.removeItem.handler(
    async ({ context, input }) => {
      const existing = await requireManagedCollection(context.user, input.id)

      await db.transaction(async (tx) => {
        await tx
          .delete(collectionItem)
          .where(
            and(
              eq(collectionItem.collectionId, existing.id),
              eq(collectionItem.titleId, input.titleId),
            ),
          )
        const remaining = await tx
          .select({ titleId: collectionItem.titleId })
          .from(collectionItem)
          .where(eq(collectionItem.collectionId, existing.id))
          .orderBy(asc(collectionItem.position), asc(collectionItem.addedAt))
        await reorderCollectionItems(
          tx,
          existing.id,
          remaining.map((row) => row.titleId),
        )
        await tx
          .update(collection)
          .set({ updatedAt: new Date() })
          .where(eq(collection.id, existing.id))
      })

      return loadCollection(context.user, existing.id)
    },
  ),

  reorder: authed.collections.reorder.handler(async ({ context, input }) => {
    const existing = await requireManagedCollection(context.user, input.id)

    await db.transaction(async (tx) => {
      const current = await tx
        .select({ titleId: collectionItem.titleId })
        .from(collectionItem)
        .where(eq(collectionItem.collectionId, existing.id))
        .orderBy(asc(collectionItem.position), asc(collectionItem.addedAt))
      const currentSet = new Set(current.map((row) => row.titleId))
      const seen = new Set<string>()
      const finalOrder: string[] = []
      for (const titleId of input.titleIds) {
        if (currentSet.has(titleId) && !seen.has(titleId)) {
          seen.add(titleId)
          finalOrder.push(titleId)
        }
      }
      for (const row of current) {
        if (!seen.has(row.titleId)) {
          seen.add(row.titleId)
          finalOrder.push(row.titleId)
        }
      }
      await reorderCollectionItems(tx, existing.id, finalOrder)
      await tx
        .update(collection)
        .set({ updatedAt: new Date() })
        .where(eq(collection.id, existing.id))
    })

    return loadCollection(context.user, existing.id)
  }),
}
