import { SubtitleSelectionMode } from "./preferences"
import { t } from "./schema"
import { PlaybackMethod } from "./stats"
import {
  AudioTrack,
  HdrFormat,
  MediaChapter,
  SubtitlePick,
  SubtitleTrack,
} from "./streams"
import { MediaItem } from "./titles"
import {
  PlaybackAudioCodec,
  PlaybackQuality,
  PlaybackQualityPreset,
  TranscodeVideoCodec,
} from "./transcoding"

/*
 * Starting playback. A player says what its device plays and what the
 * viewer picked so far, and the server answers with the source to load,
 * the tracks that play, and the next episode. The player makes none of
 * those choices itself, so every client plays a file the same way.
 */

/**
 * One kind of video a device decodes. A file's video fits when every
 * limit here allows it. Null lifts a limit; an empty list allows nothing.
 */
export const PlaybackDecoder = t.object({
  /** ffmpeg's codec name, like `hevc`, or `*` for every codec. */
  codec: t.string(),
  maxWidth: t.number().positive().nullable(),
  maxHeight: t.number().positive().nullable(),
  /** 8 for a decoder without 10-bit video. */
  maxBitDepth: t.number().positive().nullable(),
  /** The codec's profiles as ffprobe names them, like `High` or `Main 10`. */
  profiles: t.array(t.string()).nullable(),
  /** As ffprobe reports it: 41 for H.264 level 4.1, 120 for HEVC 4. */
  maxLevel: t.number().positive().nullable(),
  /**
   * The HDR formats it plays from a file, on any screen: a device with an
   * SDR screen that tone maps HDR itself lists them too. SDR always fits.
   * What the screen shows is the device's `screenHdr`.
   */
  hdr: t.array(HdrFormat).nullable(),
  /** The Dolby Vision profiles it plays, like 5 or 8. */
  dolbyVisionProfiles: t.array(t.number().int()).nullable(),
})
export type PlaybackDecoder = t.infer<typeof PlaybackDecoder>

export const PLAYBACK_SUBTITLE_DELIVERIES = ["webvtt", "pgs", "ass"] as const
/** A `SubtitleDelivery` a player can draw itself, from `subtitlePath()`. */
export const PlaybackSubtitleDelivery = t.enum(PLAYBACK_SUBTITLE_DELIVERIES)
export type PlaybackSubtitleDelivery = t.infer<typeof PlaybackSubtitleDelivery>

/**
 * What a player's device plays, after its own settings narrowed it: a
 * format the settings have the server convert is left out. The player
 * finds this out from the device and sends it with every
 * `playback.start`.
 */
export const PlaybackDevice = t.object({
  /** The containers it reads, as `MediaItem.container`, or `*` for all. */
  containers: t.array(t.string()),
  /** The video it decodes. A file plays when one of these fits it. */
  video: t.array(PlaybackDecoder),
  /**
   * The audio it decodes from a file, as ffmpeg names the codecs. `pcm_*`
   * stands for every PCM format and `*` for every codec.
   */
  audio: t.array(t.string()),
  /**
   * The audio it takes in a stream from `mediaPlaybackPath()`, which
   * copies a track in one of these and converts the rest to the first
   * of them the server encodes.
   */
  streamAudio: t.array(PlaybackAudioCodec),
  /**
   * Maximum audio channels the device plays when converting unsupported audio
   * tracks (1..8). Left out, the server downmixes to stereo (2).
   */
  maxAudioChannels: t.number().int().min(1).max(8).optional(),
  /** The codecs it takes an encode in, the one it wants first. */
  encodeVideo: t.array(TranscodeVideoCodec),
  /**
   * The HDR formats its screen shows, empty for an SDR screen. An encode,
   * streamed or downloaded, keeps HDR only in one of them and is tone
   * mapped to SDR otherwise. A file that plays as it is doesn't depend on
   * it. Left out, the server doesn't know the screen and keeps HDR
   * wherever a decoder takes it.
   */
  screenHdr: t.array(HdrFormat).optional(),
  /** It plays HLS, which every encode with a burned-in subtitle is. */
  hls: t.boolean(),
  /**
   * It can play any audio track of a file as it is. A browser only plays
   * the default one, so another track makes the source a stream.
   */
  selectAudio: t.boolean(),
  /** The subtitles it draws over any source, from `subtitlePath()`. */
  subtitles: t.array(PlaybackSubtitleDelivery),
  /**
   * More it draws from `subtitlePath()`, but only for a file beside the
   * video, as mpv does with PGS.
   */
  sidecarSubtitles: t.array(PlaybackSubtitleDelivery),
  /**
   * The subtitle streams it draws from the file itself while the file
   * plays as it is, by `SubtitleTrack.format`, like `PGS` or `ASS`. `*`
   * for all of them.
   */
  embeddedSubtitles: t.array(t.string()),
  /**
   * The device's language as a BCP 47 tag, for subtitles when the
   * viewer's preferences name no language.
   */
  language: t.string().min(1).max(35),
})
export type PlaybackDevice = t.infer<typeof PlaybackDevice>

export const PLAYBACK_SNAPS = ["before", "nearest"] as const
/**
 * Which keyframe a copied stream starts on. `before` never skips ahead,
 * for a switch of track or quality. `nearest` is for a seek.
 */
export const PlaybackSnap = t.enum(PLAYBACK_SNAPS)
export type PlaybackSnap = t.infer<typeof PlaybackSnap>

export const PlaybackStartInput = t.object({
  itemId: t.uuid(),
  /**
   * The id the player made for this sitting with the file, as it sends
   * it to `playback.report`. It goes into the stream's address.
   */
  sessionId: t.uuid(),
  device: PlaybackDevice,
  /**
   * The `AudioTrack.index` the viewer picked in the player. Left out, the
   * server picks: the track remembered from before, else one in the
   * preferred language, else the file's default.
   */
  audio: t.number().int().nonnegative().optional(),
  /** Turn subtitles on without a pick. Finds a drawable track even if defaults are off. */
  subtitlesOn: t.boolean().optional(),
  /**
   * The subtitle the viewer picked in the player, or off. Left out, the
   * server picks by what was remembered and the preferences.
   */
  subtitle: SubtitlePick.optional(),
  /** Optional per-request subtitle selection mode override. */
  subtitleSelectionMode: SubtitleSelectionMode.optional(),
  /** Request server-side subtitle burn-in on HLS transcode even for text/ASS tracks. */
  burnSubtitles: t.boolean().optional(),
  /** Left out, `original`. */
  quality: PlaybackQuality.optional(),
  /**
   * Seconds into the file to start from. Left out, where the viewer
   * stopped last time, or the start.
   */
  position: t.number().nonnegative().optional(),
  snap: PlaybackSnap.$default("before"),
  /**
   * The methods that didn't play in this sitting. The server never
   * answers with one of them, so a player falls back by adding the one
   * that failed and asking again. A `direct` that failed leaves a
   * stream, and a `remux` that failed an encode.
   */
  failed: t.array(PlaybackMethod).$default([]),
})
export type PlaybackStartInput = t.infer<typeof PlaybackStartInput>

export const PLAYBACK_SUBTITLE_MODES = ["client", "player", "burn-in"] as const
/**
 * Where a subtitle comes from. `client`: the player loads `subtitleUrl`
 * and draws it. `player`: it's a stream of the file that plays, which the
 * player draws from there. `burn-in`: it's part of the picture.
 */
export const PlaybackSubtitleMode = t.enum(PLAYBACK_SUBTITLE_MODES)
export type PlaybackSubtitleMode = t.infer<typeof PlaybackSubtitleMode>

export const PLAYBACK_REASONS = [
  "container",
  "video",
  "audio",
  "audio-selection",
  "subtitle",
  "quality",
  "failed",
  "limit",
] as const
/**
 * Why a file doesn't play as it is, for a player to say in its own
 * words. `container`, `video`, `audio`: the device doesn't play that part
 * of the file. `audio-selection`: it plays the track, but can't pick it
 * in the file. `subtitle`: the subtitle has to be burned in. `quality`:
 * the viewer picked one. `failed`: a method was tried and didn't play.
 * `limit`: the file is over the bit rate the account may stream.
 */
export const PlaybackReason = t.enum(PLAYBACK_REASONS)
export type PlaybackReason = t.infer<typeof PlaybackReason>

export const MEDIA_SEGMENT_KINDS = [
  "recap",
  "intro",
  "credits",
  "preview",
] as const
/**
 * What a part of an episode is: a recap of the episodes before, the
 * opening titles, the closing credits, or a preview of the next one.
 */
export const MediaSegmentKind = t.enum(MEDIA_SEGMENT_KINDS)
export type MediaSegmentKind = t.infer<typeof MediaSegmentKind>

export const SEGMENT_SOURCES = ["chapters", "audio", "manual"] as const
/** Where a stored segment came from: file chapters, audio matching, or an admin edit. */
export const SegmentSource = t.enum(SEGMENT_SOURCES)
export type SegmentSource = t.infer<typeof SegmentSource>

/**
 * A part of a file a player offers to skip, in the file's time. The
 * server finds them in the file's chapters, or in the audio its episode
 * shares with the others of its season, or from manual admin edits.
 */
export const MediaSegment = t.object({
  kind: MediaSegmentKind,
  /** Seconds into the file. */
  start: t.number().min(0),
  /** Seconds into the file; skipping goes here. */
  end: t.number().min(0),
  /**
   * True when this segment is the first occurrence in its season (for
   * example episode 1 or a new opening theme mid-season), or a movie
   * segment, so `autoSkipExceptFirst` can ask instead of skipping.
   */
  firstAppearance: t.boolean().optional(),
})
export type MediaSegment = t.infer<typeof MediaSegment>

/** A stored segment of a media item with its source, for admin editing. */
export const StoredMediaSegment = t.object({
  kind: MediaSegmentKind,
  start: t.number().min(0),
  end: t.number().min(0),
  source: SegmentSource,
  firstAppearance: t.boolean().optional(),
})
export type StoredMediaSegment = t.infer<typeof StoredMediaSegment>

/** One segment supplied by an admin in `playback.setSegments`. */
export const MediaSegmentInput = t.object({
  kind: MediaSegmentKind,
  start: t.number().min(0),
  end: t.number().min(0),
})
export type MediaSegmentInput = t.infer<typeof MediaSegmentInput>

/** Stored skip segments of a media item and its duration for editing. */
export const MediaSegmentsResponse = t.object({
  segments: t.array(StoredMediaSegment),
  durationSeconds: t.number().nullable(),
})
export type MediaSegmentsResponse = t.infer<typeof MediaSegmentsResponse>

/** Input for saving manual skip segments or resetting to automatic detection. */
export const SetMediaSegmentsInput = t.object({
  mediaItemId: t.uuid(),
  segments: t.array(MediaSegmentInput).max(50).optional(),
  reset: t.boolean().optional(),
})
export type SetMediaSegmentsInput = t.infer<typeof SetMediaSegmentsInput>

export const PLAYBACK_NOTICE_KINDS = [
  "burn-in",
  "stand-in",
  "transcode",
  "audio",
] as const
/**
 * What a player tells the viewer about an answer. `burn-in`: an encode
 * draws the subtitle into the picture. `stand-in`: `audio` plays in place
 * of `standIn`, which the device doesn't decode. `transcode`: the video is
 * encoded for the device, not for a quality the viewer picked, which the
 * quality menu already says. `audio`: a stream converts the audio and
 * copies the video.
 */
export const PlaybackNoticeKind = t.enum(PLAYBACK_NOTICE_KINDS)
export type PlaybackNoticeKind = t.infer<typeof PlaybackNoticeKind>

/** What an encode does to the video: `HEVC` to `H.264 1080p`. */
export const PlaybackNoticeVideo = t.object({
  /** The file's video format, like `HEVC`. Null when it isn't known. */
  from: t.string().nullable(),
  /** The codec the encode is in, like `H.264`. */
  codec: t.string(),
  /** The encode's height, like 1080. Null when it keeps the file's size. */
  height: t.number().int().nullable(),
})
export type PlaybackNoticeVideo = t.infer<typeof PlaybackNoticeVideo>

/** What a stream does to the audio: `TrueHD` to `Opus` stereo. */
export const PlaybackNoticeAudio = t.object({
  /** The track's format, like `TrueHD`. */
  from: t.string(),
  /** The codec it converts to, like `Opus`. */
  codec: t.string(),
  /** It goes down to two channels. A mono track stays mono. */
  stereo: t.boolean(),
})
export type PlaybackNoticeAudio = t.infer<typeof PlaybackNoticeAudio>

/**
 * The notice for an answer, which a player says in its own words. A
 * player shows a new one in place of the last, and none when it says what
 * the last one did.
 */
export const PlaybackNotice = t.object({
  kind: PlaybackNoticeKind,
  /** For `burn-in` and `transcode`. */
  video: PlaybackNoticeVideo.nullable(),
  /** For `burn-in`, `transcode`, and `audio`, when the audio converts. */
  audio: PlaybackNoticeAudio.nullable(),
})
export type PlaybackNotice = t.infer<typeof PlaybackNotice>

export const PlaybackStart = t.object({
  /** The file, with its length, its probe, and where the viewer stopped. */
  item: MediaItem,
  /**
   * `direct` is the file from `mediaStreamPath()`, `remux` a stream from
   * `mediaPlaybackPath()`, and `transcode` an encode, as HLS where the
   * device plays it.
   */
  method: PlaybackMethod,
  /** What to load: a path on the server, with the session id in it. */
  url: t.string(),
  /** `url` is an HLS playlist. */
  hls: t.boolean(),
  /**
   * Where in the file the source's time 0 is, in seconds. Above 0 only
   * for a stream that starts partway in, and then on a keyframe.
   */
  offset: t.number(),
  /** Where to start playing, in the source's own time. */
  start: t.number(),
  /** The same point in the file's time: `offset` plus `start`. */
  position: t.number(),
  /** The audio that plays. Null for a file without any. */
  audio: AudioTrack.nullable(),
  /** The codec the audio is converted to. Null when it's sent as it is. */
  convertedAudio: t.string().nullable(),
  /** The codec the video is encoded in. Null when it is copied. */
  convertedVideo: TranscodeVideoCodec.nullable(),
  /** The track `audio` replaces in the same language. Null when none is replaced. */
  standIn: AudioTrack.nullable(),
  /** The subtitle that shows. Null for none. */
  subtitle: SubtitleTrack.nullable(),
  /** Null without a subtitle. */
  subtitleMode: PlaybackSubtitleMode.nullable(),
  /** The `subtitlePath()` to draw from, for the `client` mode. */
  subtitleUrl: t.string().nullable(),
  /** The file's audio tracks, for the player's menu. */
  audioTracks: t.array(AudioTrack),
  /** The file's subtitle tracks, for the player's menu. */
  subtitleTracks: t.array(SubtitleTrack),
  /**
   * The quality that plays. Not the one asked for when the device can't
   * play the original and the server picked an encode.
   */
  quality: PlaybackQuality,
  /**
   * The encodes the quality menu offers for this file, largest first,
   * beside `original`: none larger than the file's video. Empty for a
   * file without video.
   */
  qualities: t.array(PlaybackQualityPreset),
  /**
   * The quality menu offers `original`. False when the file is over the
   * bit rate the account may stream, and then `qualities` holds only the
   * encodes under it.
   */
  original: t.boolean(),
  /** Empty when the file plays as it is. */
  reasons: t.array(PlaybackReason),
  /** What to tell the viewer the server does to play it. Null for nothing. */
  notice: PlaybackNotice.nullable(),
  /**
   * The file before this one in its show, for the player's previous
   * episode button. Null for a movie or a show's first file.
   */
  previous: MediaItem.nullable(),
  /** The file after this one in its show, to offer when this one ends. */
  next: MediaItem.nullable(),
  /**
   * Seconds into the file to start offering `next` at, before the file
   * ends: where its closing credits start, else a little before the end.
   * Null without a `next`, or for a short file, which offers it once it
   * ends.
   */
  upNextAt: t.number().min(0).nullable(),
  /**
   * The parts to offer a skip for, in order. Empty until the server has
   * looked, which it does in the background. Credits that run to the end
   * aren't here, since `upNextAt` covers them.
   */
  segments: t.array(MediaSegment),
  /** Chapter markers of the file, in start-time order. */
  chapters: t.array(MediaChapter),
})
export type PlaybackStart = t.infer<typeof PlaybackStart>

/**
 * The code `playback.start` fails with, as HTTP 422, when nothing the
 * device plays is left to try. A player says so and stops.
 */
export const PLAYBACK_UNPLAYABLE = "UNPLAYABLE"

/**
 * The code `playback.start` fails with, as HTTP 403, when the account's
 * access rules out every way left to play the file: it's over the bit
 * rate the account may stream, or needs an encode, and the server may not
 * encode for the account or the encode failed. `playback.seek` fails with
 * it for the original of a file over the limit. The error's data is a
 * `PlaybackRestrictedData` saying which, for a player to say in its own
 * words, and the message says it in English. A player shows it and stops.
 */
export const PLAYBACK_RESTRICTED = "PLAYBACK_RESTRICTED"

export const PLAYBACK_RESTRICTIONS = [
  "bitrate-original",
  "bitrate-transcode",
  "bitrate-failed",
  "bitrate",
  "transcode",
] as const
/**
 * Why the account's access stopped playback. The file is over the bit
 * rate the account may stream, and: `bitrate-original`, the original was
 * asked for, where a lower quality plays; `bitrate-transcode`, the server
 * may not encode for the account; `bitrate-failed`, the encode under the
 * limit failed; `bitrate`, no encode under the limit plays on the device.
 * `transcode`: the device needs an encode, and the server may not encode
 * for the account.
 */
export const PlaybackRestriction = t.enum(PLAYBACK_RESTRICTIONS)
export type PlaybackRestriction = t.infer<typeof PlaybackRestriction>

/** The data of a `PLAYBACK_RESTRICTED` error. */
export const PlaybackRestrictedData = t.object({
  reason: PlaybackRestriction,
})
export type PlaybackRestrictedData = t.infer<typeof PlaybackRestrictedData>

/**
 * The code `playback.start` fails with, as HTTP 429, while the account
 * plays on as many devices as it may. The error's data is a
 * `PlaybackBusyData`. A player shows the message and stops. Stopping
 * playback elsewhere frees a place. `playback.report` and the streams of
 * `mediaPlaybackPath` and `mediaHlsPath` fail with it too, for a session
 * that dropped out and would come back past the limit.
 */
export const PLAYBACK_BUSY = "TOO_MANY_STREAMS"

/** The data of a `PLAYBACK_BUSY` error: how many other devices play. */
export const PlaybackBusyData = t.object({
  playing: t.number().int().positive(),
})
export type PlaybackBusyData = t.infer<typeof PlaybackBusyData>

export const PlaybackSeekInput = t.object({
  itemId: t.uuid(),
  sessionId: t.uuid(),
  /** The `AudioTrack.index` that plays. */
  audio: t.number().int().nonnegative(),
  /** Seconds into the file. */
  position: t.number().nonnegative(),
  snap: PlaybackSnap.$default("nearest"),
  /** The device's `streamAudio`. */
  audioCodecs: t.array(PlaybackAudioCodec),
  /** The device's `maxAudioChannels`, when above stereo. */
  maxAudioChannels: t.number().int().min(1).max(8).optional(),
})
export type PlaybackSeekInput = t.infer<typeof PlaybackSeekInput>

export const PlaybackSeek = t.object({
  /** The stream to load, which starts playing at its time 0. */
  url: t.string(),
  /** Where in the file that is, in seconds: the keyframe it starts on. */
  offset: t.number().nonnegative(),
})
export type PlaybackSeek = t.infer<typeof PlaybackSeek>
