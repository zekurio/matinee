import {
  PlaybackAudioCodec,
  PlaybackQuality,
  TRANSCODE_AUDIO_CODECS,
  TRANSCODE_VIDEO_CODECS,
} from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"

import { createPlainStore, type PlainStore, storeHook } from "./plain-store"

const PLAYER_KEY = "matinee.player"

/** The codec encodes come in, or `auto` for the best one both ends have. */
export const VideoCodecChoice = t.enum(["auto", ...TRANSCODE_VIDEO_CODECS])
export type VideoCodecChoice = t.infer<typeof VideoCodecChoice>

/** The codec streams convert audio to, or `auto` for Opus where it plays. */
export const AudioCodecChoice = t.enum(["auto", ...TRANSCODE_AUDIO_CODECS])
export type AudioCodecChoice = t.infer<typeof AudioCodecChoice>

/** How subtitles look, as the phone app's Settings offers. */
export const SUBTITLE_SCALES = [0.75, 1, 1.25, 1.5, 2] as const
export const SUBTITLE_COLORS = ["white", "yellow", "cyan", "green"] as const
export const SubtitleColor = t.enum(SUBTITLE_COLORS)
export type SubtitleColor = t.infer<typeof SubtitleColor>
/** What sits behind each line. */
export const SUBTITLE_BACKGROUNDS = ["none", "shaded", "black"] as const
export const SubtitleBackground = t.enum(SUBTITLE_BACKGROUNDS)
export type SubtitleBackground = t.infer<typeof SubtitleBackground>
export const SUBTITLE_EDGES = ["shadow", "outline", "none"] as const
export const SubtitleEdge = t.enum(SUBTITLE_EDGES)
export type SubtitleEdge = t.infer<typeof SubtitleEdge>

/** How the player handles a skip segment when playback enters it. */
export const SEGMENT_SKIP_MODES = [
  "ask",
  "autoSkip",
  "autoSkipExceptFirst",
  "off",
] as const
export const SegmentSkipMode = t.enum(SEGMENT_SKIP_MODES)
export type SegmentSkipMode = t.infer<typeof SegmentSkipMode>

export const SegmentSkipPreferences = t.object({
  intro: SegmentSkipMode.$default("ask").catch("ask"),
  recap: SegmentSkipMode.$default("ask").catch("ask"),
  credits: SegmentSkipMode.$default("ask").catch("ask"),
  preview: SegmentSkipMode.$default("ask").catch("ask"),
})
export type SegmentSkipPreferences = t.infer<typeof SegmentSkipPreferences>

const DEFAULT_SEGMENT_SKIP: SegmentSkipPreferences = {
  intro: "ask",
  recap: "ask",
  credits: "ask",
  preview: "ask",
}

/**
 * What the player keeps between files on this device. A field that is
 * missing or wrong falls back on its own, so the others survive. The
 * codecs stay with the device, since another one may play other codecs.
 */
const PlayerPreferences = t.object({
  quality: PlaybackQuality.$default("original").catch("original"),
  volume: t.number().min(0).max(1).$default(1).catch(1),
  muted: t.boolean().$default(false).catch(false),
  videoCodec: VideoCodecChoice.$default("auto").catch("auto"),
  audioCodec: AudioCodecChoice.$default("auto").catch("auto"),
  /** Codecs this browser plays that streams convert anyway. */
  convertAudio: t.array(PlaybackAudioCodec).$default([]).catch([]),
  /** At an episode's end, the next one starts after a countdown. */
  autoplayNext: t.boolean().$default(true).catch(true),
  /** Per-segment-type skip behavior (`ask`, `autoSkip`, `autoSkipExceptFirst`, `off`). */
  segmentSkip:
    SegmentSkipPreferences.$default(DEFAULT_SEGMENT_SKIP).catch(
      DEFAULT_SEGMENT_SKIP,
    ),
  /** Times the normal size, one of `SUBTITLE_SCALES`. */
  subtitleScale: t.number().min(0.5).max(3).$default(1).catch(1),
  subtitleColor: SubtitleColor.$default("white").catch("white"),
  subtitleBackground: SubtitleBackground.$default("shaded").catch("shaded"),
  subtitleEdge: SubtitleEdge.$default("shadow").catch("shadow"),
})
type PlayerPreferences = t.infer<typeof PlayerPreferences>

/** The settings for how this device plays, which the settings panel edits. */
type DevicePlayback = Pick<
  PlayerPreferences,
  | "quality"
  | "videoCodec"
  | "audioCodec"
  | "convertAudio"
  | "autoplayNext"
  | "segmentSkip"
  | "subtitleScale"
  | "subtitleColor"
  | "subtitleBackground"
  | "subtitleEdge"
>

const DEFAULTS: PlayerPreferences = {
  quality: "original",
  volume: 1,
  muted: false,
  videoCodec: "auto",
  audioCodec: "auto",
  convertAudio: [],
  autoplayNext: true,
  segmentSkip: DEFAULT_SEGMENT_SKIP,
  subtitleScale: 1,
  subtitleColor: "white",
  subtitleBackground: "shaded",
  subtitleEdge: "shadow",
}

type PlayerPreferencesState = PlayerPreferences & {
  setQuality: (quality: PlaybackQuality) => void
  setVolume: (volume: number, muted: boolean) => void
  setDevicePlayback: (change: Partial<DevicePlayback>) => void
}

/** Read the device's player preferences from localStorage. */
function load(): PlayerPreferences {
  try {
    const stored = window.localStorage.getItem(PLAYER_KEY)
    if (stored === null) return DEFAULTS
    const parsed = PlayerPreferences.safeParse(JSON.parse(stored))
    return parsed.success ? parsed.data : DEFAULTS
  } catch {
    return DEFAULTS
  }
}

function save(state: PlayerPreferences) {
  const kept: PlayerPreferences = {
    quality: state.quality,
    volume: state.volume,
    muted: state.muted,
    videoCodec: state.videoCodec,
    audioCodec: state.audioCodec,
    convertAudio: state.convertAudio,
    autoplayNext: state.autoplayNext,
    segmentSkip: state.segmentSkip,
    subtitleScale: state.subtitleScale,
    subtitleColor: state.subtitleColor,
    subtitleBackground: state.subtitleBackground,
    subtitleEdge: state.subtitleEdge,
  }
  try {
    window.localStorage.setItem(PLAYER_KEY, JSON.stringify(kept))
  } catch {
    // Storage is off or full. The choice still holds for this file.
  }
}

const store: PlainStore<PlayerPreferencesState> =
  createPlainStore<PlayerPreferencesState>({
    ...load(),
    setQuality: (quality: PlaybackQuality) => change({ quality }),
    setVolume: (volume: number, muted: boolean) => change({ volume, muted }),
    setDevicePlayback: (next: Partial<DevicePlayback>) => change(next),
  })

// Every write is saved, an empty one too, which drops keys the store no
// longer keeps.
function change(next: Partial<PlayerPreferences>) {
  store.setState(next)
  save(store.getState())
}

/**
 * The quality, volume, and mute the next file starts with, the codecs this
 * device asks for, whether the next episode starts on its own, and how
 * subtitles look. The
 * player reads them as it mounts and writes the first three as they
 * change; the settings panel edits the rest. How far skips go follows the
 * account, in `PlaybackPreferences`.
 */
export const usePlayerPreferencesStore = storeHook(store)

// A change made in another tab applies here too.
window.addEventListener("storage", (event) => {
  if (event.key === null || event.key === PLAYER_KEY) store.setState(load())
})
