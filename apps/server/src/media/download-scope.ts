import {
  DOWNLOAD_VIDEO_PRESETS,
  type DownloadScopeOption,
  type DownloadVideoPreset,
  type DownloadWishes,
  type MediaProbe,
  type PlaybackDevice,
  type PlaybackPreferences,
} from "@matinee/contracts"
import type { MediaItemRow } from "@matinee/db"

import type { Access } from "../access/policy"
import { DownloadSpecError } from "./download-encode"
import { estimateDownloadBytes } from "./download-estimate"
import {
  downloadChoices,
  type DownloadFacts,
  originalPlays,
  resolveDownload,
} from "./download-resolve"
import { audioTracksOf } from "./playback"

/*
 * A show's files for downloading a season or the whole show at once,
 * with about how big each way of making them comes to. It reads only what
 * the scanner stored, so a show of hundreds of files answers without
 * touching them; `downloads.resolve` checks each file as it downloads.
 */

/** What every file of the show shares: the viewer and the server. */
export type ScopeContext = {
  access: Pick<Access, "transcode">
  preferences: PlaybackPreferences
  originalLanguage: string | null
  /** The video codecs the server encodes, or none when the viewer may not encode. */
  videoCodecs: readonly string[]
  audioCodecs: readonly string[]
}

/** A file's part of the scope, `bytes` in the order of the options. */
export type ScopeCell = {
  probed: boolean
  originalPlays: boolean
  bytes: (number | null)[]
}

/** The ways to download a show's files, and each file's cell by its id. */
export type ScopeCells = {
  options: DownloadScopeOption[]
  cells: Map<string, ScopeCell>
}

export type ScopeSeason = {
  number: number | null
  hidden: boolean
  rows: MediaItemRow[]
}

/**
 * `rows` by season, in the order they come. Season 0 is hidden from a
 * viewer who hides specials, unless the show has nothing else.
 */
export function scopeSeasons(
  rows: readonly MediaItemRow[],
  viewer: { showSpecials: boolean },
): ScopeSeason[] {
  const seasons = new Map<number | null, MediaItemRow[]>()
  for (const row of rows) {
    const list = seasons.get(row.seasonNumber)
    if (list) list.push(row)
    else seasons.set(row.seasonNumber, [row])
  }
  const others = [...seasons.keys()].some((number) => number !== 0)
  return [...seasons].map(([number, list]) => ({
    number,
    hidden: number === 0 && !viewer.showSpecials && others,
    rows: list,
  }))
}

/** The probe the scanner stored, or null before it read the file. */
function storedProbe(row: MediaItemRow): MediaProbe | null {
  return row.probedAt !== null ? row.probe : null
}

function factsOf(
  row: MediaItemRow,
  probe: MediaProbe,
  context: ScopeContext,
): DownloadFacts {
  return {
    probe,
    audio: audioTracksOf(probe),
    subtitles: [],
    // Remembered picks would cost a read per file; `downloads.resolve`
    // applies them to what actually downloads.
    picks: { audio: null, subtitle: null },
    container: row.container,
    sizeBytes: row.sizeBytes,
    preferences: context.preferences,
    originalLanguage: context.originalLanguage,
    resume: 0,
    access: context.access,
    audioCodecs: context.audioCodecs,
    videoCodecs: context.videoCodecs,
  }
}

function samePreset(a: DownloadVideoPreset, b: DownloadVideoPreset): boolean {
  return a.height === b.height && a.bitrate === b.bitrate
}

/**
 * The ways to download `rows`, the device's own first, then every size any
 * of them can be encoded to, largest first, then the files as they are;
 * and each file's size for each of them.
 */
export function scopeCells(
  device: PlaybackDevice,
  wishes: DownloadWishes,
  rows: readonly MediaItemRow[],
  context: ScopeContext,
): ScopeCells {
  const probed = rows.flatMap((row) => {
    const probe = storedProbe(row)
    return probe ? [{ row, probe, facts: factsOf(row, probe, context) }] : []
  })
  const offered = probed.flatMap(
    ({ facts }) => downloadChoices(device, wishes, facts).presets,
  )
  const options: DownloadScopeOption[] = [
    { kind: "device", preset: null },
    ...DOWNLOAD_VIDEO_PRESETS.filter((preset) =>
      offered.some((entry) => samePreset(entry, preset)),
    ).map((preset): DownloadScopeOption => ({ kind: "preset", preset })),
    { kind: "original", preset: null },
  ]

  const cells = new Map<string, ScopeCell>()
  for (const row of rows) {
    cells.set(row.id, {
      probed: false,
      originalPlays: true,
      bytes: options.map((option) =>
        option.kind === "original" ? row.sizeBytes : null,
      ),
    })
  }
  for (const { row, probe, facts } of probed) {
    const sized = (preset: DownloadVideoPreset | null) => {
      try {
        const { spec } = resolveDownload(device, { ...wishes, preset }, facts)
        return estimateDownloadBytes(probe, row.sizeBytes, spec)
      } catch (cause) {
        if (cause instanceof DownloadSpecError) return null
        throw cause
      }
    }
    cells.set(row.id, {
      probed: true,
      originalPlays: originalPlays(device, facts),
      bytes: options.map((option) =>
        option.kind === "original" ? row.sizeBytes : sized(option.preset),
      ),
    })
  }
  return { options, cells }
}
