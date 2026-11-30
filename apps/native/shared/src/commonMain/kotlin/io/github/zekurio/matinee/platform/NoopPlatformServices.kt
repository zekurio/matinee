package io.github.zekurio.matinee.platform

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.emptyFlow

class InMemoryKeyValueStore : KeyValueStore {
    private val map = LinkedHashMap<String, Any>()

    override fun getString(key: String): String? = map[key] as? String
    override fun putString(key: String, value: String?) {
        if (value == null) map.remove(key) else map[key] = value
    }

    override fun getBoolean(key: String, default: Boolean): Boolean = (map[key] as? Boolean) ?: default
    override fun putBoolean(key: String, value: Boolean) {
        map[key] = value
    }

    override fun remove(key: String) {
        map.remove(key)
    }

    override fun keysWithPrefix(prefix: String): Set<String> =
        map.keys.filter { it.startsWith(prefix) }.toSet()
}

class InMemorySecretStore : SecretStore {
    private val map = LinkedHashMap<String, String>()
    override fun read(key: String): String? = map[key]
    override fun write(key: String, value: String?) {
        if (value == null) map.remove(key) else map[key] = value
    }
}

class NoopPlayerHost : NativePlayerHost {
    override fun open(session: Int, request: PlayerOpenRequest): Flow<PlayerNativeEvent> = emptyFlow()
    override fun play(session: Int) {}
    override fun pause(session: Int) {}
    override fun seekTo(session: Int, positionMs: Long) {}
    override fun setRate(session: Int, rate: Double) {}
    override fun selectAudioTrack(session: Int, id: String?) {}
    override fun selectSubtitleTrack(session: Int, id: String?) {}
    override fun setSourceTracks(session: Int, tracks: SourceTracks) {}
    override fun setSubtitleUrl(session: Int, url: String?) {}
    override fun setVideoFit(session: Int, fit: VideoFit) {}
    override fun setViewport(session: Int, viewport: VideoViewport?) {}
    override fun dispose(session: Int) {}
}

class NoopPlayerSystem : PlayerSystemPlatform {
    override val mediaCommands: Flow<MediaCommand> = emptyFlow()
}

class NoopDownloadsPlatform : DownloadsPlatform {
    override val entries: StateFlow<List<NativeDownloadEntry>> = MutableStateFlow(emptyList())
}

class NoopWatchNextPlatform : WatchNextPlatform {
    override val openedLinks: Flow<WatchNextLink> = emptyFlow()
}

class StubPlatformServices(
    override val device: DeviceFacts = DeviceFacts.fallback,
    override val keyValue: KeyValueStore = InMemoryKeyValueStore(),
    override val secrets: SecretStore = InMemorySecretStore(),
    override val network: NetworkMonitor = object : NetworkMonitor {
        override val online: StateFlow<Boolean> = MutableStateFlow(true)
    },
    override val localNetwork: LocalNetworkAccess = object : LocalNetworkAccess {},
    override val browserAuth: BrowserAuth = object : BrowserAuth {
        override suspend fun authenticate(authorizeUrl: String, callbackScheme: String): String? = null
    },
    override val linkOpener: LinkOpener = object : LinkOpener {
        override fun openUrl(url: String): Boolean = false
    },
    override val display: DisplayController = object : DisplayController {},
    override val system: SystemTools = object : SystemTools {},
    override val lanDiscovery: LanDiscoveryPlatform = object : LanDiscoveryPlatform {
        override fun probe(addresses: List<String>, port: Int, payload: ByteArray, timeoutMs: Long): Flow<ByteArray> =
            emptyFlow()
    },
    override val playerHost: NativePlayerHost = NoopPlayerHost(),
    override val playerSystem: PlayerSystemPlatform = NoopPlayerSystem(),
    override val downloads: DownloadsPlatform = NoopDownloadsPlatform(),
    override val watchNext: WatchNextPlatform = NoopWatchNextPlatform(),
    override val appForeground: StateFlow<Boolean> = MutableStateFlow(true),
    private val cachePath: String = "/tmp/matinee-cache",
) : PlatformServices {
    override fun cacheDir(): String = cachePath
}
