import type { Artwork, Playlist, PlaylistSummary } from "@matinee/contracts"
import { mediaItem, playlist, playlistItem, title, user } from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import { visibleItems } from "../access/visible"
import { db } from "../db"
import { placeholders, toArtwork } from "../media/artwork"
import { publicItems } from "../media/items"
import { cleanNullableText } from "../metadata/edit"
import { authed, notFound } from "./base"

const PLAYLIST_GONE = "Playlist not found."

async function requireOwnedPlaylist(viewer: Viewer, id: string) {
  const [row] = await db
    .select()
    .from(playlist)
    .where(eq(playlist.id, id))
    .limit(1)
  if (!row) throw notFound(PLAYLIST_GONE)
  if (row.ownerId !== viewer.id) {
    if (!row.isPublic) throw notFound(PLAYLIST_GONE)
    throw new ORPCError("FORBIDDEN", {
      message: "Only the playlist owner can change this playlist.",
    })
  }
  return row
}

async function loadPlaylist(viewer: Viewer, id: string): Promise<Playlist> {
  const [row] = await db
    .select({
      playlist,
      owner: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
      },
    })
    .from(playlist)
    .innerJoin(user, eq(user.id, playlist.ownerId))
    .where(
      and(
        eq(playlist.id, id),
        or(eq(playlist.ownerId, viewer.id), eq(playlist.isPublic, true)),
      ),
    )
    .limit(1)
  if (!row) throw notFound(PLAYLIST_GONE)

  const entryRows = await db
    .select({
      entry: playlistItem,
      item: mediaItem,
    })
    .from(playlistItem)
    .innerJoin(mediaItem, eq(mediaItem.id, playlistItem.mediaItemId))
    .where(
      and(eq(playlistItem.playlistId, row.playlist.id), visibleItems(viewer)),
    )
    .orderBy(asc(playlistItem.position), asc(playlistItem.addedAt))

  const hydrated = await publicItems(
    entryRows.map((entry) => entry.item),
    viewer.id,
  )

  let totalDurationSeconds = 0
  const previewArt: Artwork[] = []
  const seenPreview = new Set<string>()
  for (const item of hydrated) {
    const duration = item.durationSeconds ?? item.probe?.format.durationSeconds
    if (duration && duration > 0) totalDurationSeconds += duration
    const candidate = item.title?.images.poster ?? item.episode?.still ?? null
    if (candidate && !seenPreview.has(candidate.id) && previewArt.length < 4) {
      seenPreview.add(candidate.id)
      previewArt.push(candidate)
    }
  }

  return {
    id: row.playlist.id,
    name: row.playlist.name,
    description: row.playlist.description,
    isPublic: row.playlist.isPublic,
    isOwner: row.playlist.ownerId === viewer.id,
    owner: row.owner,
    itemCount: hydrated.length,
    totalDurationSeconds: Math.round(totalDurationSeconds),
    previewArt,
    createdAt: row.playlist.createdAt,
    updatedAt: row.playlist.updatedAt,
    items: entryRows.map((entry, index) => ({
      id: entry.entry.id,
      position: entry.entry.position,
      addedAt: entry.entry.addedAt,
      item: hydrated[index]!,
    })),
  }
}

export const playlists = {
  list: authed.playlists.list.handler(
    async ({ context }): Promise<PlaylistSummary[]> => {
      const viewer = context.user
      const rows = await db
        .select({
          playlist,
          owner: {
            id: user.id,
            username: user.username,
            displayName: user.displayName,
          },
        })
        .from(playlist)
        .innerJoin(user, eq(user.id, playlist.ownerId))
        .where(or(eq(playlist.ownerId, viewer.id), eq(playlist.isPublic, true)))
        .orderBy(
          desc(sql`${playlist.ownerId} = ${viewer.id}`),
          desc(playlist.updatedAt),
          asc(playlist.name),
        )
      if (rows.length === 0) return []

      const playlistIds = rows.map((row) => row.playlist.id)
      // ACCESS: Items are filtered through visibleItems(viewer); title join only supplies artwork ids for visible items.
      const visibleEntries = await db
        .select({
          playlistId: playlistItem.playlistId,
          durationSeconds: mediaItem.durationSeconds,
          posterId: title.posterId,
          backdropId: title.backdropId,
        })
        .from(playlistItem)
        .innerJoin(mediaItem, eq(mediaItem.id, playlistItem.mediaItemId))
        .leftJoin(title, eq(title.id, mediaItem.titleId))
        .where(
          and(
            inArray(playlistItem.playlistId, playlistIds),
            visibleItems(viewer),
          ),
        )
        .orderBy(
          asc(playlistItem.playlistId),
          asc(playlistItem.position),
          asc(playlistItem.addedAt),
        )

      const stats = new Map<
        string,
        { count: number; duration: number; artIds: string[] }
      >()
      for (const entry of visibleEntries) {
        const bucket = stats.get(entry.playlistId) ?? {
          count: 0,
          duration: 0,
          artIds: [],
        }
        bucket.count++
        if (entry.durationSeconds && entry.durationSeconds > 0) {
          bucket.duration += entry.durationSeconds
        }
        const artId = entry.posterId ?? entry.backdropId
        if (
          artId &&
          !bucket.artIds.includes(artId) &&
          bucket.artIds.length < 4
        ) {
          bucket.artIds.push(artId)
        }
        stats.set(entry.playlistId, bucket)
      }

      const art = await placeholders(
        [...stats.values()].flatMap((bucket) => bucket.artIds),
      )

      return rows.map((row) => {
        const bucket = stats.get(row.playlist.id)
        const previewArt = (bucket?.artIds ?? []).flatMap((artId) => {
          const resolved = toArtwork(artId, art)
          return resolved ? [resolved] : []
        })
        return {
          id: row.playlist.id,
          name: row.playlist.name,
          description: row.playlist.description,
          isPublic: row.playlist.isPublic,
          isOwner: row.playlist.ownerId === viewer.id,
          owner: row.owner,
          itemCount: bucket?.count ?? 0,
          totalDurationSeconds: Math.round(bucket?.duration ?? 0),
          previewArt,
          createdAt: row.playlist.createdAt,
          updatedAt: row.playlist.updatedAt,
        }
      })
    },
  ),

  get: authed.playlists.get.handler(({ context, input }) =>
    loadPlaylist(context.user, input.id),
  ),

  create: authed.playlists.create.handler(async ({ context, input }) => {
    const requested = input.mediaItemIds ?? []
    const unique = [...new Set(requested)]
    const visibleSet =
      unique.length > 0
        ? new Set(
            (
              await db
                .select({ id: mediaItem.id })
                .from(mediaItem)
                .where(
                  and(
                    visibleItems(context.user),
                    inArray(mediaItem.id, unique),
                  ),
                )
            ).map((row) => row.id),
          )
        : new Set<string>()
    const toInsert = requested.filter((id) => visibleSet.has(id))

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(playlist)
        .values({
          name: input.name,
          description: cleanNullableText(input.description) ?? null,
          ownerId: context.user.id,
          isPublic: input.isPublic,
        })
        .returning({ id: playlist.id })
      if (!created) throw new Error("Could not create playlist.")
      if (toInsert.length > 0) {
        await tx.insert(playlistItem).values(
          toInsert.map((mediaItemId, position) => ({
            playlistId: created.id,
            mediaItemId,
            position,
            addedBy: context.user.id,
          })),
        )
      }
      return created.id
    })

    return loadPlaylist(context.user, createdId)
  }),

  update: authed.playlists.update.handler(async ({ context, input }) => {
    const existing = await requireOwnedPlaylist(context.user, input.id)
    await db
      .update(playlist)
      .set({
        name: input.name ?? existing.name,
        description:
          input.description === undefined
            ? existing.description
            : (cleanNullableText(input.description) ?? null),
        isPublic: input.isPublic ?? existing.isPublic,
        updatedAt: new Date(),
      })
      .where(eq(playlist.id, existing.id))
    return loadPlaylist(context.user, existing.id)
  }),

  remove: authed.playlists.remove.handler(async ({ context, input }) => {
    const existing = await requireOwnedPlaylist(context.user, input.id)
    await db.delete(playlist).where(eq(playlist.id, existing.id))
  }),

  addItems: authed.playlists.addItems.handler(async ({ context, input }) => {
    const existing = await requireOwnedPlaylist(context.user, input.id)
    const unique = [...new Set(input.mediaItemIds)]
    const visible = await db
      .select({ id: mediaItem.id })
      .from(mediaItem)
      .where(and(visibleItems(context.user), inArray(mediaItem.id, unique)))
    const visibleSet = new Set(visible.map((row) => row.id))
    const toAdd = input.mediaItemIds.filter((id) => visibleSet.has(id))
    if (toAdd.length === 0) {
      throw notFound("This title isn't in any library.")
    }

    await db.transaction(async (tx) => {
      const [posRow] = await tx
        .select({
          maxPos: sql<number>`coalesce(max(${playlistItem.position}), -1)`,
        })
        .from(playlistItem)
        .where(eq(playlistItem.playlistId, existing.id))
      let nextPos = (posRow?.maxPos ?? -1) + 1
      await tx.insert(playlistItem).values(
        toAdd.map((mediaItemId) => ({
          playlistId: existing.id,
          mediaItemId,
          position: nextPos++,
          addedBy: context.user.id,
        })),
      )
      await tx
        .update(playlist)
        .set({ updatedAt: new Date() })
        .where(eq(playlist.id, existing.id))
    })

    return loadPlaylist(context.user, existing.id)
  }),

  removeItem: authed.playlists.removeItem.handler(
    async ({ context, input }) => {
      const existing = await requireOwnedPlaylist(context.user, input.id)
      await db.transaction(async (tx) => {
        await tx
          .delete(playlistItem)
          .where(
            and(
              eq(playlistItem.playlistId, existing.id),
              eq(playlistItem.id, input.entryId),
            ),
          )
        const remaining = await tx
          .select({ id: playlistItem.id })
          .from(playlistItem)
          .where(eq(playlistItem.playlistId, existing.id))
          .orderBy(asc(playlistItem.position), asc(playlistItem.addedAt))
        for (const [position, row] of remaining.entries()) {
          await tx
            .update(playlistItem)
            .set({ position })
            .where(eq(playlistItem.id, row.id))
        }
        await tx
          .update(playlist)
          .set({ updatedAt: new Date() })
          .where(eq(playlist.id, existing.id))
      })
      return loadPlaylist(context.user, existing.id)
    },
  ),

  reorder: authed.playlists.reorder.handler(async ({ context, input }) => {
    const existing = await requireOwnedPlaylist(context.user, input.id)
    await db.transaction(async (tx) => {
      const current = await tx
        .select({ id: playlistItem.id })
        .from(playlistItem)
        .where(eq(playlistItem.playlistId, existing.id))
        .orderBy(asc(playlistItem.position), asc(playlistItem.addedAt))
      const currentSet = new Set(current.map((row) => row.id))
      const seen = new Set<string>()
      const finalOrder: string[] = []
      for (const entryId of input.entryIds) {
        if (currentSet.has(entryId) && !seen.has(entryId)) {
          seen.add(entryId)
          finalOrder.push(entryId)
        }
      }
      for (const row of current) {
        if (!seen.has(row.id)) {
          seen.add(row.id)
          finalOrder.push(row.id)
        }
      }
      for (const [position, entryId] of finalOrder.entries()) {
        await tx
          .update(playlistItem)
          .set({ position })
          .where(eq(playlistItem.id, entryId))
      }
      await tx
        .update(playlist)
        .set({ updatedAt: new Date() })
        .where(eq(playlist.id, existing.id))
    })
    return loadPlaylist(context.user, existing.id)
  }),
}
