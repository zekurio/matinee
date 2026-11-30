package io.github.zekurio.matinee.player

import io.github.zekurio.matinee.platform.DeviceDiagnostics
import io.github.zekurio.matinee.platform.ErrorDiagnostics
import io.github.zekurio.matinee.platform.FormatDiagnostics
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.TrackKind
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class PlaybackAttemptRecord(
    val engine: PlayerEngineKind,
    val method: String,
    val hls: Boolean,
    val quality: String,
    val reason: String,
    val videoDecoder: String? = null,
    val audioDecoder: String? = null,
    val tracks: List<FormatDiagnostics> = emptyList(),
    val error: ErrorDiagnostics? = null,
)

data class PlaybackReportSnapshot(
    val device: DeviceDiagnostics? = null,
    val attempts: List<PlaybackAttemptRecord> = emptyList(),
    val status: String = "idle",
) {
    fun format(): String = buildString {
        appendLine("Matinee playback report v1")
        appendLine("privacy: titles, paths, urls, and raw error strings omitted")
        device?.let { d ->
            appendLine("device: ${d.manufacturer} ${d.model} (Android ${d.release}, SDK ${d.sdk}, abi=${d.abi ?: "?"}, tv=${d.tv})")
            appendLine("build: ${d.appBuild} (${d.buildType}), media3=${d.media3}, ffmpeg=${d.ffmpeg}")
        }
        appendLine("status: $status")
        for ((idx, attempt) in attempts.takeLast(MAX_ATTEMPTS).withIndex()) {
            appendLine("--- attempt ${idx + 1}: engine=${attempt.engine.id} method=${attempt.method} hls=${attempt.hls} quality=${attempt.quality} reason=${attempt.reason}")
            attempt.videoDecoder?.let { appendLine("  video_decoder: $it") }
            attempt.audioDecoder?.let { appendLine("  audio_decoder: $it") }
            for (t in attempt.tracks.take(MAX_TRACKS)) {
                appendLine(
                    "  track(${t.type.name.lowercase()}, sel=${t.selected}): mime=${t.mime ?: "?"} codecs=${t.codecs ?: "?"} " +
                        "${t.width ?: 0}x${t.height ?: 0} ch=${t.channels ?: 0} sr=${t.sampleRate ?: 0} support=${t.support ?: "?"}",
                )
            }
            attempt.error?.let { e ->
                appendLine(
                    "  error: code=${e.code} name=${e.name ?: "?"} type=${e.type ?: "?"} renderer=${e.renderer ?: "?"} " +
                        "http=${e.httpStatus ?: "-"} decoder=${e.decoder ?: "?"} causes=${e.causes.take(MAX_CAUSES).joinToString(",")}",
                )
            }
        }
    }

    companion object {
        const val MAX_ATTEMPTS: Int = 12
        const val MAX_TRACKS: Int = 4
        const val MAX_CAUSES: Int = 3
    }
}

class PlaybackReportStore {
    private val _snapshot = MutableStateFlow(PlaybackReportSnapshot())
    val snapshot: StateFlow<PlaybackReportSnapshot> = _snapshot.asStateFlow()

    fun setDevice(device: DeviceDiagnostics) {
        _snapshot.value = _snapshot.value.copy(device = device)
    }

    fun recordAttempt(attempt: PlaybackAttemptRecord) {
        val next = (_snapshot.value.attempts + attempt).takeLast(PlaybackReportSnapshot.MAX_ATTEMPTS)
        _snapshot.value = _snapshot.value.copy(attempts = next, status = attempt.reason)
    }

    fun updateLastDecoder(kind: TrackKind?, decoder: String?) {
        val list = _snapshot.value.attempts
        if (list.isEmpty() || decoder == null) return
        val last = list.last()
        val updated = when (kind) {
            TrackKind.VIDEO -> last.copy(videoDecoder = decoder)
            TrackKind.AUDIO -> last.copy(audioDecoder = decoder)
            else -> last
        }
        _snapshot.value = _snapshot.value.copy(attempts = list.dropLast(1) + updated)
    }

    fun updateLastTracks(tracks: List<FormatDiagnostics>) {
        val list = _snapshot.value.attempts
        if (list.isEmpty()) return
        val updated = list.last().copy(tracks = tracks.take(PlaybackReportSnapshot.MAX_TRACKS))
        _snapshot.value = _snapshot.value.copy(attempts = list.dropLast(1) + updated)
    }

    fun updateLastError(error: ErrorDiagnostics) {
        val list = _snapshot.value.attempts
        if (list.isEmpty()) return
        val updated = list.last().copy(error = error)
        _snapshot.value = _snapshot.value.copy(attempts = list.dropLast(1) + updated, status = "error")
    }

    fun clear() {
        _snapshot.value = PlaybackReportSnapshot(device = _snapshot.value.device)
    }
}
