import {
  audioFormatName,
  type LiveAudioStream,
  type LiveVideoStream,
  type MediaItem,
  type SessionStream,
  type StreamHandling,
  videoCodecName,
} from "@matinee/contracts"
import type { playbackSession } from "@matinee/db"

import { audioEncoderName, toneMapperName, videoEncoderName } from "./names"

/*
 * What "Watching now" and the player's stats say about a session's
 * streams, worked out once here so every client draws the same lines.
 */

type SessionRow = typeof playbackSession.$inferSelect

/** How a stream the server doesn't encode plays. */
function untouched(session: SessionRow): StreamHandling {
  return session.method === "direct" ? "direct" : "copy"
}

/** The video's line: `HEVC 4K HDR10`, and its encoder for a transcode. */
export function liveVideo(
  session: SessionRow,
  item: MediaItem | null,
): LiveVideoStream | null {
  const video = item?.probe?.video ?? null
  const codec = video?.codec ?? session.videoCodec
  if (!codec) return null
  const source = [
    video?.format ?? videoCodecName(codec),
    video?.resolution,
    video?.dynamicRange,
  ]
    .filter(Boolean)
    .join(" ")
  if (session.method !== "transcode") {
    return {
      handling: untouched(session),
      source,
      encoder: null,
      toneMapper: null,
    }
  }
  return {
    handling: "transcode",
    source,
    encoder: session.videoEncoder
      ? videoEncoderName(session.videoEncoder)
      : null,
    toneMapper: session.toneMapper ? toneMapperName(session.toneMapper) : null,
  }
}

/** The audio's line: `TrueHD 7.1`, and what it becomes when converted. */
export function liveAudio(
  session: SessionRow,
  item: MediaItem | null,
): LiveAudioStream | null {
  const codec = session.audioCodec
  if (!codec) return null
  // The session keeps the codec, not the track; the file's default track
  // in that codec, else its first, is the one nearly always.
  const tracks = item?.probe?.audio ?? []
  const track =
    tracks.find((entry) => entry.codec === codec && entry.default) ??
    tracks.find((entry) => entry.codec === codec)
  const line = {
    source: track?.format ?? audioFormatName(codec),
    layout: track?.layout ?? null,
    channels: track?.channels ?? null,
  }
  if (!session.audioConverted) {
    return {
      ...line,
      handling: untouched(session),
      encoder: null,
      output: null,
    }
  }
  return {
    ...line,
    handling: "transcode",
    encoder: session.audioEncoder
      ? audioEncoderName(session.audioEncoder)
      : null,
    // Converted audio is stereo, or mono from mono.
    output: track?.channels === 1 ? "mono" : "stereo",
  }
}

/** The file's length, as the item or its probe measured it. */
export function liveDuration(item: MediaItem | null): number | null {
  return item?.durationSeconds ?? item?.probe?.format.durationSeconds ?? null
}

/** The encoder, tone mapper, and audio encoder of a session, named. */
export function streamNames(
  session: SessionRow,
): Pick<SessionStream, "encoderName" | "toneMapperName" | "audioEncoderName"> {
  return {
    encoderName: session.videoEncoder
      ? videoEncoderName(session.videoEncoder)
      : null,
    toneMapperName: session.toneMapper
      ? toneMapperName(session.toneMapper)
      : null,
    audioEncoderName:
      session.audioConverted && session.audioEncoder
        ? audioEncoderName(session.audioEncoder)
        : null,
  }
}
