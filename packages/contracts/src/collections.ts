import { oc } from "@orpc/contract"

import { Artwork } from "./artwork"
import { CatalogTitleSummary } from "./catalog"
import { del, get, patch, post, put } from "./contract-routes"
import { MetadataProviderId } from "./library"
import { t } from "./schema"
import { TitleSummary } from "./titles"

export const CollectionName = t
  .string()
  .trim()
  .min(1, "Give the collection a name.")
  .max(200, "Use at most 200 characters.")

const CollectionBase = t.object({
  id: t.uuid(),
  name: t.string(),
  sortName: t.string(),
  overview: t.string().nullable(),
  poster: Artwork.nullable(),
  backdrop: Artwork.nullable(),
  provider: MetadataProviderId.nullable(),
  providerId: t.string().nullable(),
  /** How many titles visible to the viewer are in this collection. */
  itemCount: t.number().int(),
  /** Up to four visible member posters for collage artwork when no poster is set. */
  previewPosters: t.array(Artwork),
  createdAt: t.date(),
  updatedAt: t.date(),
})

/** A collection or box set in a list view. */
export const CollectionSummary = CollectionBase.extend({
  /** True when `titleId` was passed to `collections.list` and this collection contains it. */
  hasTitle: t.boolean(),
})
export type CollectionSummary = t.infer<typeof CollectionSummary>

/** One title placed in a collection at a specific order position. */
export const CollectionItem = t.object({
  title: TitleSummary,
  position: t.number().int(),
  addedAt: t.date(),
})
export type CollectionItem = t.infer<typeof CollectionItem>

/**
 * One slot in a collection's display order: either a library title in the
 * collection (`item`) or a missing part of the TMDB film series (`missing`).
 */
export const CollectionEntry = t.object({
  item: CollectionItem.nullable(),
  missing: CatalogTitleSummary.nullable(),
})
export type CollectionEntry = t.infer<typeof CollectionEntry>

/** A collection with all visible member titles and any missing series entries in display order. */
export const Collection = CollectionBase.extend({
  items: t.array(CollectionItem),
  /**
   * Unified display order combining `items` and any missing parts of a TMDB
   * film series (each with the viewer's request availability). Matches `items`
   * for manual collections, complete collections, or viewers without catalog
   * access.
   */
  entries: t.array(CollectionEntry),
  /** True when missing series entries came from an expired provider cache entry. */
  stale: t.boolean(),
})
export type Collection = t.infer<typeof Collection>

export const CollectionInput = t.object({
  name: CollectionName,
  sortName: t
    .string()
    .trim()
    .min(1, "Give the collection a sort name.")
    .max(200, "Use at most 200 characters.")
    .nullable()
    .optional(),
  overview: t
    .string()
    .trim()
    .max(5000, "Use at most 5000 characters.")
    .nullable()
    .optional(),
  titleIds: t.array(t.uuid()).max(200).optional(),
})
export type CollectionInput = t.infer<typeof CollectionInput>

export const CollectionUpdateInput = t.object({
  id: t.uuid(),
  name: CollectionName.optional(),
  sortName: t
    .string()
    .trim()
    .min(1, "Give the collection a sort name.")
    .max(200, "Use at most 200 characters.")
    .nullable()
    .optional(),
  overview: t
    .string()
    .trim()
    .max(5000, "Use at most 5000 characters.")
    .nullable()
    .optional(),
})
export type CollectionUpdateInput = t.infer<typeof CollectionUpdateInput>

export const CollectionAddItemsInput = t.object({
  id: t.uuid(),
  titleIds: t.array(t.uuid()).min(1, "Pick at least one title.").max(200),
})
export type CollectionAddItemsInput = t.infer<typeof CollectionAddItemsInput>

export const CollectionRemoveItemInput = t.object({
  id: t.uuid(),
  titleId: t.uuid(),
})
export type CollectionRemoveItemInput = t.infer<
  typeof CollectionRemoveItemInput
>

export const CollectionReorderInput = t.object({
  id: t.uuid(),
  titleIds: t.array(t.uuid()).max(1000),
})
export type CollectionReorderInput = t.infer<typeof CollectionReorderInput>

export const collectionsContract = oc.tag("Collections").router({
  /** Collections visible to the signed-in viewer. Optionally checks membership of `titleId`. */
  list: get("/collections", "title.read")
    .input(t.object({ titleId: t.uuid().optional() }))
    .output(t.array(CollectionSummary)),
  /** One collection with its visible titles in custom order. */
  get: get("/collections/{id}", "title.read")
    .input(t.object({ id: t.uuid() }))
    .output(Collection),
  create: post("/collections", "title.update")
    .input(CollectionInput)
    .output(Collection),
  update: patch("/collections/{id}", "title.update")
    .input(CollectionUpdateInput)
    .output(Collection),
  remove: del("/collections/{id}", "title.update")
    .input(t.object({ id: t.uuid() }))
    .output(t.void()),
  addItems: post("/collections/{id}/items", "title.update")
    .input(CollectionAddItemsInput)
    .output(Collection),
  removeItem: del("/collections/{id}/items/{titleId}", "title.update")
    .input(CollectionRemoveItemInput)
    .output(Collection),
  reorder: put("/collections/{id}/order", "title.update")
    .input(CollectionReorderInput)
    .output(Collection),
})
