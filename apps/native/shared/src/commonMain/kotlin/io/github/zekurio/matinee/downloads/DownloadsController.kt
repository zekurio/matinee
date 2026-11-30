package io.github.zekurio.matinee.downloads

import io.github.zekurio.matinee.core.originKey
import io.github.zekurio.matinee.platform.DownloadsPlatform
import io.github.zekurio.matinee.platform.KeyValueStore
import io.github.zekurio.matinee.platform.NativeDownloadEntry
import io.github.zekurio.matinee.platform.NativeDownloadRequest
import io.github.zekurio.matinee.platform.NativeDownloadState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class DecodedDownload(
    val entry: NativeDownloadEntry,
    val meta: DownloadMeta?,
) {
    val isDone: Boolean get() = entry.state == NativeDownloadState.DONE
    val isComing: Boolean get() = !isDone
    val filePath: String get() = entry.file
}

class DownloadsController(
    val platform: DownloadsPlatform,
    private val prefs: KeyValueStore,
    val pendingProgress: PendingProgressStore,
) {
    private val _settings = MutableStateFlow(loadSettings())
    val settings: StateFlow<DownloadSettings> = _settings.asStateFlow()

    val entries: StateFlow<List<NativeDownloadEntry>> get() = platform.entries

    fun entriesForServer(origin: String?): List<DecodedDownload> {
        val key = origin?.let(::originKey) ?: return emptyList()
        return entries.value
            .filter { originKey(it.server) == key }
            .map { DecodedDownload(it, DownloadMeta.decode(it.meta)) }
    }

    fun finishedForServer(origin: String?): Map<String, DecodedDownload> =
        entriesForServer(origin)
            .filter { it.isDone }
            .associateBy { it.entry.id }

    fun hasAnyForServer(origin: String?): Boolean = entriesForServer(origin).isNotEmpty()

    fun finishedEntry(origin: String?, itemId: String): DecodedDownload? =
        finishedForServer(origin)[itemId]

    fun enqueue(request: NativeDownloadRequest) = platform.enqueue(request)
    fun pause(id: String) = platform.pause(id)
    fun resume(id: String) = platform.resume(id)
    fun remove(id: String) = platform.remove(id)
    fun forgetServer(origin: String) = platform.forgetServer(originKey(origin))
    fun freeBytes(): Long = platform.freeBytes()
    suspend fun askToNotify(): Boolean = platform.askToNotify()

    fun setUnmeteredOnly(on: Boolean) {
        prefs.putBoolean(KEY_UNMETERED, on)
        platform.setUnmeteredOnly(on)
        _settings.value = _settings.value.copy(unmeteredOnly = on)
    }

    fun setDefaultVersion(version: String) {
        prefs.putString(KEY_VERSION, version)
        _settings.value = _settings.value.copy(defaultVersion = version)
    }

    fun setSubtitles(mode: DownloadSubtitleMode) {
        prefs.putString(KEY_SUBTITLES, mode.id)
        _settings.value = _settings.value.copy(subtitles = mode)
    }

    fun setVideoCodec(codec: String?) {
        prefs.putString(KEY_CODEC, codec)
        _settings.value = _settings.value.copy(videoCodec = codec)
    }

    fun saveHomeSnapshot(origin: String, snapshot: HomeSnapshot) {
        prefs.putString("$KEY_HOME_PREFIX${originKey(origin)}", snapshot.encode())
    }

    fun loadHomeSnapshot(origin: String): HomeSnapshot =
        HomeSnapshot.decode(prefs.getString("$KEY_HOME_PREFIX${originKey(origin)}"))

    private fun loadSettings(): DownloadSettings = DownloadSettings(
        unmeteredOnly = prefs.getBoolean(KEY_UNMETERED, true),
        defaultVersion = prefs.getString(KEY_VERSION) ?: "device",
        subtitles = DownloadSubtitleMode.fromId(prefs.getString(KEY_SUBTITLES)),
        videoCodec = prefs.getString(KEY_CODEC),
    )

    companion object {
        private const val KEY_UNMETERED = "matinee.dl.unmetered"
        private const val KEY_VERSION = "matinee.dl.version"
        private const val KEY_SUBTITLES = "matinee.dl.subtitles"
        private const val KEY_CODEC = "matinee.dl.codec"
        private const val KEY_HOME_PREFIX = "matinee.home_snapshot."
    }
}
