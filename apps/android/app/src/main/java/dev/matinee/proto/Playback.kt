package dev.matinee.proto

import android.content.Context
import android.net.Uri
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import dev.matinee.core.EpisodeInfo
import dev.matinee.core.LocalMediaSource
import dev.matinee.core.MediaItem
import dev.matinee.core.Segment
import dev.matinee.core.TitleSummary
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

/** A finished download, for :core's player: the file on the phone, no server needed to play it. */
@UnstableApi
class DownloadSource(private val entry: DownloadEntry) : LocalMediaSource {
    override val item: MediaItem = MediaItem(
        id = entry.itemId,
        title = TitleSummary(id = entry.titleId, kind = if (entry.subtitle != null) "show" else "movie", name = entry.name),
        // The numbers too, so the player names an offline episode as it does a streamed one.
        seasonNumber = entry.season,
        episodeNumber = entry.episode,
        // Only a name of its own: the code alone would show twice in the player's heading.
        episode = entry.episodeOwnName?.let { EpisodeInfo(name = it) },
        durationSeconds = entry.durationSeconds,
        partNumber = entry.partNumber,
    )

    override val segments: List<Segment> = entry.segments

    override fun previous(): LocalMediaSource? = DownloadStore.neighbour(entry, -1)?.let(::DownloadSource)

    override fun next(): LocalMediaSource? = DownloadStore.neighbour(entry, +1)?.let(::DownloadSource)

    override val uri: Uri = Uri.fromFile(File(entry.path))

    override val requiresMedia3: Boolean = entry.kind != "original"

    /** An original plays as it is. A version made for this phone is init.mp4 and its segments, one after another. */
    override suspend fun prepare(context: Context): MediaSource? {
        if (entry.kind == "original") return null
        val file = File(entry.path)
        withContext(Dispatchers.IO) { runCatching { clampNegativeDecodeTimes(file) } }
        return ProgressiveMediaSource.Factory(
            DefaultDataSource.Factory(context),
            IndexedFragmentsExtractor.factory(file),
        ).createMediaSource(androidx.media3.common.MediaItem.fromUri(uri))
    }
}
