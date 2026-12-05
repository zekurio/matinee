import { METADATA_PROVIDERS, type MetadataProviderId } from "@matinee/contracts"
import { sql } from "drizzle-orm"
import {
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

import { createdAt, nullableInValues } from "./columns"
import { artworkRef, title } from "./library"
import { user } from "./users"

/**
 * A local collection or box set grouping movies and/or shows in a custom
 * order. Provider-synced series carry `(provider, providerId)` (for example
 * TMDB film collections); manual collections leave both null.
 */
export const collection = pgTable(
  "collection",
  {
    id: uuid().primaryKey().defaultRandom(),
    name: text().notNull(),
    /** Lowercase name without a leading article, for sorting. */
    sortName: text().notNull(),
    overview: text(),
    posterId: artworkRef(),
    backdropId: artworkRef(),
    /** Metadata provider that owns this collection. Null with `providerId` for manual ones. */
    provider: text().$type<MetadataProviderId>(),
    /** Provider-scoped collection id (such as a TMDB collection id). */
    providerId: text(),
    createdBy: uuid().references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [
    uniqueIndex("collection_provider_identity_uidx")
      .on(t.provider, t.providerId)
      .where(sql`${t.provider} is not null`),
    index("collection_sort_idx").on(t.sortName),
    index("collection_poster_idx")
      .on(t.posterId)
      .where(sql`${t.posterId} is not null`),
    index("collection_backdrop_idx")
      .on(t.backdropId)
      .where(sql`${t.backdropId} is not null`),
    check(
      "collection_provider_check",
      nullableInValues(t.provider, METADATA_PROVIDERS),
    ),
    check(
      "collection_provider_pair_check",
      sql`(${t.provider} is null) = (${t.providerId} is null)`,
    ),
  ],
)

/** A title's membership and display order inside a collection. */
export const collectionItem = pgTable(
  "collection_item",
  {
    collectionId: uuid()
      .notNull()
      .references(() => collection.id, { onDelete: "cascade" }),
    titleId: uuid()
      .notNull()
      .references(() => title.id, { onDelete: "cascade" }),
    position: integer().notNull().default(0),
    addedAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.collectionId, t.titleId] }),
    index("collection_item_position_idx").on(t.collectionId, t.position),
    index("collection_item_title_idx").on(t.titleId),
    check("collection_item_position_check", sql`${t.position} >= 0`),
  ],
)

export type CollectionRow = typeof collection.$inferSelect
export type CollectionItemRow = typeof collectionItem.$inferSelect
