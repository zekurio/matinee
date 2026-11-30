package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.ArtworkSize
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.NextUpEntry
import io.github.zekurio.matinee.l10n.AppStrings
import io.github.zekurio.matinee.platform.WatchNextKind
import io.github.zekurio.matinee.platform.WatchNextPlatform
import io.github.zekurio.matinee.platform.WatchNextProgram
import io.github.zekurio.matinee.platform.sha256Hex
import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.statement.readRawBytes
import io.ktor.http.HttpHeaders
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlin.math.roundToLong

fun watchNextIdentity(origin: String?, userId: String?): String? {
    if (origin.isNullOrBlank() || userId.isNullOrBlank()) return null
    return sha256Hex("${originKey(origin)}\n$userId")
}

fun buildWatchNextPrograms(
    continueWatching: List<MediaItem>,
    nextUp: List<NextUpEntry>,
    strings: AppStrings,
): List<WatchNextProgram> {
    val seen = LinkedHashSet<String>()
    val result = mutableListOf<WatchNextProgram>()

    fun artworkOf(item: MediaItem): Pair<String?, Boolean> {
        item.episode?.still?.id?.let { return it to false }
        item.title?.images?.backdrop?.id?.let { return it to false }
        item.title?.images?.poster?.id?.let { return it to true }
        return null to false
    }

    for (item in continueWatching) {
        if (!seen.add(item.id)) continue
        val names = itemNames(item, strings)
        val (artId, isPoster) = artworkOf(item)
        val isEpisode = item.episode != null || item.seasonNumber != null
        result.add(
            WatchNextProgram(
                itemId = item.id,
                kind = WatchNextKind.RESUME,
                title = names.showName,
                episode = isEpisode,
                poster = isPoster,
                episodeTitle = if (isEpisode) names.title else null,
                description = item.episode?.overview ?: item.title?.overview,
                seasonNumber = item.seasonNumber,
                episodeNumber = item.episodeNumber,
                artworkId = artId,
                durationMillis = item.durationSeconds?.let { (it * 1000.0).roundToLong() },
                positionMillis = item.progress?.positionSeconds?.let { (it * 1000.0).roundToLong() },
                engagementMillis = parseIsoInstantMillis(item.progress?.updatedAt),
            ),
        )
    }

    for (entry in nextUp) {
        val item = entry.item
        if (!seen.add(item.id)) continue
        val names = itemNames(item, strings)
        val (artId, isPoster) = artworkOf(item)
        val isEpisode = item.episode != null || item.seasonNumber != null
        result.add(
            WatchNextProgram(
                itemId = item.id,
                kind = WatchNextKind.NEXT,
                title = names.showName,
                episode = isEpisode,
                poster = isPoster,
                episodeTitle = if (isEpisode) names.title else null,
                description = item.episode?.overview ?: item.title?.overview,
                seasonNumber = item.seasonNumber,
                episodeNumber = item.episodeNumber,
                artworkId = artId,
                durationMillis = item.durationSeconds?.let { (it * 1000.0).roundToLong() },
                positionMillis = null,
                engagementMillis = parseIsoInstantMillis(entry.lastWatchedAt),
            ),
        )
    }

    return result
}

class WatchNextCoordinator(
    private val platform: WatchNextPlatform,
    private val httpClient: HttpClient,
    private val session: SessionController,
    private val stringsProvider: () -> AppStrings,
    private val scope: CoroutineScope,
) {
    private var running = false
    private var again = false

    fun requestSync() {
        if (!platform.supported) return
        if (running) {
            again = true
            return
        }
        running = true
        scope.launch {
            try {
                do {
                    again = false
                    runCatching { syncOnce() }
                } while (again)
            } finally {
                running = false
            }
        }
    }

    private suspend fun syncOnce() {
        val st = session.state.value
        val auth = st.auth
        val identity = watchNextIdentity(st.activeOrigin, st.currentUser?.id ?: st.lastUser?.id)
        platform.setIdentity(identity)
        if (identity == null || auth !is AuthState.SignedIn) return
        val api: MatineeApi = st.api ?: return
        val version = st.version

        val cw = api.home.continueWatching(limit = 12)
        val next = api.home.nextUp(limit = 12)
        val programs = buildWatchNextPrograms(cw, next, stringsProvider())

        val artIds = programs.mapNotNull { it.artworkId }.distinct()
        if (artIds.isNotEmpty()) {
            val missing = platform.missingArtwork(identity, artIds)
            for (artId in missing) {
                if (session.state.value.version != version) return
                runCatching {
                    val url = api.paths.artwork(artId, ArtworkSize.MEDIUM)
                    val headers = session.authHeadersFor(url)
                    val response = httpClient.get(url) {
                        for ((k, v) in headers) header(k, v)
                    }
                    if (response.status.value in 200..299) {
                        platform.saveArtwork(identity, artId, response.readRawBytes())
                    }
                }
            }
        }

        if (session.state.value.version != version) return
        platform.publish(identity, programs)
    }
}
