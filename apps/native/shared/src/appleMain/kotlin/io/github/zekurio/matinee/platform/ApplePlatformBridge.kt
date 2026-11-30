package io.github.zekurio.matinee.platform

import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import platform.Foundation.NSUserDefaults
import kotlin.coroutines.resume

data class AppleSecretReadResult(
    val value: String?,
    val error: String?,
)

interface AppleSecretDelegate {
    fun read(key: String): AppleSecretReadResult
    fun write(key: String, value: String?): String?
}

interface ApplePlayerEmitter {
    fun emitState(
        phase: PlaybackPhase,
        playing: Boolean,
        wantsPlay: Boolean,
        message: String?,
        serverUnavailable: Boolean,
    )

    fun emitTimeline(positionMs: Long, durationMs: Long?, bufferedMs: Long?)
    fun emitTracks(audio: List<NativeTrack>, subtitles: List<NativeTrack>)
    fun emitVideo(width: Int, height: Int, frameRate: Double?)
    fun emitActiveEngine(engine: PlayerEngineKind)
    fun emitErrorDiagnostics(code: Int, name: String?, type: String?, httpStatus: Int?)
}

interface ApplePlayerDelegate {
    fun codecs(): CodecCapabilities
    fun deviceDiagnostics(): DeviceDiagnostics
    fun setFullscreen(owner: Int, enabled: Boolean)
    fun open(session: Int, request: PlayerOpenRequest, emitter: ApplePlayerEmitter)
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

interface ApplePlayerSystemDelegate {
    val pipVideoOnly: Boolean
    fun levels(): SystemLevels
    fun setVolume(level: Double): Double
    fun setBrightness(brightness: Double?)
    fun hasPictureInPicture(): Boolean
    fun enterPictureInPicture(): Boolean
    fun setAutoPictureInPicture(enabled: Boolean)
    fun showMedia(info: MediaControlInfo)
    fun setMediaState(state: MediaControlState)
    fun hideMedia()
    fun captionStyle(): SystemCaptionStyle?
    fun openCaptionSettings()
}

interface AppleDownloadsDelegate {
    val supported: Boolean
    fun folder(): String
    fun initialEntries(): List<NativeDownloadEntry>
    fun enqueue(request: NativeDownloadRequest)
    fun pause(id: String)
    fun resume(id: String)
    fun remove(id: String)
    fun forgetServer(server: String)
    fun setUnmeteredOnly(on: Boolean)
    fun setCredentials(server: String, token: String?, userAgent: String)
    fun restore()
    fun freeBytes(): Long
    fun askToNotify(onResult: (Boolean) -> Unit)
}

interface AppleSystemDelegate {
    fun broadcastAddresses(): List<String>
    fun probeLan(
        addresses: List<String>,
        port: Int,
        payload: ByteArray,
        timeoutMs: Long,
        onPacket: (ByteArray) -> Unit,
        onDone: () -> Unit,
    )

    fun authenticateBrowser(authorizeUrl: String, callbackScheme: String, onResult: (String?) -> Unit)
    fun openUrl(url: String): Boolean
    fun pickImage(maxBytes: Int, onResult: (PickedImage?) -> Unit)
    fun readLog(maxLines: Int, onResult: (List<String>) -> Unit)
    fun shareText(subject: String, text: String)
    fun copyToClipboard(text: String)
    fun displayNames(codes: List<String>, kind: DisplayNameKind, language: String): Map<String, String>
    fun systemLanguageTag(): String
    fun hasCamera(): Boolean
    fun cameraAllowed(): Boolean
    fun requestCamera(onResult: (CameraAnswer) -> Unit)
    fun scanQrCode(onResult: (String?) -> Unit)
    fun openAppSettings()
    fun hapticClick()
    fun cacheDir(): String
    fun setAppleTvBackLeavesApp(leaves: Boolean)
}

private class AppleUserDefaultsStore : KeyValueStore {
    private val defaults = NSUserDefaults.standardUserDefaults
    private val prefix = "matinee.preference."

    override fun getString(key: String): String? = defaults.stringForKey(prefix + key)

    override fun putString(key: String, value: String?) {
        if (value == null) defaults.removeObjectForKey(prefix + key) else defaults.setObject(value, prefix + key)
    }

    override fun getBoolean(key: String, default: Boolean): Boolean =
        if (defaults.objectForKey(prefix + key) == null) default else defaults.boolForKey(prefix + key)

    override fun putBoolean(key: String, value: Boolean) {
        defaults.setBool(value, prefix + key)
    }

    override fun remove(key: String) {
        defaults.removeObjectForKey(prefix + key)
    }

    override fun keysWithPrefix(prefix: String): Set<String> {
        val fullPrefix = this.prefix + prefix
        val dict = defaults.dictionaryRepresentation()
        return dict.keys.mapNotNull { k ->
            val str = k as? String ?: return@mapNotNull null
            if (str.startsWith(fullPrefix)) str.removePrefix(this.prefix) else null
        }.toSet()
    }
}

/**
 * Swift-friendly bridge implementing [PlatformServices] for both `Matinee-iOS` and `Matinee-tvOS`.
 * Keeps all Kotlin coroutines, Flows, and StateFlows on the Kotlin side so Swift only implements
 * synchronous delegate methods and simple completion callbacks.
 */
class ApplePlatformServices(
    override val device: DeviceFacts,
    private val secretDelegate: AppleSecretDelegate,
    private val systemDelegate: AppleSystemDelegate,
    private val playerDelegate: ApplePlayerDelegate,
    private val playerSystemDelegate: ApplePlayerSystemDelegate,
    private val downloadsDelegate: AppleDownloadsDelegate,
) : PlatformServices {
    override val keyValue: KeyValueStore = AppleUserDefaultsStore()

    override val secrets: SecretStore = object : SecretStore {
        override fun read(key: String): String? {
            val result = secretDelegate.read(key)
            if (result.error != null) throw SecretStoreException(result.error)
            return result.value
        }

        override fun write(key: String, value: String?) {
            val error = secretDelegate.write(key, value)
            if (error != null) throw SecretStoreException(error)
        }
    }

    private val _online = MutableStateFlow(true)
    override val network: NetworkMonitor = object : NetworkMonitor {
        override val online: StateFlow<Boolean> = _online.asStateFlow()
    }

    override val localNetwork: LocalNetworkAccess = object : LocalNetworkAccess {
        override fun broadcastAddresses(): List<String> = systemDelegate.broadcastAddresses()
    }

    override val browserAuth: BrowserAuth = object : BrowserAuth {
        override suspend fun authenticate(authorizeUrl: String, callbackScheme: String): String? =
            suspendCancellableCoroutine { cont ->
                systemDelegate.authenticateBrowser(authorizeUrl, callbackScheme) { uri ->
                    if (cont.isActive) cont.resume(uri)
                }
            }
    }

    override val linkOpener: LinkOpener = object : LinkOpener {
        override fun openUrl(url: String): Boolean = systemDelegate.openUrl(url)
    }

    override val display: DisplayController = object : DisplayController {}

    override val system: SystemTools = object : SystemTools {
        override suspend fun pickImage(maxBytes: Int): PickedImage? =
            suspendCancellableCoroutine { cont ->
                systemDelegate.pickImage(maxBytes) { img ->
                    if (cont.isActive) cont.resume(img)
                }
            }

        override suspend fun readLog(maxLines: Int): List<String> =
            suspendCancellableCoroutine { cont ->
                systemDelegate.readLog(maxLines) { lines ->
                    if (cont.isActive) cont.resume(lines)
                }
            }

        override fun shareText(subject: String, text: String) = systemDelegate.shareText(subject, text)
        override fun copyToClipboard(text: String) = systemDelegate.copyToClipboard(text)
        override fun displayNames(codes: List<String>, kind: DisplayNameKind, language: String): Map<String, String> =
            systemDelegate.displayNames(codes, kind, language)

        override fun systemLanguageTag(): String = systemDelegate.systemLanguageTag()
        override fun hasCamera(): Boolean = systemDelegate.hasCamera()
        override fun cameraAllowed(): Boolean = systemDelegate.cameraAllowed()
        override suspend fun requestCamera(): CameraAnswer =
            suspendCancellableCoroutine { cont ->
                systemDelegate.requestCamera { ans ->
                    if (cont.isActive) cont.resume(ans)
                }
            }

        override suspend fun scanQrCode(): String? =
            suspendCancellableCoroutine { cont ->
                systemDelegate.scanQrCode { raw ->
                    if (cont.isActive) cont.resume(raw)
                }
            }

        override fun openAppSettings() = systemDelegate.openAppSettings()
        override fun hapticClick() = systemDelegate.hapticClick()
    }

    override val lanDiscovery: LanDiscoveryPlatform = object : LanDiscoveryPlatform {
        override fun probe(
            addresses: List<String>,
            port: Int,
            payload: ByteArray,
            timeoutMs: Long,
        ): Flow<ByteArray> = callbackFlow {
            systemDelegate.probeLan(
                addresses = addresses,
                port = port,
                payload = payload,
                timeoutMs = timeoutMs,
                onPacket = { bytes -> trySend(bytes) },
                onDone = { close() },
            )
            awaitClose { }
        }
    }

    override val playerHost: NativePlayerHost = object : NativePlayerHost {
        override val supportsMedia3: Boolean = false
        override fun codecs(): CodecCapabilities = playerDelegate.codecs()
        override fun deviceDiagnostics(): DeviceDiagnostics = playerDelegate.deviceDiagnostics()
        override fun setFullscreen(owner: Int, enabled: Boolean) = playerDelegate.setFullscreen(owner, enabled)

        override fun open(session: Int, request: PlayerOpenRequest): Flow<PlayerNativeEvent> {
            val flow = MutableSharedFlow<PlayerNativeEvent>(replay = 2, extraBufferCapacity = 64)
            val emitter = object : ApplePlayerEmitter {
                override fun emitState(
                    phase: PlaybackPhase,
                    playing: Boolean,
                    wantsPlay: Boolean,
                    message: String?,
                    serverUnavailable: Boolean,
                ) {
                    flow.tryEmit(PlayerNativeEvent.State(phase, playing, wantsPlay, message, serverUnavailable))
                }

                override fun emitTimeline(positionMs: Long, durationMs: Long?, bufferedMs: Long?) {
                    flow.tryEmit(PlayerNativeEvent.Timeline(positionMs, durationMs, bufferedMs))
                }

                override fun emitTracks(audio: List<NativeTrack>, subtitles: List<NativeTrack>) {
                    flow.tryEmit(PlayerNativeEvent.Tracks(audio, subtitles))
                }

                override fun emitVideo(width: Int, height: Int, frameRate: Double?) {
                    flow.tryEmit(PlayerNativeEvent.Video(width, height, frameRate))
                }

                override fun emitActiveEngine(engine: PlayerEngineKind) {
                    flow.tryEmit(PlayerNativeEvent.ActiveEngine(engine))
                }

                override fun emitErrorDiagnostics(code: Int, name: String?, type: String?, httpStatus: Int?) {
                    flow.tryEmit(
                        PlayerNativeEvent.Diagnostics(
                            error = ErrorDiagnostics(
                                code = code,
                                name = name,
                                type = type,
                                httpStatus = httpStatus,
                                causes = emptyList(),
                            ),
                        ),
                    )
                }
            }
            playerDelegate.open(session, request, emitter)
            return flow.asSharedFlow()
        }

        override fun play(session: Int) = playerDelegate.play(session)
        override fun pause(session: Int) = playerDelegate.pause(session)
        override fun seekTo(session: Int, positionMs: Long) = playerDelegate.seekTo(session, positionMs)
        override fun setRate(session: Int, rate: Double) = playerDelegate.setRate(session, rate)
        override fun selectAudioTrack(session: Int, id: String?) = playerDelegate.selectAudioTrack(session, id)
        override fun selectSubtitleTrack(session: Int, id: String?) = playerDelegate.selectSubtitleTrack(session, id)
        override fun setSourceTracks(session: Int, tracks: SourceTracks) = playerDelegate.setSourceTracks(session, tracks)
        override fun setSubtitleUrl(session: Int, url: String?) = playerDelegate.setSubtitleUrl(session, url)
        override fun setVideoFit(session: Int, fit: VideoFit) = playerDelegate.setVideoFit(session, fit)
        override fun setViewport(session: Int, viewport: VideoViewport?) = playerDelegate.setViewport(session, viewport)
        override fun dispose(session: Int) = playerDelegate.dispose(session)
    }

    private val _pipActive = MutableStateFlow(false)
    private val _mediaCommands = MutableSharedFlow<MediaCommand>(extraBufferCapacity = 16)

    override val playerSystem: PlayerSystemPlatform = object : PlayerSystemPlatform {
        override val pipVideoOnly: Boolean get() = playerSystemDelegate.pipVideoOnly
        override val pictureInPictureActive: StateFlow<Boolean> = _pipActive.asStateFlow()
        override val mediaCommands: Flow<MediaCommand> = _mediaCommands.asSharedFlow()

        override fun levels(): SystemLevels = playerSystemDelegate.levels()
        override fun setVolume(level: Double): Double = playerSystemDelegate.setVolume(level)
        override fun setBrightness(brightness: Double?) = playerSystemDelegate.setBrightness(brightness)
        override fun hasPictureInPicture(): Boolean = playerSystemDelegate.hasPictureInPicture()
        override fun enterPictureInPicture(): Boolean = playerSystemDelegate.enterPictureInPicture()
        override fun setAutoPictureInPicture(enabled: Boolean) = playerSystemDelegate.setAutoPictureInPicture(enabled)
        override fun showMedia(info: MediaControlInfo) = playerSystemDelegate.showMedia(info)
        override fun setMediaState(state: MediaControlState) = playerSystemDelegate.setMediaState(state)
        override fun hideMedia() = playerSystemDelegate.hideMedia()
        override fun captionStyle(): SystemCaptionStyle? = playerSystemDelegate.captionStyle()
        override fun openCaptionSettings() = playerSystemDelegate.openCaptionSettings()
    }

    private val _downloads = MutableStateFlow(downloadsDelegate.initialEntries())
    override val downloads: DownloadsPlatform = object : DownloadsPlatform {
        override val supported: Boolean get() = downloadsDelegate.supported
        override val entries: StateFlow<List<NativeDownloadEntry>> = _downloads.asStateFlow()
        override fun folder(): String = downloadsDelegate.folder()
        override fun enqueue(request: NativeDownloadRequest) = downloadsDelegate.enqueue(request)
        override fun pause(id: String) = downloadsDelegate.pause(id)
        override fun resume(id: String) = downloadsDelegate.resume(id)
        override fun remove(id: String) = downloadsDelegate.remove(id)
        override fun forgetServer(server: String) = downloadsDelegate.forgetServer(server)
        override fun setUnmeteredOnly(on: Boolean) = downloadsDelegate.setUnmeteredOnly(on)
        override fun setCredentials(server: String, token: String?, userAgent: String) =
            downloadsDelegate.setCredentials(server, token, userAgent)

        override fun restore() = downloadsDelegate.restore()
        override fun freeBytes(): Long = downloadsDelegate.freeBytes()
        override suspend fun askToNotify(): Boolean = suspendCancellableCoroutine { cont ->
            downloadsDelegate.askToNotify { ok ->
                if (cont.isActive) cont.resume(ok)
            }
        }
    }

    override val watchNext: WatchNextPlatform = NoopWatchNextPlatform()

    private val _appForeground = MutableStateFlow(true)
    override val appForeground: StateFlow<Boolean> = _appForeground.asStateFlow()

    override fun cacheDir(): String = systemDelegate.cacheDir()

    override fun setAppleTvBackLeavesApp(leaves: Boolean) = systemDelegate.setAppleTvBackLeavesApp(leaves)

    fun setOnline(online: Boolean) {
        _online.value = online
    }

    fun setForeground(active: Boolean) {
        _appForeground.value = active
    }

    fun setPipActive(active: Boolean) {
        _pipActive.value = active
    }

    fun emitMediaCommand(kind: MediaCommandKind, positionMs: Long?) {
        _mediaCommands.tryEmit(MediaCommand(kind, positionMs))
    }

    fun updateDownloads(entries: List<NativeDownloadEntry>) {
        _downloads.value = entries
    }
}
