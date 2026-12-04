import {
  DEFAULT_PLAYBACK_PREFERENCES,
  PlaybackPreferences,
  type SubtitlePick,
  type TrackPicks,
} from "@matinee/contracts"
import {
  type MediaItemRow,
  mediaItem,
  type ProfileRow,
  trackPick,
} from "@matinee/db"
import { and, eq, or } from "drizzle-orm"

import { db } from "../db"
import { listAudio } from "./playback"
import {
  matchSeriesAudioTrack,
  matchSeriesSubtitleTrack,
} from "./playback-tracks"
import { listSubtitles } from "./subtitles"

/*
 * Track picks the way Jellyfin remembers them: a file plays again with the
 * tracks the viewer picked in it, and a file they never picked in, like
 * the next episode, gets the track most like their latest pick in another
 * file of the same title. The preferences' languages decide the rest.
 */

/** Who picks: the viewing profile whose picks and preferences count. */
export type Picker = {
  profile: Pick<ProfileRow, "id" | "playbackPreferences">
}

/** The profile's playback preferences, or the defaults when it never set any. */
export function preferencesOf(picker: Picker): PlaybackPreferences {
  return (
    PlaybackPreferences.safeParse(picker.profile.playbackPreferences).data ??
    DEFAULT_PLAYBACK_PREFERENCES
  )
}

/** A file's picks, with the file. */
type Picks = typeof trackPick.$inferSelect & { item: MediaItemRow }

/** The picks with a kind of pick made last, in a file other than `itemId`. */
function latestElsewhere(
  rows: readonly Picks[],
  itemId: string,
  pickedAt: (row: Picks) => Date | null,
): Picks | undefined {
  let latest: Picks | undefined
  for (const row of rows) {
    const at = pickedAt(row)
    if (row.mediaItemId === itemId || !at) continue
    const latestAt = latest && pickedAt(latest)
    if (!latestAt || at > latestAt) latest = row
  }
  return latest
}

/** The audio track in `item` most like the one picked in `from`. */
async function matchAudio(
  from: MediaItemRow,
  index: number,
  item: MediaItemRow,
): Promise<number | null> {
  const [before, now] = await Promise.all([listAudio(from), listAudio(item)])
  return matchSeriesAudioTrack(before, index, now)?.index ?? null
}

/**
 * The subtitle pick in `item` most like the one picked in `from`. Off
 * stays off. Matched by `(language, forced, sdh)` across episodes.
 */
async function matchSubtitle(
  from: MediaItemRow,
  trackId: string | null,
  item: MediaItemRow,
): Promise<SubtitlePick | null> {
  if (trackId === null) return { trackId: null }
  const [before, now] = await Promise.all([
    listSubtitles(from),
    listSubtitles(item),
  ])
  return matchSeriesSubtitleTrack(before.tracks, trackId, now.tracks)
}

/** The tracks `item` starts with from `user`'s picks. See `TrackPicks`. */
export async function rememberedTracks(
  user: Picker,
  item: MediaItemRow,
): Promise<TrackPicks> {
  const preferences = preferencesOf(user)
  const none: TrackPicks = { audio: null, subtitle: null }
  if (!preferences.rememberAudio && !preferences.rememberSubtitles) {
    return none
  }
  // ACCESS: Track picks are limited to the visible item or other files of its title.
  const rows = await db
    .select({ pick: trackPick, item: mediaItem })
    .from(trackPick)
    .innerJoin(mediaItem, eq(mediaItem.id, trackPick.mediaItemId))
    .where(
      and(
        eq(trackPick.profileId, user.profile.id),
        item.titleId
          ? or(
              eq(trackPick.mediaItemId, item.id),
              eq(mediaItem.titleId, item.titleId),
            )
          : eq(trackPick.mediaItemId, item.id),
      ),
    )
  const picks = rows.map((row) => ({ ...row.pick, item: row.item }))
  const own = picks.find((row) => row.mediaItemId === item.id)

  let audio: number | null = null
  if (preferences.rememberAudio) {
    if (own?.audioPickedAt && own.audioStreamIndex !== null) {
      audio = own.audioStreamIndex
    } else {
      const other = latestElsewhere(picks, item.id, (row) => row.audioPickedAt)
      if (other && other.audioStreamIndex !== null) {
        audio = await matchAudio(other.item, other.audioStreamIndex, item)
      }
    }
  }

  let subtitle: SubtitlePick | null = null
  if (preferences.rememberSubtitles) {
    if (own?.subtitlePickedAt) {
      subtitle = { trackId: own.subtitleTrackId }
    } else {
      const other = latestElsewhere(
        picks,
        item.id,
        (row) => row.subtitlePickedAt,
      )
      if (other) {
        subtitle = await matchSubtitle(other.item, other.subtitleTrackId, item)
      }
    }
  }
  return { audio, subtitle }
}

/**
 * Keep the tracks `user` picked in `item`'s player, the kinds their
 * preferences remember. Left out means not picked.
 */
export async function savePick(
  user: Picker,
  item: MediaItemRow,
  pick: { audio?: number; subtitle?: SubtitlePick },
): Promise<void> {
  const preferences = preferencesOf(user)
  const now = new Date()
  const audio =
    preferences.rememberAudio && pick.audio !== undefined
      ? { audioStreamIndex: pick.audio, audioPickedAt: now }
      : null
  const subtitle =
    preferences.rememberSubtitles && pick.subtitle !== undefined
      ? { subtitleTrackId: pick.subtitle.trackId, subtitlePickedAt: now }
      : null
  if (!audio && !subtitle) return
  const set = { ...audio, ...subtitle }
  await db
    .insert(trackPick)
    .values({ profileId: user.profile.id, mediaItemId: item.id, ...set })
    .onConflictDoUpdate({
      target: [trackPick.profileId, trackPick.mediaItemId],
      set,
    })
}
