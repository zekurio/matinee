package io.github.zekurio.matinee.downloads

import io.github.zekurio.matinee.api.AudioTrack
import io.github.zekurio.matinee.api.DownloadOffline
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.SubtitleTrack
import io.github.zekurio.matinee.api.apiJson
import io.github.zekurio.matinee.api.readList
import io.github.zekurio.matinee.api.readNullable
import io.github.zekurio.matinee.api.readNullableString
import io.github.zekurio.matinee.api.readString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

/**
 * Stored JSON metadata accompanying each downloaded entry (`NativeDownloadEntry.meta`).
 */
data class DownloadMeta(
    val item: MediaItem,
    val audioTracks: List<AudioTrack> = emptyList(),
    val subtitleTracks: List<SubtitleTrack> = emptyList(),
    val offline: DownloadOffline? = null,
    val preset: String? = null,
    val codec: String? = null,
) {
    fun toJson(): JsonObject = buildJsonObject {
        put("item", item.toJson())
        put("audioTracks", JsonArray(audioTracks.map { it.toJson() }))
        put("subtitleTracks", JsonArray(subtitleTracks.map { it.toJson() }))
        put("offline", offline?.toJson() ?: JsonNull)
        if (preset != null) put("preset", JsonPrimitive(preset))
        if (codec != null) put("codec", JsonPrimitive(codec))
    }

    fun encode(): String = apiJson.encodeToString(JsonObject.serializer(), toJson())

    companion object {
        fun decode(raw: String): DownloadMeta? = runCatching {
            val obj = apiJson.parseToJsonElement(raw) as? JsonObject ?: return null
            DownloadMeta(
                item = MediaItem.fromJson(obj["item"]),
                audioTracks = obj["audioTracks"]?.let { readList(it, AudioTrack::fromJson) }.orEmpty(),
                subtitleTracks = obj["subtitleTracks"]?.let { readList(it, SubtitleTrack::fromJson) }.orEmpty(),
                offline = readNullable(obj["offline"], DownloadOffline::fromJson),
                preset = readNullableString(obj["preset"]),
                codec = readNullableString(obj["codec"]),
            )
        }.getOrNull()
    }
}

enum class DownloadSubtitleMode(val id: String) {
    USED("used"),
    ALL("all"),
    NONE("none"),
    ;

    companion object {
        fun fromId(id: String?): DownloadSubtitleMode = entries.firstOrNull { it.id == id } ?: USED
    }
}

data class DownloadSettings(
    val unmeteredOnly: Boolean = true,
    val defaultVersion: String = "device",
    val subtitles: DownloadSubtitleMode = DownloadSubtitleMode.USED,
    val videoCodec: String? = null,
)

data class HomeSnapshot(
    val continueWatchingIds: List<String> = emptyList(),
    val nextUpIds: List<String> = emptyList(),
) {
    fun encode(): String = apiJson.encodeToString(
        JsonObject.serializer(),
        buildJsonObject {
            put("cw", JsonArray(continueWatchingIds.map(::JsonPrimitive)))
            put("next", JsonArray(nextUpIds.map(::JsonPrimitive)))
        },
    )

    companion object {
        fun decode(raw: String?): HomeSnapshot {
            if (raw.isNullOrBlank()) return HomeSnapshot()
            return runCatching {
                val obj = apiJson.parseToJsonElement(raw) as? JsonObject ?: return HomeSnapshot()
                HomeSnapshot(
                    continueWatchingIds = obj["cw"]?.let { readList(it, ::readString) }.orEmpty(),
                    nextUpIds = obj["next"]?.let { readList(it, ::readString) }.orEmpty(),
                )
            }.getOrDefault(HomeSnapshot())
        }
    }
}
