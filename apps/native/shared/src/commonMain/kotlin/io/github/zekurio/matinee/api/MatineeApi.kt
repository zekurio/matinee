package io.github.zekurio.matinee.api

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

class MatineeApi(private val transport: ApiTransport) : ContractApi(transport) {
    val paths: Paths get() = transport.paths

    suspend fun titleItems(id: String, season: Int? = null): List<MediaItem> =
        titles.items(id = id, season = season?.let { Explicit(it) })

    suspend fun looseItems(id: String): List<MediaItem> =
        titles.items(id = id, season = Explicit(null))

    fun trickplayUntilSettled(itemId: String): Flow<TrickplayStatus> = flow {
        while (true) {
            var last: TrickplayStatus? = null
            media.trickplay(itemId).collect { status ->
                last = status
                emit(status)
            }
            if (last !is TrickplayStatusPending) return@flow
        }
    }
}

data class ImageTarget(
    val titleId: String,
    val season: Int? = null,
    val episode: Int? = null,
) {
    val slots: List<String>
        get() = when {
            episode != null && season != null -> listOf(ImageSlot.still)
            season != null -> listOf(ImageSlot.poster)
            else -> listOf(ImageSlot.poster, ImageSlot.backdrop, ImageSlot.logo)
        }
}

val TitleSummary.isShow: Boolean get() = kind == TitleKind.show
val Title.isShow: Boolean get() = kind == TitleKind.show

val User.displayNameOrUsername: String
    get() = displayName?.trim()?.takeIf { it.isNotEmpty() } ?: username

val User.isAdmin: Boolean
    get() = permissions.contains(Permission.allValue)

val ProfileUser.displayNameOrUsername: String
    get() = displayName?.trim()?.takeIf { it.isNotEmpty() } ?: username

val AdminUser.displayNameOrUsername: String
    get() = displayName?.trim()?.takeIf { it.isNotEmpty() } ?: username

const val MAX_IMAGE_BYTES: Int = 25 * 1024 * 1024
const val MAX_AVATAR_BYTES: Int = 10 * 1024 * 1024
val IMAGE_MIME_TYPES: Set<String> = setOf("image/jpeg", "image/png", "image/webp")
const val ORIGINAL_LANGUAGE: String = "original"
const val DEFAULT_SKIP_SECONDS: Int = 10

const val PLAYBACK_ERROR_UNPLAYABLE: String = "UNPLAYABLE"
const val PLAYBACK_ERROR_RESTRICTED: String = "PLAYBACK_RESTRICTED"
const val PLAYBACK_ERROR_TOO_MANY_STREAMS: String = "TOO_MANY_STREAMS"

val DEFAULT_PLAYBACK_PREFERENCES = PlaybackPreferences(
    audioLanguage = null,
    subtitleMode = SubtitleMode.default,
    subtitleLanguage = null,
    rememberSubtitles = true,
    rememberAudio = true,
    skipBackSeconds = DEFAULT_SKIP_SECONDS,
    skipForwardSeconds = DEFAULT_SKIP_SECONDS,
)
