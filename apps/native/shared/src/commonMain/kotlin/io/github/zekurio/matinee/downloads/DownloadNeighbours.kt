package io.github.zekurio.matinee.downloads

import io.github.zekurio.matinee.api.MediaItem

data class DownloadNeighbours(
    val previous: MediaItem? = null,
    val next: MediaItem? = null,
)

/**
 * Finds the nearest downloaded previous and next episodes of the same show.
 * Uses the server-supplied episode order in [DownloadMeta.offline] when present,
 * falling back to season/episode number ordering for legacy downloads.
 */
fun resolveDownloadNeighbours(
    currentId: String,
    currentMeta: DownloadMeta,
    finishedById: Map<String, DownloadMeta>,
): DownloadNeighbours {
    val orderedIds = currentMeta.offline?.episodes.orEmpty()
    if (orderedIds.isNotEmpty()) {
        val index = orderedIds.indexOf(currentId)
        if (index >= 0) {
            val prev = (index - 1 downTo 0).firstNotNullOfOrNull { finishedById[orderedIds[it]]?.item }
            val next = (index + 1 until orderedIds.size).firstNotNullOfOrNull { finishedById[orderedIds[it]]?.item }
            return DownloadNeighbours(previous = prev, next = next)
        }
    }

    val titleId = currentMeta.item.title?.id ?: return DownloadNeighbours()
    val siblings = finishedById.values
        .map { it.item }
        .filter { it.title?.id == titleId && it.seasonNumber != null && it.episodeNumber != null }
        .sortedWith(compareBy<MediaItem> { it.seasonNumber ?: Int.MAX_VALUE }.thenBy { it.episodeNumber ?: Int.MAX_VALUE })
    val idx = siblings.indexOfFirst { it.id == currentId }
    if (idx < 0) return DownloadNeighbours()
    return DownloadNeighbours(
        previous = siblings.getOrNull(idx - 1),
        next = siblings.getOrNull(idx + 1),
    )
}
