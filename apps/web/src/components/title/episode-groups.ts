import type { MediaItem } from "@matinee/contracts"

/**
 * One logical episode with all of its file versions. Files sharing
 * `(seasonNumber, episodeNumber)` with `role === "main"` collapse into
 * one group; unnumbered files and extras stay separate, matching
 * `episodeOf` on the server.
 */
export type EpisodeGroup = {
  key: string
  /** The active version: preferred, in progress, watched, or first. */
  primary: MediaItem
  /** Every file of this episode, in server order. */
  versions: MediaItem[]
  /** Whether any version of the episode is marked watched. */
  watched: boolean
}

export function episodeGroupKey(item: MediaItem): string {
  if (
    item.role === "main" &&
    item.seasonNumber !== null &&
    item.episodeNumber !== null
  ) {
    const base = `${item.seasonNumber}x${item.episodeNumber}`
    return item.partNumber !== null ? `${base}#p${item.partNumber}` : base
  }
  return `file:${item.id}`
}

function latestByProgress(items: readonly MediaItem[]): MediaItem | undefined {
  let latest: MediaItem | undefined
  for (const item of items) {
    if (!item.progress) continue
    if (
      !latest?.progress ||
      item.progress.updatedAt.getTime() > latest.progress.updatedAt.getTime()
    ) {
      latest = item
    }
  }
  return latest
}

/**
 * Collapse multi-version episode files into one entry per episode,
 * picking the active/resumable, completed, or primary version to show.
 */
export function groupEpisodes(
  items: readonly MediaItem[],
  preferredId?: string | null,
): EpisodeGroup[] {
  const byKey = new Map<string, MediaItem[]>()
  for (const item of items) {
    const key = episodeGroupKey(item)
    const list = byKey.get(key)
    if (list) list.push(item)
    else byKey.set(key, [item])
  }
  const groups: EpisodeGroup[] = []
  for (const [key, versions] of byKey) {
    const first = versions[0]
    if (!first) continue
    const preferred = preferredId
      ? versions.find((entry) => entry.id === preferredId)
      : undefined
    const resuming = latestByProgress(
      versions.filter((entry) => entry.progress && !entry.progress.completed),
    )
    const completed = latestByProgress(
      versions.filter((entry) => entry.progress?.completed),
    )
    groups.push({
      key,
      primary: preferred ?? resuming ?? completed ?? first,
      versions,
      watched: completed !== undefined,
    })
  }
  return groups
}
