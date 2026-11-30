package io.github.zekurio.matinee.platform

import io.github.zekurio.matinee.api.ArtworkSize
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

enum class DevicePlatform(val wire: String) {
    ANDROID("android"),
    ANDROID_TV("androidtv"),
    IOS("ios"),
    TVOS("tvos"),
    JVM("jvm"),
    ;

    val isTv: Boolean get() = this == ANDROID_TV || this == TVOS
    val isApple: Boolean get() = this == IOS || this == TVOS
    val isAndroid: Boolean get() = this == ANDROID || this == ANDROID_TV
}

data class DeviceFacts(
    val platform: DevicePlatform,
    val name: String,
    val model: String,
    val osVersion: String,
    val appVersion: String,
    val timeZone: String,
    val isDebug: Boolean = false,
) {
    val isTv: Boolean get() = platform.isTv

    /** Sent to account.sessions.identify — never translated. */
    val clientName: String
        get() = when (platform) {
            DevicePlatform.ANDROID_TV -> "Matinee Android TV"
            DevicePlatform.IOS -> "Matinee iOS"
            DevicePlatform.TVOS -> "Matinee Apple TV"
            DevicePlatform.ANDROID -> "Matinee Android"
            DevicePlatform.JVM -> "Matinee"
        }

    val systemName: String
        get() = when (platform) {
            DevicePlatform.IOS -> if (model.startsWith("iPad")) "iPadOS" else "iOS"
            DevicePlatform.TVOS -> "tvOS"
            DevicePlatform.ANDROID, DevicePlatform.ANDROID_TV -> "Android"
            DevicePlatform.JVM -> "JVM"
        }

    val userAgent: String get() = "Matinee/$appVersion (${platform.wire} $osVersion; $model)"

    companion object {
        val fallback = DeviceFacts(
            platform = DevicePlatform.ANDROID,
            name = "Matinee",
            model = "unknown",
            osVersion = "unknown",
            appVersion = "0.0.0",
            timeZone = "UTC",
        )
    }
}

interface KeyValueStore {
    fun getString(key: String): String?
    fun putString(key: String, value: String?)
    fun getBoolean(key: String, default: Boolean = false): Boolean
    fun putBoolean(key: String, value: Boolean)
    fun remove(key: String)
    fun keysWithPrefix(prefix: String): Set<String>
}

class SecretStoreException(message: String, cause: Throwable? = null) : Exception(message, cause)

interface SecretStore {
    @Throws(SecretStoreException::class)
    fun read(key: String): String?

    @Throws(SecretStoreException::class)
    fun write(key: String, value: String?)
}

interface NetworkMonitor {
    val online: StateFlow<Boolean>
    fun currentOnline(): Boolean = online.value
}

interface LocalNetworkAccess {
    fun isMissing(): Boolean = false
    suspend fun request(): Boolean = true
    fun broadcastAddresses(): List<String> = emptyList()
}

interface BrowserAuth {
    /** Returns the full callback URI string (`matinee://auth/callback?...`) or null if user cancelled. */
    suspend fun authenticate(authorizeUrl: String, callbackScheme: String): String?
}

interface LinkOpener {
    fun openUrl(url: String): Boolean
}

interface DisplayController {
    fun refreshRates(): List<Double> = emptyList()
    fun preferRefreshRate(rate: Double?) {}
}

enum class DisplayNameKind { LANGUAGE, REGION }

data class PickedImage(
    val mimeType: String?,
    val bytes: ByteArray?,
)

enum class CameraAnswer { ALLOWED, DENIED, BLOCKED }

interface SystemTools {
    suspend fun pickImage(maxBytes: Int): PickedImage? = null
    suspend fun readLog(maxLines: Int): List<String> = emptyList()
    fun shareText(subject: String, text: String) {}
    fun copyToClipboard(text: String) {}
    fun displayNames(codes: List<String>, kind: DisplayNameKind, language: String): Map<String, String> =
        codes.associateWith { it }
    fun systemLanguageTag(): String = "en"
    fun hasCamera(): Boolean = false
    fun cameraAllowed(): Boolean = false
    suspend fun requestCamera(): CameraAnswer = CameraAnswer.DENIED
    suspend fun scanQrCode(): String? = null
    fun openAppSettings() {}
    fun hapticClick() {}
}

interface LanDiscoveryPlatform {
    fun probe(addresses: List<String>, port: Int, payload: ByteArray, timeoutMs: Long): Flow<ByteArray>
}

// --- Player Platform Contracts ---

enum class PlayerEngineKind(val id: String) {
    MPV("mpv"),
    MEDIA3("media3"),
    ;

    companion object {
        fun fromId(id: String?): PlayerEngineKind = entries.firstOrNull { it.id == id } ?: MPV
    }
}

enum class VideoFit(val id: String) {
    CONTAIN("contain"),
    COVER("cover"),
    FILL("fill"),
    ;

    companion object {
        fun fromId(id: String?): VideoFit = entries.firstOrNull { it.id == id } ?: CONTAIN
    }
}

enum class PlaybackPhase { IDLE, BUFFERING, READY, ENDED, ERROR }

enum class PlayerSourceKind { FILE, MP4, HLS }

enum class SubtitleEdge(val id: String) {
    NONE("none"),
    OUTLINE("outline"),
    SHADOW("shadow"),
    RAISED("raised"),
    DEPRESSED("depressed"),
    ;

    companion object {
        fun fromId(id: String?): SubtitleEdge = entries.firstOrNull { it.id == id } ?: SHADOW
    }
}

enum class TrackKind { VIDEO, AUDIO, TEXT, OTHER }

data class FrameSize(val width: Int, val height: Int)

data class VideoDecoderCapability(
    val codec: String,
    val widest: FrameSize? = null,
    val tallest: FrameSize? = null,
    val tenBit: Boolean = false,
)

data class CodecCapabilities(
    val video: List<VideoDecoderCapability> = emptyList(),
    val audio: List<String> = emptyList(),
    val dolbyVision: Boolean = false,
    val passthroughAudio: List<String> = emptyList(),
)

data class SourceTracks(
    val audioIndex: Int? = null,
    val audioOrdinal: Int? = null,
    val subtitleIndex: Int? = null,
    val subtitleUrl: String? = null,
    val subtitleOffsetSeconds: Double = 0.0,
)

data class VideoViewport(
    val left: Int,
    val top: Int,
    val width: Int,
    val height: Int,
)

data class PlayerOpenRequest(
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val startMs: Long = 0L,
    val engine: PlayerEngineKind = PlayerEngineKind.MPV,
    val fit: VideoFit = VideoFit.CONTAIN,
    val viewport: VideoViewport? = null,
    val sourceKind: PlayerSourceKind? = null,
    val tracks: SourceTracks? = null,
    val autoplay: Boolean = true,
    val softwareDecoders: Boolean = false,
    val subtitleScale: Double = 1.0,
    val systemSubtitleScale: Boolean = false,
    val subtitleColorArgb: Long = 0xFFFFFFFFL,
    val subtitleBackgroundArgb: Long = 0x73000000L,
    val subtitleEdge: SubtitleEdge = SubtitleEdge.SHADOW,
)

data class NativeTrack(
    val id: String,
    val language: String? = null,
    val title: String? = null,
    val codec: String? = null,
    val isDefault: Boolean = false,
    val isForced: Boolean = false,
    val selected: Boolean = false,
)

data class FormatDiagnostics(
    val type: TrackKind,
    val selected: Boolean,
    val mime: String? = null,
    val codecs: String? = null,
    val width: Int? = null,
    val height: Int? = null,
    val channels: Int? = null,
    val sampleRate: Int? = null,
    val bitrate: Int? = null,
    val support: String? = null,
)

data class ErrorDiagnostics(
    val code: Int,
    val name: String? = null,
    val type: String? = null,
    val renderer: String? = null,
    val format: FormatDiagnostics? = null,
    val formatSupport: String? = null,
    val httpStatus: Int? = null,
    val decoder: String? = null,
    val secureDecoder: Boolean? = null,
    val causes: List<String> = emptyList(),
)

data class DeviceDiagnostics(
    val appBuild: Int = 0,
    val buildType: String = "debug",
    val release: String = "",
    val sdk: Int = 0,
    val manufacturer: String = "",
    val model: String = "",
    val abi: String? = null,
    val tv: Boolean = false,
    val media3: String = "",
    val ffmpeg: Boolean = false,
)

sealed class PlayerNativeEvent {
    data class State(
        val phase: PlaybackPhase,
        val playing: Boolean,
        val wantsPlay: Boolean = false,
        val message: String? = null,
        val serverUnavailable: Boolean = false,
    ) : PlayerNativeEvent()

    data class Timeline(
        val positionMs: Long,
        val durationMs: Long?,
        val bufferedMs: Long?,
    ) : PlayerNativeEvent()

    data class Tracks(
        val audio: List<NativeTrack>,
        val subtitles: List<NativeTrack>,
    ) : PlayerNativeEvent()

    data class Video(
        val width: Int,
        val height: Int,
        val frameRate: Double? = null,
    ) : PlayerNativeEvent()

    data class ActiveEngine(val engine: PlayerEngineKind) : PlayerNativeEvent()

    data class Diagnostics(
        val error: ErrorDiagnostics? = null,
        val tracks: List<FormatDiagnostics>? = null,
        val decoderKind: TrackKind? = null,
        val decoder: String? = null,
    ) : PlayerNativeEvent()
}

interface NativePlayerHost {
    val supportsMedia3: Boolean get() = false
    fun codecs(): CodecCapabilities = CodecCapabilities()
    fun deviceDiagnostics(): DeviceDiagnostics = DeviceDiagnostics()
    fun setFullscreen(owner: Int, enabled: Boolean) {}
    fun open(session: Int, request: PlayerOpenRequest): Flow<PlayerNativeEvent>
    fun play(session: Int)
    fun pause(session: Int)
    fun seekTo(session: Int, positionMs: Long)
    fun setRate(session: Int, rate: Double)
    fun selectAudioTrack(session: Int, id: String?)
    fun selectSubtitleTrack(session: Int, id: String?)
    fun setSourceTracks(session: Int, tracks: SourceTracks)
    fun setSubtitleUrl(session: Int, url: String?)
    fun setVideoFit(session: Int, fit: VideoFit)
    fun setViewport(session: Int, viewport: VideoViewport?)
    fun dispose(session: Int)
}

// --- Player System Controls (Volume, Brightness, PiP, NowPlaying, Captions) ---

data class SystemLevels(val brightness: Double, val volume: Double?)

enum class MediaCommandKind { PLAY, PAUSE, SEEK_TO, BACK, AHEAD }

data class MediaCommand(val kind: MediaCommandKind, val positionMs: Long? = null)

data class MediaControlInfo(
    val title: String,
    val subtitle: String? = null,
    val artworkUrl: String? = null,
    val headers: Map<String, String> = emptyMap(),
    val playLabel: String = "Play",
    val pauseLabel: String = "Pause",
    val backMs: Long? = null,
    val backLabel: String? = null,
    val aheadMs: Long? = null,
    val aheadLabel: String? = null,
)

data class MediaControlState(
    val playing: Boolean,
    val phase: PlaybackPhase,
    val positionMs: Long,
    val durationMs: Long?,
    val rate: Double,
)

data class SystemCaptionStyle(
    val foregroundArgb: Long,
    val backgroundArgb: Long,
    val windowArgb: Long,
    val edge: SubtitleEdge,
    val edgeColorArgb: Long,
    val scale: Double,
)

interface PlayerSystemPlatform {
    /** True on iOS where PiP displays only the native video layer (no Compose overlay). */
    val pipVideoOnly: Boolean get() = false
    val pictureInPictureActive: StateFlow<Boolean> get() = MutableStateFlow(false)
    val mediaCommands: Flow<MediaCommand>
    fun levels(): SystemLevels = SystemLevels(0.5, 0.5)
    fun setVolume(level: Double): Double = level
    fun setBrightness(brightness: Double?) {}
    fun hasPictureInPicture(): Boolean = false
    fun enterPictureInPicture(): Boolean = false
    fun setAutoPictureInPicture(enabled: Boolean) {}
    fun showMedia(info: MediaControlInfo) {}
    fun setMediaState(state: MediaControlState) {}
    fun hideMedia() {}
    fun captionStyle(): SystemCaptionStyle? = null
    fun openCaptionSettings() {}
}

// --- Native Downloads Platform ---

enum class NativeDownloadKind(val wire: String) {
    ORIGINAL("original"),
    DEVICE("device"),
    ;

    companion object {
        fun fromWire(wire: String?): NativeDownloadKind = entries.firstOrNull { it.wire == wire } ?: DEVICE
    }
}

enum class NativeDownloadState(val wire: String) {
    QUEUED("queued"),
    RUNNING("running"),
    PAUSED("paused"),
    DONE("done"),
    FAILED("failed"),
    ;

    companion object {
        fun fromWire(wire: String?): NativeDownloadState = entries.firstOrNull { it.wire == wire } ?: QUEUED
    }
}

enum class NativeDownloadError(val wire: String) {
    UNREACHABLE("unreachable"),
    BROKE_OFF("brokeOff"),
    FORBIDDEN("forbidden"),
    SERVER("server"),
    ;

    companion object {
        fun fromWire(wire: String?): NativeDownloadError? = entries.firstOrNull { it.wire == wire }
    }
}

data class SavedSubtitleFile(
    val trackId: String,
    val file: String,
    val url: String,
)

data class NativeDownloadRequest(
    val id: String,
    val server: String,
    val apiBase: String,
    val kind: NativeDownloadKind,
    val file: String,
    val name: String,
    val meta: String,
    val streamUrl: String,
    val subtitles: List<SavedSubtitleFile> = emptyList(),
    val imageUrl: String? = null,
    val spec: String? = null,
    val totalBytes: Long? = null,
)

data class NativeDownloadEntry(
    val id: String,
    val server: String,
    val kind: NativeDownloadKind,
    val file: String,
    val name: String,
    val meta: String,
    val state: NativeDownloadState,
    val bytes: Long,
    val segment: Int,
    val subtitles: List<SavedSubtitleFile>,
    val addedAt: Long,
    val totalBytes: Long? = null,
    val serverId: String? = null,
    val image: String? = null,
    val error: NativeDownloadError? = null,
    val errorMessage: String? = null,
)

interface DownloadsPlatform {
    val supported: Boolean get() = false
    val entries: StateFlow<List<NativeDownloadEntry>>
    fun folder(): String = ""
    fun enqueue(request: NativeDownloadRequest) {}
    fun pause(id: String) {}
    fun resume(id: String) {}
    fun remove(id: String) {}
    fun forgetServer(server: String) {}
    fun setUnmeteredOnly(on: Boolean) {}
    fun setCredentials(server: String, token: String?, userAgent: String) {}
    fun restore() {}
    fun freeBytes(): Long = 0L
    suspend fun askToNotify(): Boolean = true
}

// --- Android TV Watch Next Platform ---

enum class WatchNextKind { RESUME, NEXT }

data class WatchNextProgram(
    val itemId: String,
    val kind: WatchNextKind,
    val title: String,
    val episode: Boolean,
    val poster: Boolean,
    val episodeTitle: String? = null,
    val description: String? = null,
    val seasonNumber: Int? = null,
    val episodeNumber: Int? = null,
    val artworkId: String? = null,
    val durationMillis: Long? = null,
    val positionMillis: Long? = null,
    val engagementMillis: Long? = null,
)

data class WatchNextLink(
    val identity: String,
    val itemId: String,
)

interface WatchNextPlatform {
    val supported: Boolean get() = false
    val openedLinks: Flow<WatchNextLink>
    suspend fun setIdentity(identity: String?) {}
    suspend fun missingArtwork(identity: String, artworkIds: List<String>): List<String> = emptyList()
    suspend fun saveArtwork(identity: String, artworkId: String, bytes: ByteArray) {}
    suspend fun publish(identity: String, programs: List<WatchNextProgram>) {}
    fun takeInitialLink(): WatchNextLink? = null
}

// --- Bundle of all platform dependencies ---

interface PlatformServices {
    val device: DeviceFacts
    val keyValue: KeyValueStore
    val secrets: SecretStore
    val network: NetworkMonitor
    val localNetwork: LocalNetworkAccess
    val browserAuth: BrowserAuth
    val linkOpener: LinkOpener
    val display: DisplayController
    val system: SystemTools
    val lanDiscovery: LanDiscoveryPlatform
    val playerHost: NativePlayerHost
    val playerSystem: PlayerSystemPlatform
    val downloads: DownloadsPlatform
    val watchNext: WatchNextPlatform
    val appForeground: StateFlow<Boolean>
    fun cacheDir(): String
    fun setAppleTvBackLeavesApp(leaves: Boolean) {}
}

fun artworkUrlForPixels(
    basePaths: io.github.zekurio.matinee.api.Paths,
    artworkId: String,
    pixels: Double,
    largest: ArtworkSize = ArtworkSize.LARGE,
): String = basePaths.artwork(artworkId, ArtworkSize.forPixels(pixels, largest)).toString()
