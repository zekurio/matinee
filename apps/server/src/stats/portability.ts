import { randomUUID } from "node:crypto"

import type {
  HistoryExportFormat,
  HistoryExportResponse,
  HistoryImportFormat,
  HistoryImportResult,
  PlayPrecision,
} from "@matinee/contracts"
import {
  episode,
  mediaItem,
  playbackSession,
  title,
  watchProgress,
} from "@matinee/db"
import { and, desc, eq, inArray, sql } from "drizzle-orm"

import type { Viewer } from "../access/viewer"
import { visibleItems, visibleTitles } from "../access/visible"
import { db } from "../db"
import { episodeOrder, isMainFile } from "../media/items"
import { playbackRules } from "../media/playback-rules"
import { events } from "../realtime/events"
import { queueRecommendations } from "../recommendations/enqueue"
import {
  dedupeImportEntries,
  type ExistingSessionKey,
  matchedTitleIds,
  matchImportEntries,
  normalizeTitleName,
} from "./portability-match"
import {
  cleanId,
  cleanImdb,
  ExportedHistoryRow,
  parseHistoryImport,
  serializeHistoryCsv,
  serializeHistoryJson,
  utcDay,
} from "./portability-parsers"
import { fileDuration, isPlayFor } from "./sql"

export {
  dedupeImportEntries,
  ExportedHistoryRow,
  matchImportEntries,
  normalizeTitleName,
  parseHistoryImport,
  serializeHistoryCsv,
  serializeHistoryJson,
}
export type {
  DedupeImportResult,
  ExistingSessionKey,
  LibraryMatchItem,
  LibraryMatchTitle,
  MatchedImportEntry,
  MatchImportResult,
} from "./portability-match"
export type { NormalizedImportEntry } from "./portability-parsers"

const INSERT_BATCH = 500

/** Export the signed-in user's watch history as JSON or CSV. */
export async function exportWatchHistory(
  viewer: Viewer,
  format: HistoryExportFormat,
): Promise<HistoryExportResponse> {
  const { playMinSeconds } = await playbackRules()
  const rows = await db
    .select({
      session: playbackSession,
      item: {
        id: mediaItem.id,
        seasonNumber: mediaItem.seasonNumber,
        episodeNumber: mediaItem.episodeNumber,
      },
      title: {
        id: title.id,
        name: title.name,
        year: title.year,
        kind: title.kind,
        provider: title.provider,
        providerId: title.providerId,
        externalIds: title.externalIds,
      },
      episodeName: episode.name,
    })
    .from(playbackSession)
    .innerJoin(mediaItem, eq(mediaItem.id, playbackSession.mediaItemId))
    .innerJoin(title, eq(title.id, mediaItem.titleId))
    .leftJoin(
      episode,
      and(
        eq(episode.titleId, mediaItem.titleId),
        eq(episode.seasonNumber, mediaItem.seasonNumber),
        eq(episode.episodeNumber, mediaItem.episodeNumber),
      ),
    )
    .where(
      and(
        visibleItems(viewer),
        visibleTitles(viewer),
        eq(playbackSession.profileId, viewer.profile.id),
        isPlayFor(playMinSeconds),
      ),
    )
    .orderBy(desc(playbackSession.startedAt), desc(playbackSession.id))

  const playCounts = new Map<string, number>()
  for (const row of rows) {
    playCounts.set(row.item.id, (playCounts.get(row.item.id) ?? 0) + 1)
  }

  const exported: ExportedHistoryRow[] = rows.map((row) => {
    const ext = row.title.externalIds
    const tmdb =
      cleanId(ext.tmdb) ??
      (row.title.provider === "tmdb" ? cleanId(row.title.providerId) : null)
    const tvdb =
      cleanId(ext.tvdb) ??
      (row.title.provider === "tvdb" ? cleanId(row.title.providerId) : null)
    const imdb = cleanImdb(ext.imdb)
    const at = row.session.endedAt ?? row.session.startedAt
    const watchedAt =
      row.session.precision === "none"
        ? null
        : row.session.precision === "day"
          ? utcDay(at)
          : at.toISOString()
    return {
      title: row.title.name,
      year: row.title.year,
      kind: row.title.kind,
      season: row.item.seasonNumber,
      episode: row.item.episodeNumber,
      episodeTitle: row.episodeName,
      tmdb,
      tvdb,
      imdb,
      watchedAt,
      precision: row.session.precision,
      watchedSeconds: row.session.watchedSeconds,
      completed: row.session.completed,
      marked: row.session.marked,
      playCount: playCounts.get(row.item.id) ?? 1,
    }
  })

  const stamp = utcDay(new Date())
  const content =
    format === "csv"
      ? serializeHistoryCsv(exported)
      : serializeHistoryJson(exported)
  return {
    format,
    filename: `matinee-watch-history-${stamp}.${format}`,
    mimeType:
      format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/json; charset=utf-8",
    content,
    count: exported.length,
  }
}

/** Import watch history from Matinee JSON/CSV, Jellyfin JSON, or Trakt JSON. */
export async function importWatchHistory(
  viewer: Viewer,
  data: string,
  format: HistoryImportFormat,
): Promise<HistoryImportResult> {
  const parsed = parseHistoryImport(data, format)
  if (parsed.length === 0) {
    return { matched: 0, imported: 0, skipped: 0, unmatched: [] }
  }

  const visibleTitleRows = await db
    .select({
      id: title.id,
      kind: title.kind,
      name: title.name,
      originalName: title.originalName,
      year: title.year,
      provider: title.provider,
      providerId: title.providerId,
      externalIds: title.externalIds,
    })
    .from(title)
    .where(visibleTitles(viewer))

  const candidateTitleIds = matchedTitleIds(parsed, visibleTitleRows)
  const runtime =
    sql<number>`coalesce(${fileDuration}, ${episode.runtimeMinutes} * 60, ${title.runtimeMinutes} * 60, 0)`.mapWith(
      Number,
    )

  const visibleItemRows =
    candidateTitleIds.length > 0
      ? await db
          .select({
            id: mediaItem.id,
            titleId: mediaItem.titleId,
            seasonNumber: mediaItem.seasonNumber,
            episodeNumber: mediaItem.episodeNumber,
            runtimeSeconds: runtime,
          })
          .from(mediaItem)
          .leftJoin(title, eq(title.id, mediaItem.titleId))
          .leftJoin(
            episode,
            and(
              eq(episode.titleId, mediaItem.titleId),
              eq(episode.seasonNumber, mediaItem.seasonNumber),
              eq(episode.episodeNumber, mediaItem.episodeNumber),
            ),
          )
          .where(
            and(
              visibleItems(viewer),
              isMainFile,
              inArray(mediaItem.titleId, candidateTitleIds),
            ),
          )
          .orderBy(...episodeOrder)
      : []

  const { matched, unmatched } = matchImportEntries(
    parsed,
    visibleTitleRows,
    visibleItemRows,
  )
  if (matched.length === 0) {
    return { matched: 0, imported: 0, skipped: 0, unmatched }
  }

  const matchedItemIds = [...new Set(matched.map((entry) => entry.item.id))]
  const existingRows = await db
    .select({
      mediaItemId: playbackSession.mediaItemId,
      startedAt: playbackSession.startedAt,
      endedAt: playbackSession.endedAt,
      precision: playbackSession.precision,
      completed: playbackSession.completed,
    })
    .from(playbackSession)
    .where(
      and(
        eq(playbackSession.profileId, viewer.profile.id),
        inArray(playbackSession.mediaItemId, matchedItemIds),
      ),
    )

  const existing: ExistingSessionKey[] = existingRows.flatMap((row) =>
    row.mediaItemId
      ? [
          {
            mediaItemId: row.mediaItemId,
            at: row.endedAt ?? row.startedAt,
            precision: row.precision,
            completed: row.completed,
          },
        ]
      : [],
  )

  const now = new Date()
  const { toImport, skipped } = dedupeImportEntries(matched, existing, now)
  if (toImport.length === 0) {
    return { matched: matched.length, imported: 0, skipped, unmatched }
  }

  const sessions = toImport.map(({ entry, title: targetTitle, item }) => {
    const at = entry.watchedAt && entry.watchedAt <= now ? entry.watchedAt : now
    const precision: PlayPrecision =
      entry.watchedAt && entry.watchedAt <= now
        ? entry.precision
        : entry.watchedAt
          ? "time"
          : "none"
    const seconds = Math.max(0, entry.watchedSeconds ?? item.runtimeSeconds)
    return {
      id: randomUUID(),
      userId: viewer.id,
      profileId: viewer.profile.id,
      mediaItemId: item.id,
      titleId: targetTitle.id,
      titleKind: targetTitle.kind,
      positionSeconds: item.runtimeSeconds,
      watchedSeconds: seconds,
      completed: entry.completed,
      marked: true,
      precision,
      startedAt: new Date(at.getTime() - seconds * 1000),
      updatedAt: at,
      endedAt: at,
    }
  })

  // Track newest completed timestamp per item to update watch_progress once per item.
  const latestProgress = new Map<string, Date>()
  for (const session of sessions) {
    if (!session.completed) continue
    const prev = latestProgress.get(session.mediaItemId)
    if (!prev || session.endedAt.getTime() > prev.getTime()) {
      latestProgress.set(session.mediaItemId, session.endedAt)
    }
  }

  await db.transaction(async (tx) => {
    for (let start = 0; start < sessions.length; start += INSERT_BATCH) {
      await tx
        .insert(playbackSession)
        .values(sessions.slice(start, start + INSERT_BATCH))
    }

    const progressRows = [...latestProgress].map(
      ([mediaItemId, updatedAt]) => ({
        profileId: viewer.profile.id,
        mediaItemId,
        positionSeconds: 0,
        completed: true,
        updatedAt,
      }),
    )
    for (let start = 0; start < progressRows.length; start += INSERT_BATCH) {
      await tx
        .insert(watchProgress)
        .values(progressRows.slice(start, start + INSERT_BATCH))
        .onConflictDoUpdate({
          target: [watchProgress.profileId, watchProgress.mediaItemId],
          set: {
            completed: true,
            positionSeconds: sql`case when excluded.updated_at >= ${watchProgress.updatedAt} then 0 else ${watchProgress.positionSeconds} end`,
            updatedAt: sql`greatest(${watchProgress.updatedAt}, excluded.updated_at)`,
          },
        })
    }
  })

  queueRecommendations(viewer.profile.id)
  events.publish("playback", undefined)

  return {
    matched: matched.length,
    imported: sessions.length,
    skipped,
    unmatched,
  }
}
