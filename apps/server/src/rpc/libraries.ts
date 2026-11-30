import { readdir, stat } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"

import type { Library, LibraryInput, TrickplayStatus } from "@matinee/contracts"
import {
  library,
  libraryFolder,
  type LibraryRow,
  mediaItem,
  title,
} from "@matinee/db"
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  or,
  sql,
} from "drizzle-orm"

import { forgetGroups } from "../access/groups"
import { can, type Viewer } from "../access/viewer"
import {
  itemFor,
  libraryFor,
  visibleItems,
  visibleLibraries,
  visibleTitles,
} from "../access/visible"
import { db } from "../db"
import { detachWatchState } from "../library/detached"
import { isScanning, scanLibrary } from "../library/scanner"
import { assignTitles, topLevelKey } from "../library/titles"
import { watchLibraries } from "../library/watcher"
import { placeholders, toArtwork } from "../media/artwork"
import { publicItems } from "../media/items"
import { keyframesNear, listAudio } from "../media/playback"
import { shelf } from "../media/shelf"
import { listSubtitles } from "../media/subtitles"
import { trickplayStatus } from "../media/trickplay"
import { ratingCountryOf } from "../metadata/ratings"
import { isRefreshing, queueRefresh } from "../metadata/refresh"
import { loadMetadataSettings } from "../metadata/settings"
import { sources } from "../metadata/sources"
import { follow } from "../realtime/follow"
import { libraryChanged } from "../requests/arrival"
import { authed, badRequest, notFound } from "./base"
import { withEpisodeLocks } from "./titles"

/**
 * A backdrop for each of the libraries, from one of their titles. Ordering
 * by a hash of the title and the UTC date picks the same title all day,
 * for everyone, and a different one the next, without storing anything.
 */
async function libraryBackdrops(
  viewer: Viewer,
  ids: string[],
): Promise<Map<string, string>> {
  const day = new Date().toISOString().slice(0, 10)
  const rows = await db
    .selectDistinctOn([title.libraryId], {
      libraryId: title.libraryId,
      backdropId: title.backdropId,
    })
    .from(title)
    .where(
      and(
        visibleTitles(viewer),
        inArray(title.libraryId, ids),
        isNotNull(title.backdropId),
      ),
    )
    .orderBy(title.libraryId, sql`md5(${title.id}::text || ${day})`)
  const found = new Map<string, string>()
  for (const row of rows) {
    if (row.backdropId) found.set(row.libraryId, row.backdropId)
  }
  return found
}

async function toLibraries(
  viewer: Viewer,
  rows: LibraryRow[],
  // Where its folders are is for whoever may change them.
  withPaths: boolean,
): Promise<Library[]> {
  if (rows.length === 0) return []
  const ids = rows.map((row) => row.id)
  const [folders, items, titles, backdrops] = await Promise.all([
    db
      .select()
      .from(libraryFolder)
      .where(inArray(libraryFolder.libraryId, ids))
      .orderBy(asc(libraryFolder.position)),
    db
      .select({ libraryId: mediaItem.libraryId, n: count() })
      .from(mediaItem)
      .where(and(visibleItems(viewer), inArray(mediaItem.libraryId, ids)))
      .groupBy(mediaItem.libraryId),
    db
      .select({
        libraryId: title.libraryId,
        n: count(),
        unmatched:
          sql<number>`count(*) filter (where ${isNull(title.providerId)})`.mapWith(
            Number,
          ),
      })
      .from(title)
      .where(and(visibleTitles(viewer), inArray(title.libraryId, ids)))
      .groupBy(title.libraryId),
    libraryBackdrops(viewer, ids),
  ])
  const art = await placeholders(backdrops.values())
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    paths: withPaths
      ? folders.filter((f) => f.libraryId === row.id).map((f) => f.path)
      : [],
    itemCount: items.find((c) => c.libraryId === row.id)?.n ?? 0,
    titleCount: titles.find((c) => c.libraryId === row.id)?.n ?? 0,
    unmatchedCount: titles.find((c) => c.libraryId === row.id)?.unmatched ?? 0,
    metadataProvider: row.metadataProvider,
    metadataLanguage: row.metadataLanguage,
    ratingCountry: row.ratingCountry,
    lastScannedAt: row.lastScannedAt,
    scanning: isScanning(row.id),
    refreshing: isRefreshing(row.id),
    backdrop: toArtwork(backdrops.get(row.id) ?? null, art),
  }))
}

async function loadLibrary(viewer: Viewer, id: string): Promise<Library> {
  const row = await libraryFor(viewer, id)
  const [result] = await toLibraries(
    viewer,
    row ? [row] : [],
    can(viewer, "library.update"),
  )
  if (!result) throw notFound("Library not found.")
  return result
}

async function checkFolders(paths: string[]): Promise<string[]> {
  const resolved = paths.map((path) => resolve(path))
  for (const path of resolved) {
    const info = await stat(path).catch(() => null)
    if (!info?.isDirectory()) {
      throw badRequest(`${path} isn't a folder the server can read.`)
    }
  }
  return resolved
}

/** The provider to store, if set up. */
function checkProvider(input: LibraryInput) {
  if (!input.metadataProvider) return null
  const source = sources[input.metadataProvider]
  if (!source.configured()) {
    throw badRequest(`${source.name} isn't set up. ${source.setup ?? ""}`)
  }
  return source.id
}

async function writeFolders(libraryId: string, input: LibraryInput) {
  const paths = await checkFolders(input.paths)
  await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(libraryFolder)
      .where(eq(libraryFolder.libraryId, libraryId))
    const removed = existing.filter((f) => !paths.includes(f.path))
    if (removed.length > 0) {
      // ACCESS: the files of folders an admin is removing from a library
      // they edit; what users had on them waits for the files to return.
      await detachWatchState(
        tx,
        inArray(
          mediaItem.folderId,
          removed.map((f) => f.id),
        ),
      )
      await tx.delete(libraryFolder).where(
        inArray(
          libraryFolder.id,
          removed.map((f) => f.id),
        ),
      )
    }
    for (const [position, path] of paths.entries()) {
      await tx
        .insert(libraryFolder)
        .values({ libraryId, path, position })
        .onConflictDoUpdate({
          target: [libraryFolder.libraryId, libraryFolder.path],
          set: { position },
        })
    }
  })
}

export const libraries = {
  list: authed.libraries.list.handler(async ({ context }) =>
    toLibraries(
      context.user,
      await db
        .select()
        .from(library)
        .where(visibleLibraries(context.user))
        .orderBy(asc(library.name)),
      can(context.user, "library.update"),
    ),
  ),

  get: authed.libraries.get.handler(({ context, input }) =>
    loadLibrary(context.user, input.id),
  ),

  create: authed.libraries.create.handler(async ({ context, input }) => {
    await loadMetadataSettings()
    await checkFolders(input.paths)
    const [row] = await db
      .insert(library)
      .values({
        name: input.name,
        kind: input.kind,
        metadataProvider: checkProvider(input),
        metadataLanguage: input.metadataLanguage,
        ratingCountry: input.ratingCountry ?? null,
      })
      .returning()
    if (!row) throw new Error("Could not create the library.")
    await writeFolders(row.id, input)
    scanLibrary(row.id, { regroup: true })
    void watchLibraries()
    // Its maker gets it back, whether or not a group of theirs opens it.
    const [created] = await toLibraries(context.user, [row], true)
    if (!created) throw new Error("Could not load the library.")
    return created
  }),

  update: authed.libraries.update.handler(async ({ context, input }) => {
    await loadMetadataSettings()
    const metadataProvider = checkProvider(input)
    const before = await libraryFor(context.user, input.id)
    if (!before) throw notFound("Library not found.")
    const ratingCountry =
      input.ratingCountry === undefined
        ? before.ratingCountry
        : input.ratingCountry
    await db
      .update(library)
      .set({
        name: input.name,
        kind: input.kind,
        metadataProvider,
        metadataLanguage: input.metadataLanguage,
        ratingCountry,
        updatedAt: new Date(),
      })
      .where(eq(library.id, input.id))
    // A new language or provider needs everything fetched again. A new kind
    // regroups files, so old matches (a show's, for what is now a movie)
    // don't carry over.
    const nextCountry = ratingCountryOf({
      ratingCountry,
      metadataLanguage: input.metadataLanguage,
    })
    if (before.kind !== input.kind) {
      await db
        .update(title)
        .set({ providerId: null, refreshedAt: null })
        .where(eq(title.libraryId, input.id))
    } else if (
      before.metadataLanguage !== input.metadataLanguage ||
      before.metadataProvider !== metadataProvider
    ) {
      await db
        .update(title)
        .set({ refreshedAt: null })
        .where(eq(title.libraryId, input.id))
    } else if (ratingCountryOf(before) !== nextCountry) {
      // Recompute displayed ratings immediately from stored per-country maps;
      // queue a refresh only for titles that haven't cached them yet.
      await db
        .update(title)
        .set({
          contentRating: sql`coalesce(nullif(trim(${title.contentRatings} ->> ${nextCountry}), ''), nullif(trim(${title.contentRatings} ->> 'US'), ''))`,
        })
        .where(
          and(
            eq(title.libraryId, input.id),
            sql`not ('contentRating' = any(${title.lockedFields}))`,
            sql`${title.contentRatings} <> '{}'::jsonb`,
          ),
        )
      await db
        .update(title)
        .set({ refreshedAt: null })
        .where(
          and(
            eq(title.libraryId, input.id),
            sql`not ('contentRating' = any(${title.lockedFields}))`,
            sql`${title.contentRatings} = '{}'::jsonb`,
          ),
        )
    }
    await writeFolders(input.id, input)
    // The kind or the folders may have changed, so regroup every title.
    scanLibrary(input.id, { regroup: true })
    void watchLibraries()
    return loadLibrary(context.user, input.id)
  }),

  remove: authed.libraries.remove.handler(async ({ context, input }) => {
    // Only a library its account sees is one's to delete.
    if (!(await libraryFor(context.user, input.id))) {
      throw notFound("Library not found.")
    }
    const deleted = await db.transaction(async (tx) => {
      // ACCESS: the files of the library checked above. What users had
      // on them waits for the files to come back in another library.
      await detachWatchState(tx, eq(mediaItem.libraryId, input.id))
      return tx
        .delete(library)
        .where(eq(library.id, input.id))
        .returning({ id: library.id })
    })
    if (deleted.length === 0) throw notFound("Library not found.")
    // Groups that listed it don't anymore.
    forgetGroups()
    void watchLibraries()
  }),

  scan: authed.libraries.scan.handler(async ({ context, input }) => {
    await loadLibrary(context.user, input.id)
    scanLibrary(input.id)
  }),

  refreshMetadata: authed.libraries.refreshMetadata.handler(
    async ({ context, input }) => {
      const lib = await loadLibrary(context.user, input.id)
      if (!lib.metadataProvider) {
        throw badRequest("Pick a metadata provider for this library first.")
      }
      queueRefresh(input.id, true)
    },
  ),
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

// A file's folder.
const folderOf = sql<string>`regexp_replace(${mediaItem.relativePath}, '/[^/]*$', '')`

/**
 * The file's trickplay status, again whenever a set of images is done,
 * until it's no longer pending.
 */
async function* trickplayUpdates(
  viewer: Viewer,
  id: string,
  signal: AbortSignal | undefined,
): AsyncGenerator<TrickplayStatus, void, void> {
  const load = async (): Promise<TrickplayStatus> => {
    const row = await itemFor(viewer, id)
    return row ? trickplayStatus(row) : { status: "unavailable" }
  }
  for await (const status of follow({ topics: ["trickplay"], load, signal })) {
    yield status
    if (status.status !== "pending") return
  }
}

export const media = {
  list: authed.media.list.handler(async ({ context, input }) => {
    const where = and(
      visibleItems(context.user),
      eq(mediaItem.libraryId, input.libraryId),
      input.folder
        ? like(mediaItem.relativePath, `${escapeLike(input.folder)}/%`)
        : undefined,
      // Episode names live in the file name, so search the path too.
      input.query
        ? or(
            ilike(mediaItem.title, `%${escapeLike(input.query)}%`),
            ilike(mediaItem.relativePath, `%${escapeLike(input.query)}%`),
          )
        : undefined,
    )
    // ACCESS: Both queries use where, which includes visibleItems for the viewer.
    const [items, [total]] = await Promise.all([
      db
        .select()
        .from(mediaItem)
        .where(where)
        .orderBy(
          ...(input.sort === "recent"
            ? [
                // Folders with the newest files first, episodes in order.
                desc(
                  sql`max(${mediaItem.createdAt}) over (partition by ${folderOf})`,
                ),
                asc(folderOf),
                asc(mediaItem.relativePath),
              ]
            : [asc(mediaItem.title), asc(mediaItem.relativePath)]),
        )
        .limit(input.limit)
        .offset(input.offset),
      db.select({ n: count() }).from(mediaItem).where(where),
    ])
    return {
      items: await publicItems(items, context.user.id),
      total: total?.n ?? 0,
    }
  }),

  shelf: authed.media.shelf.handler(({ context, input }) =>
    shelf(input.libraryId, input.limit, context.user),
  ),

  get: authed.media.get.handler(async ({ context, input }) => {
    const row = await itemFor(context.user, input.id)
    if (!row) throw notFound("This title isn't in any library.")
    const [item] = await withEpisodeLocks(
      await publicItems([row], context.user.id),
    )
    return item!
  }),

  updateLink: authed.media.updateLink.handler(async ({ context, input }) => {
    const [row] = await db
      .select()
      .from(mediaItem)
      .where(and(visibleItems(context.user), eq(mediaItem.id, input.id)))
      .limit(1)
    if (!row) throw notFound("This file isn't in any library.")

    // ACCESS: The library belongs to the visible file checked above.
    const [lib] = await db
      .select()
      .from(library)
      .where(eq(library.id, row.libraryId))
      .limit(1)
    if (!lib) throw notFound("Library not found.")

    if (input.linkLocked === false) {
      await db
        .update(mediaItem)
        .set({ linkLocked: false })
        .where(eq(mediaItem.id, row.id))
      await assignTitles(
        row.libraryId,
        lib.kind,
        new Set([topLevelKey(row.relativePath)]),
      )
      const [reassigned] = await db
        .select()
        .from(mediaItem)
        .where(and(visibleItems(context.user), eq(mediaItem.id, row.id)))
        .limit(1)
      if (!reassigned) throw notFound("This file isn't in any library.")
      if (row.titleId && row.titleId !== reassigned.titleId) {
        await db
          .delete(title)
          .where(
            and(
              eq(title.id, row.titleId),
              sql`not exists (select 1 from ${mediaItem} where ${mediaItem.titleId} = ${title.id})`,
            ),
          )
      }
      libraryChanged(row.libraryId)
      const [item] = await withEpisodeLocks(
        await publicItems([reassigned], context.user.id),
      )
      return item!
    }

    const targetId = input.titleId ?? row.titleId
    const target = targetId
      ? (
          await db
            .select()
            .from(title)
            .where(and(visibleTitles(context.user), eq(title.id, targetId)))
            .limit(1)
        )[0]
      : undefined
    if (input.titleId !== undefined) {
      if (!target) throw notFound("This title isn't in any library.")
      if (target.libraryId !== row.libraryId) {
        throw badRequest("Pick a title in the same library.")
      }
    }

    const nextRole = input.role ?? row.role
    const nextEdition =
      input.edition === undefined ? row.edition : input.edition?.trim() || null
    const nextPartNumber =
      input.partNumber === undefined ? row.partNumber : input.partNumber
    const isShowMain =
      (target?.kind ?? (lib.kind === "shows" ? "show" : "movie")) === "show" &&
      nextRole === "main"

    let nextSeasonNumber = isShowMain
      ? input.seasonNumber === undefined
        ? row.seasonNumber
        : input.seasonNumber
      : null
    let nextEpisodeNumber = isShowMain
      ? input.episodeNumber === undefined
        ? row.episodeNumber
        : input.episodeNumber
      : null
    let nextEpisodeEndNumber = isShowMain
      ? input.episodeEndNumber === undefined
        ? row.episodeEndNumber
        : input.episodeEndNumber
      : null

    if (nextEpisodeNumber === null) {
      nextEpisodeEndNumber = null
    }
    if (
      nextEpisodeEndNumber !== null &&
      (nextEpisodeNumber === null || nextEpisodeEndNumber <= nextEpisodeNumber)
    ) {
      throw badRequest("The ending episode must be after the starting episode.")
    }
    if (!isShowMain) {
      nextSeasonNumber = null
      nextEpisodeNumber = null
      nextEpisodeEndNumber = null
    }

    const nextLinkLocked = input.linkLocked ?? true
    const updated = await db.transaction(async (tx) => {
      const [saved] = await tx
        .update(mediaItem)
        .set({
          titleId: target?.id ?? row.titleId,
          seasonNumber: nextSeasonNumber,
          episodeNumber: nextEpisodeNumber,
          episodeEndNumber: nextEpisodeEndNumber,
          partNumber: nextPartNumber,
          role: nextRole,
          edition: nextEdition,
          linkLocked: nextLinkLocked,
        })
        .where(eq(mediaItem.id, row.id))
        .returning()
      if (!saved) throw notFound("This file isn't in any library.")

      if (target && row.titleId !== target.id) {
        if (row.createdAt > target.addedAt) {
          await tx
            .update(title)
            .set({ addedAt: row.createdAt })
            .where(eq(title.id, target.id))
        }
        if (row.titleId) {
          await tx
            .delete(title)
            .where(
              and(
                eq(title.id, row.titleId),
                sql`not exists (select 1 from ${mediaItem} where ${mediaItem.titleId} = ${title.id})`,
              ),
            )
        }
      }
      return saved
    })

    libraryChanged(row.libraryId)
    const [item] = await withEpisodeLocks(
      await publicItems([updated], context.user.id),
    )
    return item!
  }),

  subtitles: authed.media.subtitles.handler(async ({ context, input }) => {
    const row = await itemFor(context.user, input.id)
    if (!row) throw notFound("This title isn't in any library.")
    return listSubtitles(row)
  }),

  audio: authed.media.audio.handler(async ({ context, input }) => {
    const row = await itemFor(context.user, input.id)
    if (!row) throw notFound("This title isn't in any library.")
    return listAudio(row)
  }),

  keyframes: authed.media.keyframes.handler(async ({ context, input }) => {
    const row = await itemFor(context.user, input.id)
    if (!row) throw notFound("This title isn't in any library.")
    const keyframes = await keyframesNear(row, input.seconds)
    if (!keyframes) {
      throw badRequest("Can't find a point to start this file from.")
    }
    return keyframes
  }),

  trickplay: authed.media.trickplay.handler(
    async ({ context, input, signal }) => {
      const row = await itemFor(context.user, input.id)
      if (!row) throw notFound("This title isn't in any library.")
      return trickplayUpdates(context.user, row.id, signal)
    },
  ),
}

export const adminRoutes = {
  browse: authed.admin.browse.handler(async ({ input }) => {
    const path = resolve(input.path || "/")
    const entries = await readdir(path, { withFileTypes: true }).catch(() => {
      throw badRequest(`Can't read ${path}.`)
    })
    const directories = entries
      .filter(
        (e) =>
          !e.name.startsWith(".") && (e.isDirectory() || e.isSymbolicLink()),
      )
      .map((e) => ({ name: e.name, path: join(path, e.name) }))
    const checked = await Promise.all(
      directories.map(async (dir) =>
        (await stat(dir.path).catch(() => null))?.isDirectory() ? dir : null,
      ),
    )
    return {
      path,
      parent: path === "/" ? null : dirname(path),
      directories: checked
        .filter((dir) => dir !== null)
        .sort((a, b) => a.name.localeCompare(b.name)),
    }
  }),
}
