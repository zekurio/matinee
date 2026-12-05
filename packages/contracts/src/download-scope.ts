import { DownloadVideoPreset } from "./download-presets"
import { DownloadWishes } from "./download-resolve"
import { PlaybackDevice } from "./playback-start"
import { t } from "./schema"
import { MediaItem } from "./titles"

/** A show's files to download a season or the whole show from. */
export const DownloadScopeInput = t.object({
  /** The show. */
  id: t.uuid(),
  device: PlaybackDevice,
  /** Applied to every file. `preset` is ignored: each option sets its own. */
  wishes: DownloadWishes,
})
export type DownloadScopeInput = t.infer<typeof DownloadScopeInput>

export const DOWNLOAD_SCOPE_KINDS = ["device", "preset", "original"] as const
export const DownloadScopeKind = t.enum(DOWNLOAD_SCOPE_KINDS)
export type DownloadScopeKind = t.infer<typeof DownloadScopeKind>

export const DownloadScopeOption = t.object({
  /**
   * `device`: the server picks per file. `preset`: every file fits one
   * size and rate, and one already within both keeps its video. `original`:
   * each file as it is.
   */
  kind: DownloadScopeKind,
  /** The size and rate of a `preset` option; null otherwise. Send it as `wishes.preset` to `downloads.resolve`. */
  preset: DownloadVideoPreset.nullable(),
})
export type DownloadScopeOption = t.infer<typeof DownloadScopeOption>

export const DownloadScopeFile = t.object({
  item: MediaItem,
  /** The profile finished this episode, in this version or another. */
  watched: t.boolean(),
  /** False until the background probe has read the file. It still downloads; the server sizes it when its turn comes. */
  probed: t.boolean(),
  /** False only when the server knows this device can't play the file as it is. */
  originalPlays: t.boolean(),
  /** About how many bytes each of `options` comes to, in their order. Null where this file can't be made that way, or isn't probed yet. */
  bytes: t.array(t.number().int().int64().nullable()),
})
export type DownloadScopeFile = t.infer<typeof DownloadScopeFile>

export const DownloadScopeSeason = t.object({
  /** 0 for specials, null for files without a season. */
  number: t.number().int().min(0).nullable(),
  /** Specials this profile hides from its lists: offered, but not part of the whole show. */
  hidden: t.boolean(),
  /** One file per episode, in the order they play. */
  files: t.array(DownloadScopeFile),
})
export type DownloadScopeSeason = t.infer<typeof DownloadScopeSeason>

/** A show's seasons with one version of each episode, and how big each way to download them comes to. */
export const DownloadScope = t.object({
  options: t.array(DownloadScopeOption),
  seasons: t.array(DownloadScopeSeason),
})
export type DownloadScope = t.infer<typeof DownloadScope>
