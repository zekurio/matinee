import { oc } from "@orpc/contract"

import { Artwork } from "./artwork"
import { del, get, patch, post, put } from "./contract-routes"
import { t } from "./schema"
import { MediaItem } from "./titles"

export const PlaylistName = t
  .string()
  .trim()
  .min(1, "Give the playlist a name.")
  .max(200, "Use at most 200 characters.")

export const PlaylistOwner = t.object({
  id: t.uuid(),
  username: t.string(),
  displayName: t.string().nullable(),
})
export type PlaylistOwner = t.infer<typeof PlaylistOwner>

/** A user playlist in a list view. */
export const PlaylistSummary = t.object({
  id: t.uuid(),
  name: t.string(),
  description: t.string().nullable(),
  isPublic: t.boolean(),
  isOwner: t.boolean(),
  owner: PlaylistOwner,
  /** How many media files visible to the viewer are in this playlist. */
  itemCount: t.number().int(),
  /** Combined duration in seconds of visible playlist entries whose duration is known. */
  totalDurationSeconds: t.number(),
  /** Up to four preview artworks from visible playlist entries. */
  previewArt: t.array(Artwork),
  createdAt: t.date(),
  updatedAt: t.date(),
})
export type PlaylistSummary = t.infer<typeof PlaylistSummary>

/** One entry in a playlist (entries have their own id so duplicates are supported). */
export const PlaylistEntry = t.object({
  id: t.uuid(),
  position: t.number().int(),
  addedAt: t.date(),
  item: MediaItem,
})
export type PlaylistEntry = t.infer<typeof PlaylistEntry>

/** A playlist with all visible media items in custom order. */
export const Playlist = PlaylistSummary.extend({
  items: t.array(PlaylistEntry),
})
export type Playlist = t.infer<typeof Playlist>

export const PlaylistInput = t.object({
  name: PlaylistName,
  description: t
    .string()
    .trim()
    .max(5000, "Use at most 5000 characters.")
    .nullable()
    .optional(),
  isPublic: t.boolean().$default(false),
  mediaItemIds: t.array(t.uuid()).max(200).optional(),
})
export type PlaylistInput = t.infer<typeof PlaylistInput>

export const PlaylistUpdateInput = t.object({
  id: t.uuid(),
  name: PlaylistName.optional(),
  description: t
    .string()
    .trim()
    .max(5000, "Use at most 5000 characters.")
    .nullable()
    .optional(),
  isPublic: t.boolean().optional(),
})
export type PlaylistUpdateInput = t.infer<typeof PlaylistUpdateInput>

export const PlaylistAddItemsInput = t.object({
  id: t.uuid(),
  mediaItemIds: t.array(t.uuid()).min(1, "Pick at least one item.").max(200),
})
export type PlaylistAddItemsInput = t.infer<typeof PlaylistAddItemsInput>

export const PlaylistRemoveItemInput = t.object({
  id: t.uuid(),
  entryId: t.uuid(),
})
export type PlaylistRemoveItemInput = t.infer<typeof PlaylistRemoveItemInput>

export const PlaylistReorderInput = t.object({
  id: t.uuid(),
  entryIds: t.array(t.uuid()).max(2000),
})
export type PlaylistReorderInput = t.infer<typeof PlaylistReorderInput>

export const playlistsContract = oc.tag("Playlists").router({
  /** The viewer's own playlists plus public playlists from other accounts. */
  list: get("/playlists", "title.read").output(t.array(PlaylistSummary)),
  /** One playlist with its visible media items in order. */
  get: get("/playlists/{id}", "title.read")
    .input(t.object({ id: t.uuid() }))
    .output(Playlist),
  create: post("/playlists", "title.read")
    .input(PlaylistInput)
    .output(Playlist),
  update: patch("/playlists/{id}", "title.read")
    .input(PlaylistUpdateInput)
    .output(Playlist),
  remove: del("/playlists/{id}", "title.read")
    .input(t.object({ id: t.uuid() }))
    .output(t.void()),
  addItems: post("/playlists/{id}/items", "title.read")
    .input(PlaylistAddItemsInput)
    .output(Playlist),
  removeItem: del("/playlists/{id}/items/{entryId}", "title.read")
    .input(PlaylistRemoveItemInput)
    .output(Playlist),
  reorder: put("/playlists/{id}/order", "title.read")
    .input(PlaylistReorderInput)
    .output(Playlist),
})
