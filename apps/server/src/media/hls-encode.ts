import { createHash } from "node:crypto"
import { stat } from "node:fs/promises"
import { join } from "node:path"

import {
  PLAYBACK_QUALITIES,
  type PlaybackAudioCodec,
  type PlaybackQuality,
  type PlaybackQualityPreset,
  type TranscodeVideoCodec,
  type TranscodingCapabilities,
  type VideoStream,
} from "@matinee/contracts"
import type { MediaItemRow } from "@matinee/db"

import { env } from "../env"
import { log } from "../log"
import type { StreamPlan } from "../stats/sessions"
import { buildAudioPipeline } from "../transcode/audio"
import { currentTranscoding } from "../transcode/capabilities"
import {
  buildVideoPipeline,
  encodeCodecFor,
  videoMapArgs,
} from "../transcode/pipeline"
import type {
  TextBurnIn,
  VideoPipeline,
  VideoTarget,
} from "../transcode/video/types"
import {
  keyframeIndex,
  segmentTimings,
  type SegmentTiming,
} from "./keyframe-index"
import { streamPlan } from "./playback"
import { currentProbe } from "./probe"
import type { BurnInSource } from "./subtitles"

/*
 * What an HLS encode of a file is: the ffmpeg command for a run that
 * starts at any segment, and a key for its output. Everything that changes
 * the output goes into the key, so two players that would get the same
 * bytes share one encode, and a change to the file or the settings starts
 * a new one.
 */

/**
 * The HLS segment length, as Jellyfin uses now. A player waits for a whole
 * segment before the first frame, and after a seek decodes from the
 * segment's start up to the point, so shorter segments start sooner.
 */
const HLS_SEGMENT_S = 3
// A last segment shorter than this share of one is left out, since ffmpeg
// may not write it.
const SHORT_TAIL = 0.05
// Bump when the command changes in a way the arguments don't show.
const FORMAT_VERSION = 3
// FFmpeg 5 renamed -hls_ts_options.
const SEGMENT_OPTIONS_MAJOR = 5

export type HlsMode = "remux" | "transcode"

export type HlsRequest = {
  /** Stream index of the audio track. */
  audio: number
  quality: PlaybackQuality
  /** Audio codecs the player decodes in MP4. A track in one is copied. */
  audioCodecs: readonly PlaybackAudioCodec[]
  /** Maximum audio channels when converting unsupported audio (default 2). */
  audioChannels?: number
  /** The codecs the player takes the video in, the one it wants first. */
  videoCodecs: readonly TranscodeVideoCodec[]
  /** A picture subtitle to burn into the video. */
  subtitle: BurnInSource | null
  /** Preserve HDR10/HLG on 10-bit encodes instead of tone mapping to SDR. */
  keepHdr?: boolean
}

export type HlsEncodeKeyInput = {
  mode: HlsMode
  ffmpeg: string
  path: string
  size: number
  modified: number
  segmentSeconds: number
  keepHdr: boolean
  input: readonly string[]
  video: readonly string[]
  audio: readonly (string | number)[]
  subtitle: BurnInSource | null
}

/**
 * Cache key for an HLS encode's output directory. Everything that changes
 * the output, including whether HDR is preserved or tone mapped, goes in.
 */
export function hlsEncodeKey(spec: HlsEncodeKeyInput): string {
  return createHash("sha256")
    .update(JSON.stringify({ version: FORMAT_VERSION, ...spec }))
    .digest("hex")
    .slice(0, 32)
}

export type EncodeSpec = {
  /** Names the encode's directory and appears in its URLs. */
  key: string
  mode: HlsMode
  itemId: string
  relativePath: string
  /** Nominal segment length in seconds, used for prefetch and throttle math. */
  segmentSeconds: number
  /** `#EXT-X-TARGETDURATION` ceiling in whole seconds. */
  targetDuration: number
  /** Exact keyframe-aligned segment timings for remuxes; null for fixed-grid transcodes. */
  segments: readonly SegmentTiming[] | null
  segmentCount: number
  durationSeconds: number
  plan: StreamPlan
  /** ffmpeg can pause on `p` and resume on `u`, read from stdin. */
  pauseKeys: boolean
  /**
   * The ffmpeg arguments for a run with unique `runId` starting from segment
   * `start`, writing to `dir`.
   */
  args: (start: number, dir: string, runId: number) => string[]
}

function videoTarget(
  codec: TranscodeVideoCodec,
  quality: PlaybackQualityPreset,
  segmentSeconds: number,
  startSeconds: number,
  burnIn: string | undefined,
  textBurnIn: TextBurnIn | undefined,
  keepHdr: boolean,
): VideoTarget {
  return {
    codec,
    maxWidth: quality.width,
    maxHeight: quality.height,
    bitrate: quality.bitrate,
    segmentSeconds,
    startSeconds,
    keepHdr,
    burnIn,
    textBurnIn,
  }
}

function pipelineArgs(video: VideoStream, pipeline: VideoPipeline): string[] {
  return [...videoMapArgs(video.index, pipeline), ...pipeline.outputArgs]
}

/**
 * A subtitle file to burn in, as the second input. `-copyts -start_at_zero`
 * moves every input back by its own start time, which for a subtitle file
 * is its first picture; moving it forward again keeps the pictures on the
 * video's timeline.
 */
export function subtitleInputArgs(source: BurnInSource | null): string[] {
  if (source?.kind !== "file") return []
  const offset =
    source.startSeconds > 0
      ? ["-itsoffset", source.startSeconds.toFixed(6)]
      : []
  return [...offset, "-i", source.path]
}

/**
 * The picture subtitle stream for the filter graph: a stream of the file, or
 * the first subtitle stream of the second input. Text/ASS burn-in uses
 * `textBurnInOf` instead.
 */
export function subtitleStream(
  source: BurnInSource | null,
): string | undefined {
  if (!source || source.kind === "text") return undefined
  return source.kind === "stream" ? `0:${source.index}` : "1:s:0"
}

/** The text/ASS subtitle filter config when burning in text/ASS subtitles. */
export function textBurnInOf(
  source: BurnInSource | null,
): TextBurnIn | undefined {
  if (source?.kind !== "text") return undefined
  return { path: source.path, ass: source.ass, fontsDir: source.fontsDir }
}

export function segmentOptionsFlag(
  capabilities: TranscodingCapabilities,
): string {
  const major = capabilities.versionNumbers?.[0]
  return major !== undefined && major < SEGMENT_OPTIONS_MAJOR
    ? "-hls_ts_options"
    : "-hls_segment_options"
}

/**
 * The remux or encode for `request`, or null when the file can't be served
 * that way: unknown quality, burn-in with `original`, missing keyframe index
 * for a remux, no such audio track, no video, no known duration, or nothing
 * to encode with.
 */
export async function encodeSpec(
  item: MediaItemRow,
  request: HlsRequest,
): Promise<EncodeSpec | null> {
  const isRemux = request.quality === "original"
  const quality = isRemux
    ? null
    : PLAYBACK_QUALITIES.find((entry) => entry.id === request.quality)
  if (!isRemux && !quality) return null
  if (isRemux && request.subtitle) return null
  const info = await stat(item.path).catch(() => null)
  if (!info?.isFile()) return null
  const probe = await currentProbe(item, info)
  const video = probe?.video
  const audio = probe?.audio.find((stream) => stream.index === request.audio)
  const duration = probe?.format.durationSeconds ?? null
  if (!probe || !video || !audio || !duration || duration <= 0) return null

  const { settings, capabilities } = await currentTranscoding()
  const sound = buildAudioPipeline(
    audio,
    request.audioCodecs,
    settings,
    capabilities,
    // tfdt is unsigned. Clip audio priming before zero, without shifting
    // either track's later timestamps or rebasing runs after a seek.
    ["setts=ts=max(TS\\,0)"],
    request.audioChannels,
  )
  const pauseKeys = capabilities.features.pauseKeys

  if (isRemux) {
    const keyframes = await keyframeIndex(
      item,
      info,
      probe,
      env.MATINEE_FFPROBE_PATH,
    )
    if (!keyframes) return null
    const segments = segmentTimings(keyframes, duration)
    if (segments.length === 0) return null
    const maxDuration = Math.max(...segments.map((seg) => seg.duration))
    const targetDuration = Math.max(1, Math.ceil(maxDuration))
    const avgSeconds = Math.max(1, duration / segments.length)
    // Safari wants HEVC in MP4 tagged hvc1.
    const tag = video.codec === "hevc" ? ["-tag:v", "hvc1"] : []
    const videoArgs = ["-map", `0:${video.index}`, "-c:v", "copy", ...tag]
    const key = hlsEncodeKey({
      mode: "remux",
      ffmpeg: env.MATINEE_FFMPEG_PATH,
      path: item.path,
      size: info.size,
      modified: info.mtimeMs,
      segmentSeconds: 0,
      keepHdr: false,
      input: [],
      video: videoArgs,
      audio: [audio.index, ...sound.args],
      subtitle: null,
    })
    const args = (start: number, dir: string, runId: number) => {
      const startSeconds = segments[start]?.start ?? 0
      // ffmpeg seeks ~3/23 s early on B-frame video; `seekStartIndex` in the
      // pool guarantees `segments[start].duration >= 0.25s`, so +0.2s always
      // lands on `start` without overshooting into `start + 1`.
      const seek = start > 0 ? startSeconds + 0.2 : 0
      return [
        "-hide_banner",
        "-loglevel",
        "error",
        ...(pauseKeys ? [] : ["-nostdin"]),
        ...(seek > 0 ? ["-noaccurate_seek", "-ss", seek.toFixed(6)] : []),
        "-i",
        item.path,
        ...videoArgs,
        "-map",
        `0:${audio.index}`,
        ...sound.args,
        "-map_metadata",
        "-1",
        "-copyts",
        "-start_at_zero",
        "-avoid_negative_ts",
        "disabled",
        "-max_muxing_queue_size",
        "2048",
        "-f",
        "hls",
        "-max_delay",
        "5000000",
        // Cut at every source keyframe so any run starting on a keyframe
        // produces the exact same segment boundaries as a run from 0.
        "-hls_time",
        "0.001",
        "-hls_segment_type",
        "fmp4",
        "-hls_fmp4_init_filename",
        `init-${runId}.mp4`,
        "-start_number",
        String(start),
        "-hls_segment_filename",
        join(dir, "%d.m4s"),
        "-hls_flags",
        "temp_file",
        "-hls_playlist_type",
        "event",
        "-hls_list_size",
        "0",
        segmentOptionsFlag(capabilities),
        "movflags=+frag_discont+skip_sidx",
        "-y",
        join(dir, `run-${runId}.m3u8`),
      ]
    }
    return {
      key,
      mode: "remux",
      itemId: item.id,
      relativePath: item.relativePath,
      segmentSeconds: avgSeconds,
      targetDuration,
      segments,
      segmentCount: segments.length,
      durationSeconds: duration,
      plan: streamPlan(probe, audio, "original", null, sound),
      pauseKeys,
      args,
    }
  }

  if (!quality) return null
  const burnIn = subtitleStream(request.subtitle)
  const textBurnIn = textBurnInOf(request.subtitle)
  const codec = encodeCodecFor(request.videoCodecs, settings, capabilities)
  const keepHdr = request.keepHdr ?? false
  const build = (segmentSeconds: number, startSeconds: number) =>
    buildVideoPipeline(
      video,
      videoTarget(
        codec,
        quality,
        segmentSeconds,
        startSeconds,
        burnIn,
        textBurnIn,
        keepHdr,
      ),
      settings,
      capabilities,
    )
  let template: VideoPipeline
  try {
    // The encoder decides how far apart its keyframes can be; build again
    // with that, so every run starts on a segment boundary.
    const segmentSeconds = build(HLS_SEGMENT_S, 0).keyframeSeconds
    template = build(segmentSeconds, 0)
  } catch (cause) {
    log.warn("Couldn't build a video encode", cause)
    return null
  }
  const segmentSeconds = template.keyframeSeconds
  const key = hlsEncodeKey({
    mode: "transcode",
    ffmpeg: env.MATINEE_FFMPEG_PATH,
    path: item.path,
    size: info.size,
    modified: info.mtimeMs,
    segmentSeconds,
    keepHdr: template.hdr,
    input: template.inputArgs,
    video: pipelineArgs(video, template),
    audio: [audio.index, ...sound.args],
    subtitle: request.subtitle,
  })

  // A quarter frame early, so rounding never drops the boundary's frame.
  const slack = 0.25 / (video.frameRate || 25)
  const args = (start: number, dir: string, runId: number) => {
    const startSeconds = start * segmentSeconds
    const pipeline =
      start === 0 ? template : build(segmentSeconds, startSeconds)
    const seek = Math.max(0, startSeconds - slack)
    return [
      "-hide_banner",
      "-loglevel",
      "error",
      // Throttling pauses and resumes ffmpeg through stdin.
      ...(pauseKeys ? [] : ["-nostdin"]),
      ...pipeline.inputArgs,
      ...(seek > 0 ? ["-ss", seek.toFixed(6)] : []),
      "-i",
      item.path,
      ...subtitleInputArgs(request.subtitle),
      ...pipelineArgs(video, pipeline),
      "-map",
      `0:${audio.index}`,
      ...sound.args,
      "-map_metadata",
      "-1",
      // Segments keep the file's times, so runs that start in different
      // places fit together.
      "-copyts",
      "-start_at_zero",
      "-avoid_negative_ts",
      "disabled",
      "-max_muxing_queue_size",
      "2048",
      "-f",
      "hls",
      "-max_delay",
      "5000000",
      // The nominal length: the muxer cuts at the first keyframe past each
      // multiple of it, which is the boundary.
      "-hls_time",
      String(HLS_SEGMENT_S),
      "-hls_segment_type",
      "fmp4",
      "-hls_fmp4_init_filename",
      `init-${runId}.mp4`,
      "-start_number",
      String(start),
      "-hls_segment_filename",
      join(dir, "%d.m4s"),
      // A segment appears under its name only once it is complete.
      "-hls_flags",
      "temp_file",
      // Rewritten after every segment, so the server sees what's done.
      "-hls_playlist_type",
      "event",
      "-hls_list_size",
      "0",
      // Keep absolute track times across runs. Audio priming is clipped
      // above so frag_discont cannot write a negative tfdt. HLS needs no sidx.
      segmentOptionsFlag(capabilities),
      "movflags=+frag_discont+skip_sidx",
      "-y",
      join(dir, `run-${runId}.m3u8`),
    ]
  }

  return {
    key,
    mode: "transcode",
    itemId: item.id,
    relativePath: item.relativePath,
    segmentSeconds,
    targetDuration: Math.ceil(segmentSeconds),
    segments: null,
    segmentCount: Math.max(
      1,
      Math.ceil(duration / segmentSeconds - SHORT_TAIL),
    ),
    durationSeconds: duration,
    plan: streamPlan(probe, audio, request.quality, template, sound),
    pauseKeys,
    args,
  }
}
