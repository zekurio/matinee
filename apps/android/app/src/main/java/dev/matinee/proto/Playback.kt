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
        episode = entry.subtitle?.let { EpisodeInfo(name = it) },
        durationSeconds = entry.durationSeconds,
    )

    override val uri: Uri = Uri.fromFile(File(entry.path))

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
