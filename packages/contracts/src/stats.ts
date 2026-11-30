import { t } from "./schema"
import {
  LibraryKind,
  MediaItem,
  ProfileSharing,
  ProfileUser,
  Season,
  TitleSummary,
} from "./schemas"
import { PlaybackQuality } from "./transcoding"

/*
 * Statistics come from playback sessions: one per sitting with one file,
 * which the player reports on like progress. Watch time is time spent
 * playing, not counting pauses or buffering. A session counts as a play
 * once it has played a minute or reached the end, so stray clicks stay out.
 * Marking a file watched adds a play of the runtime the player didn't
 * cover, at the time the user gave.
 */

/** How far back statistics look, ending now. */
export const STATS_RANGES = ["7d", "30d", "90d", "365d", "all"] as const
export const StatsRange = t.enum(STATS_RANGES)
export type StatsRange = t.infer<typeof StatsRange>

// Building a formatter costs far more than the rest of a parse. Only zones
// that worked are kept, so the set stays as small as the IANA list.
const knownTimeZones = new Set<string>()

function isTimeZone(value: string): boolean {
  if (knownTimeZones.has(value)) return true
  try {
    new Intl.DateTimeFormat("en", { timeZone: value })
    knownTimeZones.add(value)
    return true
  } catch {
    return false
  }
}

/** An IANA time zone, like `Europe/Berlin`. Days and hours count in it. */
export const TimeZone = t
  .string()
  .max(64, "Use an IANA time zone like Europe/Berlin.")
  .regex(/^[A-Za-z0-9_+\-/]+$/, "Use an IANA time zone like Europe/Berlin.")
  .refine(isTimeZone, "Use an IANA time zone like Europe/Berlin.")

const ISO_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function isCalendarDay(value: string): boolean {
  if (!ISO_DAY_PATTERN.test(value)) return false
  const [year = 0, month = 0, day = 0] = value.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

/** A calendar day like `2024-01-31`, in the requested time zone. */
export const StatsDay = t
  .string()
  .refine(isCalendarDay, "Use a date like 2024-01-31.")

export const StatsInput = t.object({
  range: StatsRange.$default("30d"),
  timeZone: TimeZone.$default("UTC"),
  /** Optional inclusive start day (YYYY-MM-DD in `timeZone`), overriding `range`. */
  from: StatsDay.optional(),
  /** Optional inclusive end day (YYYY-MM-DD in `timeZone`), defaulting to today. */
  to: StatsDay.optional(),
})
export type StatsInput = t.infer<typeof StatsInput>

/**
 * The most the server did to play a session: `direct` sent the file as it
 * is, `remux` copied the video into a stream (converting the audio or
 * not), `transcode` encoded the video.
 */
export const PLAYBACK_METHODS = ["direct", "remux", "transcode"] as const
export const PlaybackMethod = t.enum(PLAYBACK_METHODS)
export type PlaybackMethod = t.infer<typeof PlaybackMethod>

/** How long each bucket of `WatchStats.buckets` is. */
export const STATS_UNITS = ["day", "week", "month"] as const
export const StatsUnit = t.enum(STATS_UNITS)
export type StatsUnit = t.infer<typeof StatsUnit>

export const WatchTotals = t.object({
  watchSeconds: t.number(),
  /** Time spent watching movies. */
  movieWatchSeconds: t.number(),
  /** Time spent watching shows. */
  showWatchSeconds: t.number(),
  plays: t.number().int(),
  /** Movies played to the end. */
  movies: t.number().int(),
  /** Episodes played to the end, each counted once. */
  episodes: t.number().int(),
  /** Shows with at least one play. */
  shows: t.number().int(),
})
export type WatchTotals = t.infer<typeof WatchTotals>

/** Watch time in one day, week (from Monday), or month. */
export const StatsBucket = t.object({
  /** The first day, YYYY-MM-DD in the requested time zone. */
  start: t.string(),
  watchSeconds: t.number(),
  plays: t.number().int(),
})
export type StatsBucket = t.infer<typeof StatsBucket>

/** Watch time of sessions that started in one hour of one weekday. */
export const ActivityCell = t.object({
  /** 1 is Monday, 7 Sunday. */
  weekday: t.number().int().min(1).max(7),
  hour: t.number().int().min(0).max(23),
  watchSeconds: t.number(),
})
export type ActivityCell = t.infer<typeof ActivityCell>

export const GenreStat = t.object({
  name: t.string(),
  /** Time spent on titles in the genre. A title in two genres counts in both. */
  watchSeconds: t.number(),
})
export type GenreStat = t.infer<typeof GenreStat>

export const TitleStat = t.object({
  title: TitleSummary,
  watchSeconds: t.number(),
  plays: t.number().int(),
})
export type TitleStat = t.infer<typeof TitleStat>

/** What someone, or everyone, watched in a range. */
export const WatchStats = t.object({
  range: StatsRange,
  unit: StatsUnit,
  totals: WatchTotals,
  /** Oldest first, with empty buckets included, through the current one. */
  buckets: t.array(StatsBucket),
  /**
   * The top of the buckets' chart, in seconds, at or above the fullest
   * bucket: whole minutes up to an hour, then hours, rounded up to 1, 1.5,
   * 2, 2.5, 3, 4, 5, 6, or 8 times a power of ten. A bar is its bucket's
   * `watchSeconds` over this.
   */
  scaleTop: t.number().positive(),
  /** Only the hours with watch time. */
  activity: t.array(ActivityCell),
  /** Most watched first, at most 8, from titles with at least one play. */
  genres: t.array(GenreStat),
  /**
   * Titles with at least one play, most watched first, at most 10.
   * Removed titles drop out.
   */
  titles: t.array(TitleStat),
  /** Consecutive days with a play running up to today or yesterday. */
  currentStreak: t.number().int(),
  /** Longest consecutive run of play days within the requested period. */
  longestStreak: t.number().int(),
})
export type WatchStats = t.infer<typeof WatchStats>

export const MethodStat = t.object({
  method: PlaybackMethod,
  plays: t.number().int(),
  watchSeconds: t.number(),
  /** Its part of the methods' watch time, 0 to 1. 0 when nothing played. */
  share: t.number().min(0).max(1),
})
export type MethodStat = t.infer<typeof MethodStat>

/** Plays per value, such as an encoder, a codec, or a browser. */
export const NamedCount = t.object({
  name: t.string(),
  plays: t.number().int(),
})
export type NamedCount = t.infer<typeof NamedCount>

/** Plays per video encoder, named for people. */
export const EncoderCount = NamedCount.extend({
  /**
   * What to call it: `VAAPI H.264` for `h264_vaapi`, `x264` for
   * `libx264`, or ffmpeg's name for one the server doesn't know.
   */
  label: t.string(),
  /** It encodes in software, so a client adds that it runs on the CPU. */
  cpu: t.boolean(),
})
export type EncoderCount = t.infer<typeof EncoderCount>

export const TranscodingStats = t.object({
  /** Plays that encoded the video. */
  videoTranscodes: t.number().int(),
  /** Of those, the ones a GPU encoded. */
  hardwareEncodes: t.number().int(),
  /** Plays that converted the audio, whatever happened to the video. */
  audioConversions: t.number().int(),
  /** Plays that tone mapped HDR to SDR. */
  toneMapped: t.number().int(),
  /** How long ffmpeg ran encoding, summed over every stream. */
  encodeSeconds: t.number(),
  /** ffmpeg's video encoders, like `libx264` or `h264_vaapi`. */
  encoders: t.array(EncoderCount),
  /** ffmpeg's names for the video codecs that needed encoding. */
  videoCodecs: t.array(NamedCount),
  /** ffmpeg's names for the audio codecs that needed converting. */
  audioCodecs: t.array(NamedCount),
})
export type TranscodingStats = t.infer<typeof TranscodingStats>

export const UserStat = t.object({
  user: ProfileUser,
  watchSeconds: t.number(),
  plays: t.number().int(),
})
export type UserStat = t.infer<typeof UserStat>

/** What the libraries hold now. */
export const LibraryTotals = t.object({
  movies: t.number().int(),
  shows: t.number().int(),
  /** Files in shows. */
  episodes: t.number().int(),
  files: t.number().int(),
  sizeBytes: t.number(),
  /** Length of the files the server has measured. */
  durationSeconds: t.number(),
})
export type LibraryTotals = t.infer<typeof LibraryTotals>

/**
 * Files that arrived in one day, week, or month. A file arrived when it
 * appeared on its disk, or when a scan found it if that came first, so a
 * new server still shows when its files were downloaded.
 */
export const LibraryGrowthBucket = t.object({
  /** The first day, YYYY-MM-DD in the requested time zone. */
  start: t.string(),
  /** Files of movies that arrived in the bucket. */
  movies: t.number().int(),
  /** Files of shows that arrived in the bucket. */
  episodes: t.number().int(),
  sizeBytes: t.number(),
  /** Files in the libraries at the bucket's end, counting from the oldest. */
  totalFiles: t.number().int(),
  totalSizeBytes: t.number(),
})
export type LibraryGrowthBucket = t.infer<typeof LibraryGrowthBucket>

/** Files sharing a trait, like a resolution or a codec. */
export const QualityStat = t.object({
  /**
   * `4K`, `1440p`, `1080p`, `720p`, or `SD` for resolutions; ffmpeg's codec
   * names; `sdr`, `hdr10`, `hlg`, or `dolby-vision` for dynamic range.
   * `unknown` for files ffprobe hasn't read or couldn't.
   */
  name: t.string(),
  /**
   * What to call it: `4K`, `Dolby Vision`, `H.264`, `TrueHD`. Null for
   * `unknown`, which a client words as files not read yet.
   */
  label: t.string().nullable(),
  files: t.number().int(),
  sizeBytes: t.number(),
})
export type QualityStat = t.infer<typeof QualityStat>

export const LibraryShare = t.object({
  id: t.uuid(),
  name: t.string(),
  kind: LibraryKind,
  titles: t.number().int(),
  files: t.number().int(),
  sizeBytes: t.number(),
  durationSeconds: t.number(),
})
export type LibraryShare = t.infer<typeof LibraryShare>

/**
 * The growth chart's scale, in files. From zero the line would run flat
 * along the top, since the libraries grow by little of what they hold in
 * most ranges, so it starts a round step under the lowest count, unless
 * that is near zero anyway.
 */
export const GrowthScale = t.object({
  bottom: t.number().int().min(0),
  top: t.number().int().positive(),
})
export type GrowthScale = t.infer<typeof GrowthScale>

/** What arrived over a whole range: `growth`'s buckets summed. */
export const LibraryArrivals = t.object({
  movies: t.number().int(),
  episodes: t.number().int(),
  sizeBytes: t.number(),
})
export type LibraryArrivals = t.infer<typeof LibraryArrivals>

/** What the libraries hold, how they grew, and in what quality. */
export const LibraryStats = t.object({
  range: StatsRange,
  unit: StatsUnit,
  totals: LibraryTotals,
  /** Oldest first, with empty buckets, through the current one. */
  growth: t.array(LibraryGrowthBucket),
  /** The scale to draw `growth`'s `totalFiles` on. */
  growthScale: GrowthScale,
  /** What arrived in the range. */
  arrived: LibraryArrivals,
  /** Best first, ending with `unknown`. */
  resolutions: t.array(QualityStat),
  /** Most files first, as are the audio codecs. */
  videoCodecs: t.array(QualityStat),
  /** Dolby Vision, HDR10, HLG, SDR, then `unknown`. */
  dynamicRange: t.array(QualityStat),
  /** The codec of each file's default audio track. */
  audioCodecs: t.array(QualityStat),
  /** By name. */
  /** Largest first. */
  libraries: t.array(LibraryShare),
  /** Visible titles the viewer has finished watching. */
  watchedTitles: t.number().int(),
  /** Percentage (0–100) of visible titles the viewer has finished. */
  watchedPercent: t.number().min(0).max(100),
})
export type LibraryStats = t.infer<typeof LibraryStats>

/** Everyone's watching and how the server played it. */
export const ServerStats = WatchStats.extend({
  /** People who watched anything. */
  viewers: t.number().int(),
  methods: t.array(MethodStat),
  transcoding: TranscodingStats,
  /** Most watch time first, at most 10. */
  users: t.array(UserStat),
  /** Browsers and apps, most plays first. */
  clients: t.array(NamedCount),
  /** Stream quality tiers (`original` or preset ids), most plays first. */
  qualities: t.array(NamedCount),
})
export type ServerStats = t.infer<typeof ServerStats>

/** How the server played one user's sessions, for admin drill-down. */
export const UserPlaybackStats = t.object({
  user: ProfileUser,
  range: StatsRange,
  methods: t.array(MethodStat),
  transcoding: TranscodingStats,
  clients: t.array(NamedCount),
  qualities: t.array(NamedCount),
})
export type UserPlaybackStats = t.infer<typeof UserPlaybackStats>

/**
 * A video encoder of ffmpeg's, named for people. Product and format names,
 * the same in every language; a client words "on the CPU" itself.
 */
export const VideoEncoderName = t.object({
  /** `VAAPI H.264` for `h264_vaapi`, `x264` for `libx264`. */
  label: t.string(),
  /** What it makes: `H.264` for `h264_qsv` and `libx264`. */
  output: t.string(),
  /** Where it runs, like `Quick Sync`. Null on the CPU, or when unknown. */
  device: t.string().nullable(),
  /** It encodes in software, so a client adds that it runs on the CPU. */
  cpu: t.boolean(),
})
export type VideoEncoderName = t.infer<typeof VideoEncoderName>

/** Where tone mapping runs, named for people. */
export const ToneMapperName = t.object({
  /** `OpenCL` for `opencl`, `tonemapx` as it is. */
  label: t.string(),
  /** It runs on the CPU, as `tonemapx` does. */
  cpu: t.boolean(),
})
export type ToneMapperName = t.infer<typeof ToneMapperName>

/**
 * What the server does with one stream of the file: plays it as it is
 * (`direct`), copies it into a new container (`copy`), or encodes it.
 */
export const StreamHandling = t.enum(["direct", "copy", "transcode"])
export type StreamHandling = t.infer<typeof StreamHandling>

/** What happens to a session's video: `HEVC 4K HDR10 → H.264 720p`. */
export const LiveVideoStream = t.object({
  handling: StreamHandling,
  /** The video in the file, like `HEVC 4K HDR10`. */
  source: t.string(),
  /** The encoder, for a transcode once ffmpeg has said. */
  encoder: VideoEncoderName.nullable(),
  toneMapper: ToneMapperName.nullable(),
})
export type LiveVideoStream = t.infer<typeof LiveVideoStream>

/** What happens to a session's audio: `TrueHD 7.1 → Opus stereo`. */
export const LiveAudioStream = t.object({
  handling: StreamHandling,
  /** The track's format, like `TrueHD`. */
  source: t.string(),
  /** Its layout, like `7.1`. Null when the file names none. */
  layout: t.string().nullable(),
  /** Its channel count, for a client to word when there's no layout. */
  channels: t.number().int().nullable(),
  /** The converted audio's format, like `Opus`, once ffmpeg has said. */
  encoder: t.string().nullable(),
  /** Converted audio is stereo, or mono from mono. Null when copied. */
  output: t.enum(["mono", "stereo"]).nullable(),
})
export type LiveAudioStream = t.infer<typeof LiveAudioStream>

/**
 * A session that's still open: it reported in the last 45 seconds, or in
 * the last two minutes when paused, and hasn't closed.
 */
export const NowPlaying = t.object({
  /** The playback session id, for admin stream control. */
  sessionId: t.uuid(),
  user: ProfileUser,
  /** Null when the file is gone from the library. */
  item: MediaItem.nullable(),
  method: PlaybackMethod,
  /** ffmpeg's codec of the file's video, null without video. */
  videoCodec: t.string().nullable(),
  /** ffmpeg's codec of the audio track that plays. */
  audioCodec: t.string().nullable(),
  audioConverted: t.boolean(),
  /** ffmpeg's audio encoder when the audio is converted, like `libopus`. */
  audioEncoder: t.string().nullable(),
  /** ffmpeg's video encoder for a transcode, like `h264_vaapi`. */
  videoEncoder: t.string().nullable(),
  hardwareEncoding: t.boolean(),
  /** A GPU decodes the source for the transcode. */
  hardwareDecoding: t.boolean(),
  /** Where tone mapping runs, like `tonemapx` or `opencl`. */
  toneMapper: t.string().nullable(),
  /** Null for the file as it is. */
  quality: PlaybackQuality.nullable(),
  positionSeconds: t.number(),
  /**
   * How long ago the player sent `positionSeconds`, by the server's clock
   * when it sent this state. Add the time since to estimate where it is now.
   */
  reportAgeSeconds: t.number().min(0),
  paused: t.boolean(),
  /**
   * What the client called itself, like `Chrome Android` or
   * `Matinee Android TV`. Null when it didn't say.
   */
  client: t.string().nullable(),
  /** Whether the player connects from a configured local network, if known. */
  isLocal: t.boolean().nullable(),
  /** Client IP address resolved via trusted proxies, if known. */
  clientIp: t.string().nullable(),
  startedAt: t.date(),
  /** ffmpeg is running for it right now. */
  streaming: t.boolean(),
  /** The file's length, for the time left. Null when nothing measured it. */
  durationSeconds: t.number().nullable(),
  /** What happens to the video, for a client to draw. Null without video. */
  video: LiveVideoStream.nullable(),
  /** What happens to the audio. Null without audio. */
  audio: LiveAudioStream.nullable(),
})
export type NowPlaying = t.infer<typeof NowPlaying>

/** Admin control command delivered to a live player over `playback.presence`. */
export const PLAYBACK_CONTROL_KINDS = ["stop", "message"] as const
export const PlaybackControlKind = t.enum(PLAYBACK_CONTROL_KINDS)
export type PlaybackControlKind = t.infer<typeof PlaybackControlKind>

export const PlaybackControlEvent = t.object({
  kind: PlaybackControlKind,
  /** Optional heading for `message` controls. */
  header: t.string().nullable().optional(),
  /** Body text for `message` controls. */
  text: t.string().nullable().optional(),
  /** Optional reason shown when an admin stops the stream. */
  reason: t.string().nullable().optional(),
})
export type PlaybackControlEvent = t.infer<typeof PlaybackControlEvent>

export const StopStreamInput = t.object({
  sessionId: t.uuid(),
  reason: t.string().trim().max(300, "Use at most 300 characters.").optional(),
})
export type StopStreamInput = t.infer<typeof StopStreamInput>

export const MessageStreamInput = t.object({
  sessionId: t.uuid(),
  header: t.string().trim().max(120, "Use at most 120 characters.").optional(),
  text: t
    .string()
    .trim()
    .min(1, "Enter a message.")
    .max(500, "Use at most 500 characters."),
})
export type MessageStreamInput = t.infer<typeof MessageStreamInput>

/**
 * What the server does for one of the viewer's own player sessions, for
 * the player's playback stats. The fields are `NowPlaying`'s.
 */
export const SessionStream = t.object({
  method: PlaybackMethod,
  videoEncoder: t.string().nullable(),
  hardwareEncoding: t.boolean(),
  hardwareDecoding: t.boolean(),
  toneMapper: t.string().nullable(),
  /** Null unless the audio is converted. */
  audioEncoder: t.string().nullable(),
  streaming: t.boolean(),
  /** `videoEncoder` named for people. */
  encoderName: VideoEncoderName.nullable(),
  /** `toneMapper` named for people. */
  toneMapperName: ToneMapperName.nullable(),
  /** `audioEncoder`'s format, like `Opus` for `libopus`. */
  audioEncoderName: t.string().nullable(),
})
export type SessionStream = t.infer<typeof SessionStream>

/**
 * What `playback.presence` sends once its connection is open: how long
 * the session still counts as playing after the connection drops, the
 * time a player has to open a new one.
 */
export const PlaybackPresence = t.object({
  graceSeconds: t.number().int().positive(),
  /** Live admin control command (stop stream or on-screen message), when sent. */
  control: PlaybackControlEvent.optional(),
})
export type PlaybackPresence = t.infer<typeof PlaybackPresence>

export const LiveActivity = t.object({
  sessions: t.array(NowPlaying),
  /** ffmpeg processes playing right now, for any session. */
  streams: t.number().int(),
})
export type LiveActivity = t.infer<typeof LiveActivity>

/** A file someone played, for "recently watched". */
export const WatchedEntry = t.object({
  /** Its progress is the signed-in user's, as everywhere. */
  item: MediaItem,
  /** When the session last reported, or when the user said they watched it. */
  watchedAt: t.date(),
  /** That session reached the end. */
  completed: t.boolean(),
})
export type WatchedEntry = t.infer<typeof WatchedEntry>

/** A season someone marked as a favorite, with its show. */
export const FavoriteSeason = t.object({
  title: TitleSummary,
  season: Season,
})
export type FavoriteSeason = t.infer<typeof FavoriteSeason>

/**
 * One favorite of any kind, for a row that mixes them: a movie, a show, a
 * season of a show, or an episode. The season's tag isn't `season`, which
 * would name a generated client's class as `Season` does.
 */
export const Favorite = t.union([
  t.object({ kind: t.literal("movie"), title: TitleSummary }),
  t.object({ kind: t.literal("show"), title: TitleSummary }),
  t.object({
    kind: t.literal("showSeason"),
    title: TitleSummary,
    season: Season,
  }),
  t.object({ kind: t.literal("episode"), item: MediaItem }),
])
export type Favorite = t.infer<typeof Favorite>

/** Someone's favorites by kind, each newest first. */
export const Favorites = t.object({
  shows: t.array(TitleSummary),
  seasons: t.array(FavoriteSeason),
  episodes: t.array(MediaItem),
  movies: t.array(TitleSummary),
})
export type Favorites = t.infer<typeof Favorites>

export const Profile = t.object({
  user: ProfileUser,
  /** The signed-in user's own profile, which shows everything. */
  self: t.boolean(),
  sharing: ProfileSharing,
  /**
   * The latest favorites of every kind together, newest first, as
   * `profiles.favorites` lists them all by kind. Null when the owner
   * doesn't share them.
   */
  favorites: t.array(Favorite).nullable(),
  /**
   * The latest file of each title they played, newest first. Null when
   * the owner doesn't share statistics.
   */
  recent: t.array(WatchedEntry).nullable(),
})
export type Profile = t.infer<typeof Profile>

/** Usernames in URLs, matched without regard to case. */
export const ProfileName = t
  .string()
  .trim()
  .min(1, "Enter a username.")
  .max(64, "Use at most 64 characters.")

/**
 * What the leaderboard ranks. Streaks count days in a row with a play, in
 * the requested time zone; the current one runs up to today or yesterday
 * and ignores the range.
 */
export const LEADERBOARD_METRICS = [
  "watchTime",
  "plays",
  "currentStreak",
  "longestStreak",
  "movies",
  "episodes",
] as const
export const LeaderboardMetric = t.enum(LEADERBOARD_METRICS)
export type LeaderboardMetric = t.infer<typeof LeaderboardMetric>

export const LeaderboardEntry = t.object({
  /** 1 is first. People with the same value share a rank. */
  rank: t.number().int(),
  user: ProfileUser,
  /** Seconds for watch time, days for streaks, a count for the rest. */
  value: t.number(),
  /** The signed-in user. */
  self: t.boolean(),
  /**
   * Where the signed-in user stands: their place or one just above or
   * below it, what a profile shows of the board.
   */
  standing: t.boolean(),
  /**
   * The first place after the top 10 that doesn't carry straight on from
   * them, where the signed-in user's neighborhood starts, so a client
   * sets it apart.
   */
  apart: t.boolean(),
})
export type LeaderboardEntry = t.infer<typeof LeaderboardEntry>

export const LeaderboardBoard = t.object({
  metric: LeaderboardMetric,
  /**
   * The top 10 with a value above zero, then, when the signed-in user
   * ranks lower, them with the places just above and below, in order.
   */
  entries: t.array(LeaderboardEntry),
})
export type LeaderboardBoard = t.infer<typeof LeaderboardBoard>

/**
 * Everyone who shares their statistics, ranked. The signed-in user is
 * always ranked too, but only they see themselves unless they share.
 */
export const Leaderboard = t.object({
  range: StatsRange,
  /** One per metric, in `LEADERBOARD_METRICS` order. */
  boards: t.array(LeaderboardBoard),
  /** The signed-in user shares their statistics, so others see them here. */
  sharing: t.boolean(),
})
export type Leaderboard = t.infer<typeof Leaderboard>

/** How much of a watch session's timestamp is known. */
export const PLAY_PRECISIONS = ["time", "day", "none"] as const
export const PlayPrecision = t.enum(PLAY_PRECISIONS)
export type PlayPrecision = t.infer<typeof PlayPrecision>

/** One individual sitting in a user's chronological watch history. */
export const WatchHistoryEntry = t.object({
  id: t.uuid(),
  /** Null when the title was removed from its library. */
  title: TitleSummary.nullable(),
  /** Null when the file was removed from its library. */
  item: MediaItem.nullable(),
  startedAt: t.date(),
  endedAt: t.date().nullable(),
  watchedSeconds: t.number(),
  completed: t.boolean(),
  marked: t.boolean(),
  precision: PlayPrecision,
  client: t.string().nullable(),
  method: PlaybackMethod,
  quality: PlaybackQuality.nullable(),
})
export type WatchHistoryEntry = t.infer<typeof WatchHistoryEntry>

/** A page of chronological watch history entries, newest first. */
export const WatchHistoryPage = t.object({
  entries: t.array(WatchHistoryEntry),
  total: t.number().int(),
  limit: t.number().int(),
  offset: t.number().int(),
})
export type WatchHistoryPage = t.infer<typeof WatchHistoryPage>

/** One playback session in the server-wide admin playback activity log. */
export const PlaybackActivityEntry = WatchHistoryEntry.extend({
  user: ProfileUser,
})
export type PlaybackActivityEntry = t.infer<typeof PlaybackActivityEntry>

/** A page of server-wide playback sessions, newest first. */
export const PlaybackActivityPage = t.object({
  entries: t.array(PlaybackActivityEntry),
  total: t.number().int(),
  limit: t.number().int(),
  offset: t.number().int(),
})
export type PlaybackActivityPage = t.infer<typeof PlaybackActivityPage>

/** Edit a session's watched timestamp or timestamp precision. */
export const UpdateHistoryEntryInput = t.object({
  id: t.uuid(),
  startedAt: t.date().optional(),
  precision: PlayPrecision.optional(),
})
export type UpdateHistoryEntryInput = t.infer<typeof UpdateHistoryEntryInput>

/** One playback session of a specific media item. */
export const ItemHistoryEntry = t.object({
  id: t.uuid(),
  startedAt: t.date(),
  endedAt: t.date().nullable(),
  watchedSeconds: t.number(),
  completed: t.boolean(),
  marked: t.boolean(),
  precision: PlayPrecision,
  client: t.string().nullable(),
  method: PlaybackMethod,
  quality: PlaybackQuality.nullable(),
})
export type ItemHistoryEntry = t.infer<typeof ItemHistoryEntry>

/** The viewer's play count and individual sessions for one media item. */
export const ItemHistory = t.object({
  playCount: t.number().int(),
  lastPlayedAt: t.date().nullable(),
  entries: t.array(ItemHistoryEntry),
})
export type ItemHistory = t.infer<typeof ItemHistory>

/**
 * Server-wide thresholds for marking files watched, saving resume points,
 * counting plays in statistics, and ageing untouched items out of Home rows.
 */
export const PlaybackRules = t.object({
  /** Percent of runtime (50–99) past which a file counts as watched. */
  watchedPercent: t
    .number()
    .int("Use a whole number.")
    .min(50, "Use 50 to 99.")
    .max(99, "Use 50 to 99."),
  /** Seconds (5–600) played before a resume point is saved. */
  resumeMinSeconds: t
    .number()
    .int("Use a whole number.")
    .min(5, "Use 5 to 600.")
    .max(600, "Use 5 to 600."),
  /** Seconds (10–600) played before a session counts as a play in statistics. */
  playMinSeconds: t
    .number()
    .int("Use a whole number.")
    .min(10, "Use 10 to 600.")
    .max(600, "Use 10 to 600."),
  /** Days (1–3650) before untouched items leave Continue Watching, or null for unlimited. */
  continueWatchingCutoffDays: t
    .number()
    .int("Use a whole number.")
    .min(1, "Use 1 to 3650.")
    .max(3650, "Use 1 to 3650.")
    .nullable(),
  /** Days (1–3650) before untouched shows leave Next Up, or null for unlimited. */
  nextUpCutoffDays: t
    .number()
    .int("Use a whole number.")
    .min(1, "Use 1 to 3650.")
    .max(3650, "Use 1 to 3650.")
    .nullable(),
})
export type PlaybackRules = t.infer<typeof PlaybackRules>

export const DEFAULT_PLAYBACK_RULES: PlaybackRules = {
  watchedPercent: 92,
  resumeMinSeconds: 30,
  playMinSeconds: 60,
  continueWatchingCutoffDays: null,
  nextUpCutoffDays: null,
}

export const HISTORY_EXPORT_FORMATS = ["json", "csv"] as const
export const HistoryExportFormat = t.enum(HISTORY_EXPORT_FORMATS)
export type HistoryExportFormat = t.infer<typeof HistoryExportFormat>

export const HistoryExportResponse = t.object({
  format: HistoryExportFormat,
  filename: t.string(),
  mimeType: t.string(),
  content: t.string(),
  count: t.number().int(),
})
export type HistoryExportResponse = t.infer<typeof HistoryExportResponse>

export const HISTORY_IMPORT_FORMATS = [
  "auto",
  "matinee",
  "jellyfin",
  "trakt",
] as const
export const HistoryImportFormat = t.enum(HISTORY_IMPORT_FORMATS)
export type HistoryImportFormat = t.infer<typeof HistoryImportFormat>

export const HistoryImportInput = t.object({
  data: t
    .string()
    .min(1, "Choose an export file to import.")
    .max(25 * 1024 * 1024, "Pick a file under 25 MB."),
  format: HistoryImportFormat.$default("auto"),
})
export type HistoryImportInput = t.infer<typeof HistoryImportInput>

export const HistoryImportResult = t.object({
  matched: t.number().int(),
  imported: t.number().int(),
  skipped: t.number().int(),
  unmatched: t.array(t.string()),
})
export type HistoryImportResult = t.infer<typeof HistoryImportResult>
