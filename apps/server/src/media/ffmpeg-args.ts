import { join } from "node:path"

import type { TranscodingCapabilities } from "@matinee/contracts"

/*
 * Shared FFmpeg argument builders used across HLS streaming (`hls-encode.ts`)
 * and resumable/matroska downloads (`download-encode.ts`).
 */

// FFmpeg 5 renamed `-hls_ts_options` to `-hls_segment_options`.
const SEGMENT_OPTIONS_MAJOR = 5

/** Common prefix that keeps ffmpeg quiet except on real errors. */
export const FFMPEG_BASE_ARGS = ["-hide_banner", "-loglevel", "error"] as const

/** Safari requires HEVC in MP4/fMP4 containers to carry the `hvc1` tag. */
export function hevcTagArgs(codec: string): string[] {
  return codec === "hevc" ? ["-tag:v", "hvc1"] : []
}

export function segmentOptionsFlag(
  capabilities: TranscodingCapabilities,
): string {
  const major = capabilities.versionNumbers?.[0]
  return major !== undefined && major < SEGMENT_OPTIONS_MAJOR
    ? "-hls_ts_options"
    : "-hls_segment_options"
}

export type HlsFmp4OutputOptions = {
  dir: string
  /** `-hls_time` value (nominal segment length, or `"0.001"` for remux every-GOP cuts). */
  hlsTime: string
  initFilename: string
  startNumber: number
  playlistFilename: string
  capabilities: TranscodingCapabilities
}

/**
 * Shared HLS fMP4 muxer output arguments so streaming runs and resumable
 * download runs preserve absolute timestamps, write atomic `.m4s` segments via
 * `temp_file`, and emit `event` playlists with `frag_discont+skip_sidx`.
 */
export function hlsFmp4OutputArgs(options: HlsFmp4OutputOptions): string[] {
  return [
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
    "-hls_time",
    options.hlsTime,
    "-hls_segment_type",
    "fmp4",
    "-hls_fmp4_init_filename",
    options.initFilename,
    "-start_number",
    String(options.startNumber),
    "-hls_segment_filename",
    join(options.dir, "%d.m4s"),
    "-hls_flags",
    "temp_file",
    "-hls_playlist_type",
    "event",
    "-hls_list_size",
    "0",
    segmentOptionsFlag(options.capabilities),
    "movflags=+frag_discont+skip_sidx",
    "-y",
    join(options.dir, options.playlistFilename),
  ]
}
