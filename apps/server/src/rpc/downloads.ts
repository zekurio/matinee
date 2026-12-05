import { stat } from "node:fs/promises"

import { type DownloadResolution, type DownloadSpec } from "@matinee/contracts"
import { title, type MediaItemRow } from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { eq } from "drizzle-orm"

import { DOWNLOAD_VIDEO_OFF, downloadVideoAllowed } from "../access/media"
import type { Access } from "../access/policy"
import { itemFor, type Seer, titleFor } from "../access/visible"
import { db } from "../db"
import { buildDownload, DownloadSpecError } from "../media/download-encode"
import { resolveDownload } from "../media/download-resolve"
import { scopeCells, scopeSeasons } from "../media/download-scope"
import { removeDownload, startDownload } from "../media/downloads"
import {
  completedFiles,
  downloadEpisodes,
  episodeOf,
  playedFiles,
  publicItems,
  showFiles,
  watchedEpisodes,
} from "../media/items"
import { listAudio } from "../media/playback"
import { currentProbe } from "../media/probe"
import { playerSegments } from "../media/segments"
import { listSubtitles } from "../media/subtitles"
import { preferencesOf, rememberedTracks } from "../media/track-picks"
import { encodableAudioCodecs } from "../transcode/audio"
import { currentTranscoding } from "../transcode/capabilities"
import { encodableVideoCodecs } from "../transcode/pipeline"
import { authed, badRequest, notFound } from "./base"

async function itemRow(viewer: Seer, id: string): Promise<MediaItemRow> {
  const row = await itemFor(viewer, id)
  if (!row) throw notFound("This title isn't in any library.")
  return row
}

/** A spec the file can't take becomes a message the user can act on. */
async function asBadRequest<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (cause) {
    if (cause instanceof DownloadSpecError) throw badRequest(cause.message)
    throw cause
  }
}

function requireDownloadVideo(access: Access, spec: DownloadSpec): void {
  if (!downloadVideoAllowed(access, spec))
    throw new ORPCError("FORBIDDEN", { message: DOWNLOAD_VIDEO_OFF })
}

export const downloads = {
  resolve: authed.downloads.resolve.handler(async ({ context, input }) => {
    const transcoding = await currentTranscoding()
    const results: DownloadResolution[] = []
    // A season's files share their show, which is read once.
    const shows = new Map<string, Promise<MediaItemRow[]>>()
    const filesOf = (showId: string) => {
      let files = shows.get(showId)
      if (!files) {
        files = showFiles(showId)
        shows.set(showId, files)
      }
      return files
    }
    // Bound memory and filesystem pressure, even for a whole season.
    for (const id of input.ids) {
      try {
        const row = await itemFor(context.user, id)
        if (!row)
          throw new DownloadSpecError("This title isn't in any library.")
        const info = await stat(row.path).catch(() => null)
        const probe = info?.isFile() ? await currentProbe(row, info) : null
        if (!info || !probe)
          throw new DownloadSpecError(
            "This file can't be read. Try again once the server has scanned it.",
          )
        const audio = await listAudio(row)
        const subtitles = await listSubtitles(row)
        const picks = await rememberedTracks(context.user, row)
        // ACCESS: The parent title is keyed by the visible file above.
        const [parent] = row.titleId
          ? await db.select().from(title).where(eq(title.id, row.titleId))
          : []
        const resolved = resolveDownload(input.device, input.wishes, {
          probe,
          audio,
          subtitles: subtitles.tracks,
          picks,
          container: row.container,
          // The size `buildDownload` reckons the source's rate from.
          sizeBytes: info.size,
          preferences: preferencesOf(context.user),
          originalLanguage: parent?.originalLanguage ?? null,
          resume: 0,
          access: context.user.access,
          audioCodecs: encodableAudioCodecs(transcoding.capabilities),
          videoCodecs: context.user.access.transcode
            ? encodableVideoCodecs(
                transcoding.settings,
                transcoding.capabilities,
              )
            : [],
        })
        const { plan } = await buildDownload(row, resolved.spec)
        const show = parent?.kind === "show" ? parent : null
        // ACCESS: The show's files share the visible file's title.
        const order = show
          ? playedFiles(await filesOf(show.id), row, context.user)
          : []
        const at = order.findIndex((file) => file.id === row.id)
        // ACCESS: The segments are keyed by the visible file above.
        const offered = await playerSegments(
          { ...row, probe },
          parent ?? null,
          at >= 0 && at + 1 < order.length,
        )
        results.push({
          status: "ready",
          id,
          ...resolved,
          plan,
          offline: {
            ...offered,
            episodes: order.map((file) => file.id),
          },
        })
      } catch (cause) {
        if (!(cause instanceof DownloadSpecError)) throw cause
        results.push({ status: "unavailable", id, message: cause.message })
      }
    }
    return results
  }),

  scope: authed.downloads.scope.handler(async ({ context, input }) => {
    const show = await titleFor(context.user, input.id)
    if (!show) throw notFound("This title isn't in any library.")
    if (show.kind !== "show")
      throw badRequest("Only shows have seasons and episodes.")
    const [files, transcoding, completed] = await Promise.all([
      // ACCESS: The show's files share the title titleFor found visible.
      showFiles(show.id),
      currentTranscoding(),
      completedFiles(show.id, context.user),
    ])
    const picked = downloadEpisodes(files)
    const watched = watchedEpisodes(files, completed)
    const { options, cells } = scopeCells(input.device, input.wishes, picked, {
      access: context.user.access,
      preferences: preferencesOf(context.user),
      originalLanguage: show.originalLanguage,
      audioCodecs: encodableAudioCodecs(transcoding.capabilities),
      videoCodecs: context.user.access.transcode
        ? encodableVideoCodecs(transcoding.settings, transcoding.capabilities)
        : [],
    })
    const items = await publicItems(picked, context.user)
    const itemOf = new Map(items.map((item) => [item.id, item]))
    return {
      options,
      seasons: scopeSeasons(picked, context.user).map((season) => ({
        number: season.number,
        hidden: season.hidden,
        files: season.rows.flatMap((row) => {
          const item = itemOf.get(row.id)
          const cell = cells.get(row.id)
          return item && cell
            ? [{ item, watched: watched.has(episodeOf(row)), ...cell }]
            : []
        }),
      })),
    }
  }),

  plan: authed.downloads.plan.handler(async ({ context, input }) => {
    requireDownloadVideo(context.user.access, input.spec)
    const row = await itemRow(context.user, input.id)
    return asBadRequest(async () => (await buildDownload(row, input.spec)).plan)
  }),

  start: authed.downloads.start.handler(async ({ context, input }) => {
    requireDownloadVideo(context.user.access, input.spec)
    const row = await itemRow(context.user, input.id)
    return asBadRequest(() => startDownload(row, input.spec, context.user.id))
  }),

  remove: authed.downloads.remove.handler(async ({ context, input }) => {
    // Gone already is as good as removed.
    await removeDownload(input.downloadId, context.user.id)
  }),
}
