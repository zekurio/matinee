package io.github.zekurio.matinee.state

import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.core.AppLocaleStore
import io.github.zekurio.matinee.core.AuthState
import io.github.zekurio.matinee.core.ServerAccentsStore
import io.github.zekurio.matinee.core.SessionController
import io.github.zekurio.matinee.core.SessionStore
import io.github.zekurio.matinee.core.ToastController
import io.github.zekurio.matinee.core.WatchNextCoordinator
import io.github.zekurio.matinee.core.watchNextIdentity
import io.github.zekurio.matinee.downloads.DownloadsController
import io.github.zekurio.matinee.downloads.PendingProgressStore
import io.github.zekurio.matinee.navigation.MatineeRouter
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.platform.PlatformServices
import io.github.zekurio.matinee.platform.WatchNextLink
import io.github.zekurio.matinee.platform.createMatineeHttpClient
import io.github.zekurio.matinee.player.OfflinePlaybackSession
import io.github.zekurio.matinee.player.OnlinePlaybackSession
import io.github.zekurio.matinee.player.PlaybackReportStore
import io.github.zekurio.matinee.player.PlayerPreferencesStore
import io.github.zekurio.matinee.player.PlayerSessionController
import io.github.zekurio.matinee.query.RequestsHub
import io.ktor.client.HttpClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

class AppGraph(
    val platform: PlatformServices,
    val httpClient: HttpClient = createMatineeHttpClient(),
    val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate),
) {
    val sessionStore = SessionStore(platform.keyValue, platform.secrets)
    val localeStore = AppLocaleStore(platform.keyValue) { platform.system.systemLanguageTag() }
    val accentsStore = ServerAccentsStore(platform.keyValue)
    val toasts = ToastController(scope)
    val pendingProgress = PendingProgressStore(platform.keyValue)
    val downloads = DownloadsController(platform.downloads, platform.keyValue, pendingProgress)
    val playerPrefs = PlayerPreferencesStore(platform.keyValue)
    val playbackReports = PlaybackReportStore()
    val requestsHub = RequestsHub(toasts, { localeStore.strings }, scope)
    val router = MatineeRouter(isTv = platform.device.isTv)

    private val _mediaChanges = MutableStateFlow(0L)
    val mediaChanges: StateFlow<Long> = _mediaChanges.asStateFlow()

    val session: SessionController = SessionController(
        store = sessionStore,
        httpClient = httpClient,
        platform = platform,
        accents = accentsStore,
        scope = scope,
        onBeforeRemoveServer = { origin, api ->
            pendingProgress.flush(origin, api)
            downloads.forgetServer(origin)
        },
        onCredentialsChanged = { origin, token ->
            platform.downloads.setCredentials(origin, token, platform.device.userAgent)
        },
    )

    val watchNext = WatchNextCoordinator(
        platform = platform.watchNext,
        httpClient = httpClient,
        session = session,
        stringsProvider = { localeStore.strings },
        scope = scope,
    )

    init {
        platform.downloads.restore()
        scope.launch {
            session.state.collect { st ->
                router.onAuthChanged(st.auth)
                if (st.auth is AuthState.SignedIn) {
                    val origin = st.activeOrigin
                    val api = st.api
                    if (origin != null && api != null) {
                        launch { pendingProgress.flush(origin, api) }
                    }
                    watchNext.requestSync()
                } else if (st.auth is AuthState.NoServer || st.auth is AuthState.SignedOut) {
                    watchNext.requestSync()
                }
            }
        }
        scope.launch {
            var wasForeground = true
            platform.appForeground.collect { fg ->
                if (fg && !wasForeground) {
                    session.onForeground()
                    watchNext.requestSync()
                }
                wasForeground = fg
            }
        }
        if (platform.watchNext.supported) {
            platform.watchNext.takeInitialLink()?.let { link ->
                scope.launch { openWatchNextLink(link) }
            }
            scope.launch {
                platform.watchNext.openedLinks.collect { link ->
                    openWatchNextLink(link)
                }
            }
        }
    }

    fun notifyMediaChanged() {
        _mediaChanges.value = _mediaChanges.value + 1L
        watchNext.requestSync()
    }

    fun openPlaybackSession(itemId: String, startAt: Double?): PlayerSessionController? {
        val st = session.state.value
        val origin = st.activeOrigin
        val finished = downloads.finishedEntry(origin, itemId)
        if (finished != null && origin != null) {
            return OfflinePlaybackSession(
                download = finished,
                initialStartAt = startAt,
                origin = origin,
                downloadsController = downloads,
                playerHost = platform.playerHost,
                preferencesStore = playerPrefs,
                languageTag = platform.system.systemLanguageTag(),
                scope = scope,
                apiProvider = { session.state.value.takeIf { it.auth is AuthState.SignedIn }?.api },
                onProgressCommitted = { notifyMediaChanged() },
            )
        }
        val api: MatineeApi = st.api ?: return null
        return OnlinePlaybackSession(
            itemId = itemId,
            initialStartAt = startAt,
            api = api,
            httpClient = httpClient,
            sessionController = session,
            playerHost = platform.playerHost,
            preferencesStore = playerPrefs,
            reportStore = playbackReports,
            languageTag = platform.system.systemLanguageTag(),
            scope = scope,
            onProgressCommitted = { notifyMediaChanged() },
        )
    }

    private suspend fun openWatchNextLink(link: WatchNextLink) {
        val settled = withTimeoutOrNull(30_000L) {
            session.state.first { it.auth !is AuthState.Connecting }
        } ?: return
        val auth = settled.auth
        if (auth !is AuthState.SignedIn) return
        val identity = watchNextIdentity(settled.activeOrigin, auth.user.id)
        if (identity != link.identity) return
        val api = settled.api ?: return
        val verified = runCatching { api.media.get(link.itemId) }.isSuccess
        if (!verified) {
            watchNext.requestSync()
            return
        }
        if (session.state.value.version != settled.version) return
        val top = router.state.value.currentTvRoute
        if (top is Route.Play) {
            router.replaceTop(Route.Play(link.itemId))
        } else {
            router.push(Route.Play(link.itemId))
        }
    }
}
