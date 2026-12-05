import { stat } from "node:fs/promises"

import {
  mediaPlaybackPath,
  PLAYBACK_UNPLAYABLE,
  PLAYBACK_RESTRICTED,
  type PlaybackRestrictedData,
  type PlaybackRestriction,
} from "@matinee/contracts"
import { title, watchProgress } from "@matinee/db"
import { ORPCError } from "@orpc/server"
import { and, eq } from "drizzle-orm"

import { itemFor } from "../access/visible"
import { db } from "../db"
import { env } from "../env"
import { episodeNeighbours, publicItems, showFiles } from "../media/items"
import { keyframeIndex } from "../media/keyframe-index"
import {
  audioTracksOf,
  keyframesNear,
  mayStreamOriginal,
} from "../media/playback"
import { isResumableProgress, playbackRules } from "../media/playback-rules"
import { decidePlayback, snapPlayback } from "../media/playback-start"
import { currentProbe } from "../media/probe"
import { playerSegments } from "../media/segments"
import { claimSessionProfile } from "../media/session-profiles"
import { listSubtitles } from "../media/subtitles"
import { preferencesOf, rememberedTracks } from "../media/track-picks"
import { connectionOf } from "../network/connection"
import { networkRules } from "../network/settings"
import {
  isSessionTerminated,
  recordSessionTelemetry,
  streamLimitsOf,
  streamsBusy,
  streamsFull,
  terminatedReason,
} from "../stats/live"
import { encodableStreamAudioCodecs } from "../transcode/audio"
import { currentTranscoding } from "../transcode/capabilities"
import { encodableVideoCodecs } from "../transcode/pipeline"
import { authed, badRequest, notFound } from "./base"

/** Nothing the device plays is left to try. */
function unplayable(): ORPCError<typeof PLAYBACK_UNPLAYABLE, unknown> {
  return new ORPCError(PLAYBACK_UNPLAYABLE, {
    status: 422,
    message: "This device can't play this file.",
  })
}

/** Each restriction in English, the message a player without words of its own shows. */
const RESTRICTED_MESSAGES = {
  "bitrate-original":
    "This file is over the bit rate your account may stream. Pick a lower quality to watch it.",
  "bitrate-transcode":
    "This file is over the bit rate your account may stream, and the server may not convert video for your account. Ask whoever runs the server.",
  "bitrate-failed":
    "This file is over the bit rate your account may stream, and converting its video failed. Try again or ask whoever runs the server.",
  bitrate:
    "This file is over the bit rate your account may stream, and the server can't make a version this device plays under that limit. Try another device or ask whoever runs the server.",
  transcode:
    "This device needs the video converted, but the server may not convert video for your account. Try another device or ask whoever runs the server.",
} satisfies Record<PlaybackRestriction, string>

/** The account's access rules out playing the file, for `reason`. */
function restricted(
  reason: PlaybackRestriction,
): ORPCError<typeof PLAYBACK_RESTRICTED, PlaybackRestrictedData> {
  return new ORPCError(PLAYBACK_RESTRICTED, {
    status: 403,
    message: RESTRICTED_MESSAGES[reason],
    data: { reason },
  })
}

export const seekPlayback = authed.playback.seek.handler(
  async ({ context, input, signal }) => {
    const item = await itemFor(context.user, input.itemId)
    if (!item) throw notFound("This title isn't in any library.")
    if (!(await mayStreamOriginal(context.user.access, item)))
      throw restricted("bitrate-original")
    // Only video starts on a keyframe. A file without any starts anywhere,
    // as `start` has it.
    const keyframes =
      item.probe && !item.probe.video
        ? { before: input.position, after: null }
        : await keyframesNear(item, input.position, signal)
    if (!keyframes)
      throw badRequest("Can't find a point to start this file from.")
    const offset =
      input.snap === "nearest" &&
      keyframes.after !== null &&
      keyframes.after - input.position < input.position - keyframes.before
        ? keyframes.after
        : keyframes.before
    return {
      offset,
      url: mediaPlaybackPath(item.id, {
        audio: input.audio,
        start: offset,
        quality: "original",
        audioCodecs: input.audioCodecs,
        audioChannels: input.maxAudioChannels,
        session: input.sessionId,
      }),
    }
  },
)

export const startPlayback = authed.playback.start.handler(
  async ({ context, input, signal }) => {
    const item = await itemFor(context.user, input.itemId)
    if (!item) throw notFound("This title isn't in any library.")
    if (isSessionTerminated(input.sessionId)) {
      throw new ORPCError("FORBIDDEN", {
        message:
          terminatedReason(input.sessionId) ??
          "Playback was stopped by an administrator.",
      })
    }
    recordSessionTelemetry(
      input.sessionId,
      connectionOf(context.hono, await networkRules()),
    )
    const busy = await streamsFull(
      { userId: context.user.id, profileId: context.user.profile.id },
      input.sessionId,
      streamLimitsOf(context.user),
    )
    if (busy) throw streamsBusy(busy)
    // The streams this answer points at act as this profile.
    claimSessionProfile(
      input.sessionId,
      context.user.id,
      context.user.profile.id,
    )
    const info = await stat(item.path).catch(() => null)
    const probe = info?.isFile() ? await currentProbe(item, info) : null
    if (!probe)
      throw badRequest(
        "This file can't be read. Try again once the server has scanned it.",
      )
    const audio = audioTracksOf(probe)
    // ACCESS: The parent title is keyed by the visible item above.
    const [subtitles, picks, [row], [progress], transcoding, rules] =
      await Promise.all([
        listSubtitles(item, probe),
        rememberedTracks(context.user, item),
        item.titleId
          ? db.select().from(title).where(eq(title.id, item.titleId))
          : [],
        db
          .select()
          .from(watchProgress)
          .where(
            and(
              eq(watchProgress.profileId, context.user.profile.id),
              eq(watchProgress.mediaItemId, item.id),
            ),
          ),
        currentTranscoding(),
        playbackRules(),
      ])
    const durationSeconds =
      item.durationSeconds ?? probe.format.durationSeconds ?? null
    const resume =
      progress && isResumableProgress(progress, durationSeconds, rules)
        ? progress.positionSeconds
        : 0
    const facts = {
      probe,
      sizeBytes: info?.size ?? item.sizeBytes,
      durationSeconds: item.durationSeconds,
      access: context.user.access,
      container: item.container,
      audio,
      subtitles: subtitles.tracks,
      picks,
      preferences: preferencesOf(context.user),
      originalLanguage: row?.originalLanguage ?? null,
      resume,
      audioCodecs: encodableStreamAudioCodecs(transcoding.capabilities),
      videoCodecs: encodableVideoCodecs(
        transcoding.settings,
        transcoding.capabilities,
      ),
    }
    let plan = decidePlayback(input, facts)
    if (!plan) throw unplayable()
    if ("restricted" in plan) throw restricted(plan.restricted)
    if (
      plan.method === "remux" &&
      !plan.hls &&
      input.device.hls &&
      info &&
      probe.video &&
      (probe.format.durationSeconds ?? 0) > 0
    ) {
      const keyframes = await keyframeIndex(
        item,
        info,
        probe,
        env.MATINEE_FFPROBE_PATH,
      )
      if (keyframes) {
        const upgraded = decidePlayback(input, { ...facts, hlsRemux: true })
        if (upgraded && !("restricted" in upgraded)) plan = upgraded
      }
    }
    if (
      plan.method === "remux" &&
      !plan.hls &&
      probe.video &&
      plan.position > 0
    ) {
      const keyframes = await keyframesNear(item, plan.position, signal)
      if (!keyframes)
        throw badRequest("Can't find a point to start this file from.")
      plan = snapPlayback(plan, input, keyframes)
    }
    if (row?.kind === "show") {
      const { previous, next } = episodeNeighbours(
        await showFiles(row.id),
        item,
        context.user,
      )
      const neighbours = await publicItems(
        [previous, next].filter((file) => file !== undefined),
        context.user,
      )
      plan.previous =
        neighbours.find((file) => file.id === previous?.id) ?? null
      plan.next = neighbours.find((file) => file.id === next?.id) ?? null
    }
    // ACCESS: The segments are keyed by the visible item above.
    const offered = await playerSegments(
      { ...item, probe },
      row ?? null,
      plan.next !== null,
    )
    plan.segments = offered.segments
    plan.upNextAt = offered.upNextAt
    const [publicItem] = await publicItems([{ ...item, probe }], context.user)
    if (!publicItem) throw notFound("This title isn't in any library.")
    return { ...plan, item: publicItem }
  },
)
