import { eventIterator, oc } from "@orpc/contract"

import { get, post, put } from "./contract-routes"
import {
  PlaybackSeek,
  PlaybackSeekInput,
  PlaybackStart,
  PlaybackStartInput,
} from "./playback-start"
import { PlaybackOptions } from "./preferences"
import { t } from "./schema"
import { FeaturedTitle, MediaItem, NextUpEntry, WatchedAt } from "./schemas"
import {
  Favorites,
  Leaderboard,
  LibraryStats,
  LiveActivity,
  PlaybackPresence,
  Profile,
  ProfileName,
  ServerStats,
  SessionStream,
  StatsInput,
  WatchedEntry,
  WatchStats,
} from "./stats"
import { SubtitlePick, TrackPicks } from "./streams"

/**
 * A sitting with a file that a player had while the server was out of
 * reach, as when watching a download: the id the player made for it, when
 * it began and ended, the time spent playing, and where it stopped.
 */
export const OfflinePlay = t.object({
  sessionId: t.uuid(),
  itemId: t.uuid(),
  startedAt: t.date(),
  endedAt: t.date(),
  playedSeconds: t.number().min(0),
  positionSeconds: t.number().min(0),
  durationSeconds: t.number().positive().optional(),
})
export type OfflinePlay = t.infer<typeof OfflinePlay>

export const playbackContract = oc.tag("Playback").router({
  /**
   * How a file plays on a device: the source to load, the audio and
   * subtitle that start, the file's tracks, and the next episode. A
   * player calls it to begin, and again with what changed when the viewer
   * picks a track or a quality, or when a source fails. Nothing is kept
   * between calls, so each one carries every pick made so far. Fails with
   * `PLAYBACK_UNPLAYABLE` when nothing the device plays is left, with
   * `PLAYBACK_RESTRICTED` when the account's access rules the rest out,
   * and with `PLAYBACK_BUSY` while the account plays on as many devices
   * as it may.
   */
  start: post("/playback/start", "media.play")
    .input(PlaybackStartInput)
    .output(PlaybackStart),
  /**
   * A seek in a `remux` source, which can't seek by itself: a new stream
   * from the keyframe near the point. Cheaper than `start`, since the
   * tracks and the method stay as they are.
   */
  seek: post("/playback/seek", "media.play")
    .input(PlaybackSeekInput)
    .output(PlaybackSeek),
  /**
   * Players call this every ten seconds while playing, every thirty while
   * paused, and at once on play, pause, seek, and close. A session drops
   * out of `stats.live`, and stops taking one of the account's streams,
   * 45 seconds after its last report, or two minutes when paused, or
   * sooner when its `presence` connection drops and doesn't come back.
   *
   * Where the report leaves the file follows the server's
   * `ResumeSettings`, by Jellyfin's rules. A position past the end share
   * marks the file watched. One between the start and end shares is its
   * resume point, even one before the point kept: the last report wins.
   * The closing report (`closed`) of a sitting that played, by its
   * `playedSeconds`, also decides the rest: a stop up to the start share
   * leaves nothing to resume, which takes an unfinished file out of
   * Continue Watching and starts a finished one from the beginning, and a
   * short file stopped past the start share is watched. Other reports
   * leave those as they were, so a player's first report, sent before it
   * reached the resume point it opened at, doesn't clear it, and neither
   * does closing a sitting that failed to play.
   *
   * Statistics count a report only with `sessionId` and `playedSeconds`.
   * The player makes the id, a UUID per sitting with the file, and sends
   * it in `mediaPlaybackPath()` too. `playedSeconds` is the time it has
   * spent playing in the session so far, without pauses and buffering;
   * the server never counts more than the time since the session began.
   *
   * A session that dropped out, after a closing report or once its
   * player left, comes back with its next report, unless the account's
   * other devices take every one of its streams then. That report fails
   * with `PLAYBACK_BUSY`, as `playback.start` does, and the session stays
   * out; where the person got to is kept all the same. Stop playing and
   * show the refusal; `playback.start` again is the retry. A session that
   * plays now is never refused, and neither is a closing report.
   *
   * The file's own duration decides the shares; `durationSeconds` is
   * kept only for a file the server couldn't measure. A file with no
   * known duration keeps its position and is never watched by playing.
   * A file played to the end marks its other versions watched too, which
   * leaves them out of Continue Watching.
   */
  report: post("/media/{itemId}/progress", "watchState.update")
    .input(
      t.object({
        itemId: t.uuid(),
        positionSeconds: t.number().min(0),
        durationSeconds: t.number().positive().optional(),
        sessionId: t.uuid().optional(),
        playedSeconds: t.number().min(0).optional(),
        /** Playback is paused, so the session shows as paused for a while. */
        paused: t.boolean().optional(),
        /**
         * The player closed. Another report reopens the session, within
         * the account's stream limit.
         */
        closed: t.boolean().optional(),
      }),
    )
    .output(t.void()),
  /**
   * Plays a player had offline, sent once the server answers again, for
   * statistics. Each counts as a session at the time it happened, of no
   * more than the time between its start and end. Sending one again
   * changes nothing, and one that goes on a session the server already
   * has, which lost its connection, extends it. Plays of files that are
   * gone, and ones that end in the future, are left out. Where the person
   * got to still goes through `report`, though a play that reached the
   * end marks the file and its other versions watched, as `report` does.
   */
  offline: post("/playback/offline", "watchState.update")
    .input(t.object({ plays: t.array(OfflinePlay).min(1).max(200) }))
    .output(t.void()),
  /**
   * What a player's playback settings can offer here: the codecs this
   * server encodes to, and the languages the libraries' tracks are in.
   */
  options: get("/playback/options", "media.play").output(PlaybackOptions),
  /**
   * The tracks a file starts with from the viewer's earlier picks, which a
   * player reads before it picks by the preferences' languages. See
   * `TrackPicks`. A file the background probe hasn't reached yet, or the
   * file a match comes from, is probed first, like `media.subtitles`.
   */
  tracks: get("/media/{itemId}/tracks", "media.play")
    .input(t.object({ itemId: t.uuid() }))
    .output(TrackPicks),
  /**
   * Keep a track the viewer picked in the player, for the next time the
   * file plays and for the other files of its title. Leave out what the
   * viewer didn't pick. A kind of pick the preferences don't remember
   * (`rememberAudio`, `rememberSubtitles`) isn't kept.
   */
  /**
   * What the server does for one of the viewer's player sessions, the id
   * in `mediaPlaybackPath()`: how it plays, and for a transcode, the
   * encoders and whether a GPU helps. Again on each change. Null until the
   * session reports or starts a stream, and for another user's session.
   */
  stream: get("/playback/sessions/{sessionId}/stream", "media.play")
    .input(t.object({ sessionId: t.uuid() }))
    .output(eventIterator(SessionStream.nullable())),
  /**
   * A connection a player holds open for as long as it shows the session,
   * the id in `mediaPlaybackPath()`, paused or not, until it closes. It sends one event when it opens, then only keep-alive
   * comments. When the session's last connection drops, the server takes
   * the player for gone: the session leaves `stats.live` and frees its
   * place in the account's streams `graceSeconds` later, without waiting
   * for its reports to stop, unless a connection for it opens again. A
   * report or a stream while none is open gives it `graceSeconds` more
   * from then. The server ends the stream every few minutes; open a new
   * one at once. When it drops, open one again within `graceSeconds`. A
   * player that never keeps one open still plays: its reports keep the
   * session going as they did, so send one when the connection fails.
   * Opening one creates no session, and another user's id changes nothing.
   * Nor does one for a session that dropped out while the account's other
   * devices take every one of its streams: it opens all the same, and the
   * session's next report is refused, as `report` says.
   *
   * A stream has to be a GET, and this one writes: whether the player is
   * there. A link from another site can open one only for a session id
   * it knows, a UUID the player made, and all it does is keep that
   * session of the person's own counting for as long as the page stays
   * open.
   */
  presence: get("/playback/sessions/{sessionId}/presence", "media.play")
    .input(t.object({ sessionId: t.uuid() }))
    .output(eventIterator(PlaybackPresence)),
  pickTracks: put("/media/{itemId}/tracks", "media.play")
    .input(
      t.object({
        itemId: t.uuid(),
        /** An `AudioTrack.index`. */
        audio: t.number().int().nonnegative().optional(),
        subtitle: SubtitlePick.optional(),
      }),
    )
    .output(t.void()),
  /**
   * Mark a file watched or unwatched by hand, with its other versions:
   * the other copies of its episode, or of its movie. An extra is marked
   * alone. Marking it watched counts in statistics as one play at
   * `watchedAt`, now if left out, of the runtime from the resume point
   * on, unless a version is watched already. Unwatched takes back the
   * plays marking added to any version; what the player recorded stays.
   */
  setWatched: put("/media/{itemId}/watched", "watchState.update")
    .input(
      t.object({
        itemId: t.uuid(),
        watched: t.boolean(),
        watchedAt: WatchedAt.optional(),
      }),
    )
    .output(t.void()),
  /**
   * Mark every file of a title watched or unwatched but its extras, as
   * `setWatched` does one. Each item counts as one play, on the version
   * the user played last, else the first. `season` narrows to one season
   * as in `titles.items`; null picks the files without one.
   */
  setTitleWatched: put("/titles/{titleId}/watched", "watchState.update")
    .input(
      t.object({
        titleId: t.uuid(),
        season: t.number().int().min(0).nullable().optional(),
        watched: t.boolean(),
        watchedAt: WatchedAt.optional(),
      }),
    )
    .output(t.void()),
})

export const homeContract = oc.tag("Home").router({
  /**
   * Files the user started and didn't finish, most recent first. The
   * default is Home's row.
   */
  continueWatching: get("/home/continue-watching", "watchState.read")
    .input(t.object({ limit: t.number().int().min(1).max(50).$default(20) }))
    .output(t.array(MediaItem)),
  /**
   * For each show the user is watching, as Jellyfin's Next Up: the first
   * episode they haven't watched after the furthest one they have, by
   * season and then episode. Specials don't count as the furthest, unless
   * they're all the user watched of the show. Shows come by when the user
   * last played any of their files, most recent first, and only those
   * played within the account's `nextUpDays`. A show whose next episode is
   * started is left to Continue Watching. The default is Home's row.
   */
  nextUp: get("/home/next-up", "watchState.read")
    .input(t.object({ limit: t.number().int().min(1).max(50).$default(20) }))
    .output(t.array(NextUpEntry)),
  /**
   * Titles for the banner across every library: the newest, alternating
   * with well-rated ones picked at random. Leaves out titles the user
   * started, except a show whose next episode arrived after they last
   * watched it.
   */
  featured: get("/home/featured", "title.read")
    .input(t.object({ limit: t.number().int().min(1).max(12).$default(6) }))
    .output(t.array(FeaturedTitle)),
})

export const favoritesContract = oc.tag("Favorites").router({
  /** Mark a title as a favorite or not. Either is fine to repeat. */
  set: put("/titles/{titleId}/favorite", "favorite.update")
    .input(t.object({ titleId: t.uuid(), favorite: t.boolean() }))
    .output(t.void()),
  /**
   * Mark a season of a show as a favorite or not. Either is fine to
   * repeat. The season is in the body, as a number; the files without a
   * season number aren't a season to mark.
   */
  setSeason: put("/titles/{titleId}/season-favorite", "favorite.update")
    .input(
      t.object({
        titleId: t.uuid(),
        season: t.number().int().min(0),
        favorite: t.boolean(),
      }),
    )
    .output(t.void()),
  /**
   * Mark a file, such as an episode, as a favorite or not. Either is fine
   * to repeat. Mark a movie through its title with `set`.
   */
  setItem: put("/media/{itemId}/favorite", "favorite.update")
    .input(t.object({ itemId: t.uuid(), favorite: t.boolean() }))
    .output(t.void()),
})

/**
 * Everyone on the server can see each other's profiles. What a profile
 * shows beyond the name and picture is up to its owner, see
 * `ProfileSharing`.
 */
export const profilesContract = oc.tag("Profiles").router({
  get: get("/profiles/{username}", "profile.read")
    .input(t.object({ username: ProfileName }))
    .output(Profile),
  /** Null when the owner doesn't share statistics. */
  stats: get("/profiles/{username}/stats", "profile.read")
    .input(StatsInput.extend({ username: ProfileName }))
    .output(WatchStats.nullable()),
  /**
   * The latest file of each title the owner played, newest first, as the
   * profile's `recent` lists a dozen of. Null when the owner doesn't share
   * statistics.
   */
  recent: get("/profiles/{username}/recent", "profile.read")
    .input(
      t.object({
        username: ProfileName,
        limit: t.number().int().min(1).max(200).$default(60),
      }),
    )
    .output(t.array(WatchedEntry).nullable()),
  /**
   * The owner's favorites by kind, each newest first, up to `limit` of
   * each, as the profile's `favorites` mixes the latest of. Null when the
   * owner doesn't share favorites.
   */
  favorites: get("/profiles/{username}/favorites", "profile.read")
    .input(
      t.object({
        username: ProfileName,
        limit: t.number().int().min(1).max(200).$default(100),
      }),
    )
    .output(Favorites.nullable()),
})

/** What everyone watched, how the server played it, and the libraries. */
export const statsContract = oc.tag("Statistics").router({
  /** Everyone's watching and how it played. Admins only. */
  server: get("/stats", "serverStats.read")
    .input(StatsInput)
    .output(ServerStats),
  /**
   * Who is watching right now, as a stream: the current state first, then
   * again whenever it changes. Over REST it's server-sent events. The
   * server ends the stream every few minutes; reconnect to keep following.
   * Admins only.
   */
  live: get("/stats/live", "serverStats.read").output(
    eventIterator(LiveActivity),
  ),
  /** What the libraries hold, and how they grew over the range. */
  library: get("/stats/library", "stats.read")
    .input(StatsInput)
    .output(LibraryStats),
  /** People who share their statistics, ranked, and the signed-in user. */
  leaderboard: get("/stats/leaderboard", "stats.read")
    .input(StatsInput)
    .output(Leaderboard),
})
