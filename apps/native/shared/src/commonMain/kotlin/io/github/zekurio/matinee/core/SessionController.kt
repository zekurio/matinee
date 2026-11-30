package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.ApiException
import io.github.zekurio.matinee.api.AppSession
import io.github.zekurio.matinee.api.AuthConfig
import io.github.zekurio.matinee.api.ClientIdentity
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.User
import io.github.zekurio.matinee.platform.PlatformServices
import io.github.zekurio.matinee.platform.SecretStoreException
import io.github.zekurio.matinee.platform.base64UrlNoPad
import io.github.zekurio.matinee.platform.secureRandomBytes
import io.github.zekurio.matinee.platform.sha256Base64Url
import io.ktor.client.HttpClient
import io.ktor.http.Url
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

data class BrowserPkceRequest(
    val verifier: String,
    val state: String,
    val challenge: String,
) {
    companion object {
        const val REDIRECT_URI: String = "matinee://auth/callback"
        const val CALLBACK_SCHEME: String = "matinee"

        fun create(): BrowserPkceRequest {
            val verifier = base64UrlNoPad(secureRandomBytes(64))
            val state = base64UrlNoPad(secureRandomBytes(24))
            val challenge = sha256Base64Url(verifier)
            return BrowserPkceRequest(verifier = verifier, state = state, challenge = challenge)
        }

        fun isValidCallback(uri: Url): Boolean =
            uri.protocol.name.equals(CALLBACK_SCHEME, ignoreCase = true) &&
                uri.host.equals("auth", ignoreCase = true) &&
                uri.encodedPath == "/callback"
    }
}

data class SessionState(
    val auth: AuthState,
    val version: Long,
    val activeOrigin: String?,
    val servers: List<SavedServer>,
    val offlineMode: Boolean,
    val removing: Set<String> = emptySet(),
    val api: MatineeApi? = null,
    val lastUser: User? = null,
) {
    val activeServer: SavedServer?
        get() = activeOrigin?.let { origin -> servers.firstOrNull { it.origin == origin } }
    val isSignedIn: Boolean get() = auth is AuthState.SignedIn
    val isOffline: Boolean get() = auth is AuthState.Offline
    val currentUser: User?
        get() = when (auth) {
            is AuthState.SignedIn -> auth.user
            is AuthState.Offline -> auth.user
            else -> null
        }
}

class SessionController(
    private val store: SessionStore,
    private val httpClient: HttpClient,
    private val platform: PlatformServices,
    private val accents: ServerAccentsStore,
    private val scope: CoroutineScope,
    private val onBeforeRemoveServer: suspend (origin: String, api: MatineeApi) -> Unit = { _, _ -> },
    private val onCredentialsChanged: (origin: String, token: String?) -> Unit = { _, _ -> },
) {
    private var generation: Long = 1L
    private var checkId: Long = 0L
    private var activeApi: MatineeApi? = null
    private var candidateOrigin: String? = null
    private var candidateConfig: AuthConfig? = null
    private var candidateName: String? = null
    private var beforeAdding: AuthState? = null
    private var networkMovedWhileChecking = false
    private var checkJob: Job? = null
    private var removingOrigins = emptySet<String>()

    private val _state = MutableStateFlow(buildState(AuthState.NoServer()))
    val state: StateFlow<SessionState> = _state.asStateFlow()

    val currentGeneration: Long get() = generation

    init {
        rebindActiveApi()
        publish(initialAuth())
        scope.launch {
            var lastOnline = platform.network.currentOnline()
            platform.network.online.collect { online ->
                if (online && !lastOnline) {
                    onNetworkCameOnline()
                }
                lastOnline = online
            }
        }
        start()
    }

    private fun initialAuth(): AuthState {
        val origin = store.activeOrigin ?: return AuthState.NoServer()
        val offline = store.offlineMode && !platform.device.isTv
        val user = currentLastUser(origin)
        if (offline && user != null) return AuthState.Offline(displayOf(origin), user)
        return AuthState.Connecting(displayOf(origin))
    }

    private fun currentLastUser(origin: String?): User? {
        val key = origin ?: return null
        val server = store.serverOf(key) ?: return null
        val hasSecretOrUnreadable = store.tokenOf(key) != null || store.isUnreadable(key)
        return if (hasSecretOrUnreadable) server.user else null
    }

    fun tokenForOrigin(origin: String): String? = store.tokenOf(origin)

    fun authHeadersFor(url: Url): Map<String, String> {
        val out = LinkedHashMap<String, String>()
        out["User-Agent"] = platform.device.userAgent
        val origin = store.activeOrigin
        if (origin != null) {
            val activeUrl = parseOrigin(origin)
            val token = store.tokenOf(origin)
            if (activeUrl != null && token != null && sameOrigin(url, activeUrl)) {
                out["Authorization"] = "Bearer $token"
            }
        }
        return out
    }

    fun plainApiFor(origin: String): MatineeApi =
        buildPlainApi(httpClient, origin, platform.device.userAgent)

    fun start() {
        val origin = store.activeOrigin
        if (origin == null) {
            candidateOrigin = null
            candidateConfig = null
            candidateName = null
            publish(AuthState.NoServer(canCancel = false))
            return
        }
        accents.loadForOrigin(origin)
        val offline = store.offlineMode && !platform.device.isTv
        val cachedUser = currentLastUser(origin)
        if (offline && cachedUser != null) {
            publish(AuthState.Offline(displayOf(origin), cachedUser))
            return
        }
        if (store.offlineMode && platform.device.isTv) {
            store.setOfflineMode(false)
        }

        val currentAuth = _state.value.auth
        if (currentAuth is AuthState.Unreachable && currentAuth.server == displayOf(origin)) {
            publish(currentAuth.copy(retrying = true))
        } else {
            publish(AuthState.Connecting(displayOf(origin)))
        }

        val madeGen = generation
        val mine = ++checkId
        networkMovedWhileChecking = false
        checkJob?.cancel()
        checkJob = scope.launch {
            if (store.tokenOf(origin) == null && store.isUnreadable(origin)) {
                retryUnreadable(origin, madeGen, mine)
            } else {
                verify(origin, madeGen, mine)
            }
        }
    }

    private fun retryUnreadable(origin: String, madeGen: Long, mine: Long) {
        try {
            val token = store.retryReadSecret(origin)
            if (!isCurrent(madeGen, mine)) return
            if (!token.isNullOrEmpty()) {
                rebindActiveApi()
                onCredentialsChanged(origin, token)
                start()
            } else {
                start()
            }
        } catch (_: SecretStoreException) {
            if (!isCurrent(madeGen, mine)) return
            publish(AuthState.Unreachable(displayOf(origin), Unreachability.UNREADABLE_SESSION, retrying = false))
        }
    }

    private suspend fun verify(origin: String, madeGen: Long, mine: Long) {
        val api = activeApi ?: run {
            rebindActiveApi()
            activeApi ?: return
        }
        val token = store.tokenOf(origin)
        try {
            if (!token.isNullOrEmpty()) {
                val session = api.auth.session()
                if (!isCurrent(madeGen, mine)) return
                val user = session.user
                if (user != null) {
                    store.upsertServer(origin = origin, user = user)
                    onCredentialsChanged(origin, token)
                    publish(AuthState.SignedIn(displayOf(origin), user))
                    scope.launch {
                        runCatching {
                            api.account.sessions.identify(ClientIdentity(name = platform.device.clientName))
                        }
                    }
                    scope.launch {
                        runCatching {
                            val cfg = api.auth.config()
                            accents.saveForOrigin(origin, cfg.themeAccents)
                        }
                    }
                    return
                }
                // Only explicit server rejection drops a token.
                clearToken(origin)
                if (!isCurrent(generation, mine)) return
            }
            val cfg = plainApiFor(origin).auth.config()
            if (checkId != mine) return
            accents.saveForOrigin(origin, cfg.themeAccents)
            publish(AuthState.SignedOut(displayOf(origin), cfg, adding = false))
        } catch (cause: Throwable) {
            if (checkId != mine) return
            if (networkMovedWhileChecking) {
                start()
                return
            }
            val reason = unreachabilityOf(cause, hasNetwork = platform.network.currentOnline())
            publish(AuthState.Unreachable(displayOf(origin), reason, retrying = false))
        }
    }

    fun retry() {
        scope.launch {
            if (platform.localNetwork.isMissing()) {
                platform.localNetwork.request()
            }
            start()
        }
    }

    fun signInAgain() {
        val origin = store.activeOrigin ?: return
        store.giveUpOnUnreadable(origin)
        start()
    }

    fun onForeground() {
        val auth = _state.value.auth
        val origin = store.activeOrigin ?: return
        when (auth) {
            is AuthState.Unreachable -> start()
            is AuthState.SignedIn -> {
                scope.launch {
                    runCatching {
                        val cfg = activeApi?.auth?.config()
                        if (cfg != null) accents.saveForOrigin(origin, cfg.themeAccents)
                    }
                }
            }
            else -> Unit
        }
    }

    private fun onNetworkCameOnline() {
        val auth = _state.value.auth
        when {
            auth is AuthState.Connecting || (auth is AuthState.Unreachable && auth.retrying) ->
                networkMovedWhileChecking = true
            auth is AuthState.Unreachable && !auth.retrying -> start()
        }
    }

    suspend fun connect(input: String, name: String? = null): ConnectResult {
        val candidates = serverCandidates(input)
        if (candidates.isEmpty()) return ConnectResult.Failure(ConnectErrorKind.EMPTY)

        for (candidate in candidates) {
            val key = originKey(candidate)
            if (store.serverOf(key) != null) {
                if (name != null) store.upsertServer(key, name = name)
                switchTo(key)
                return ConnectResult.Connected
            }
        }

        var lastError: Throwable? = null
        var sawNonMatinee = false
        for (candidate in candidates) {
            val key = originKey(candidate)
            try {
                val cfg = plainApiFor(key).auth.config()
                val isFirst = store.activeOrigin == null
                if (isFirst) {
                    store.upsertServer(origin = key, name = name)
                    store.setActive(key)
                    rebindActiveApi()
                    accents.saveForOrigin(key, cfg.themeAccents)
                    publish(AuthState.SignedOut(displayOf(key), cfg, adding = false))
                } else {
                    candidateOrigin = key
                    candidateConfig = cfg
                    candidateName = name
                    accents.saveForOrigin(key, cfg.themeAccents)
                    publish(AuthState.SignedOut(displayOf(key), cfg, adding = true))
                }
                return ConnectResult.Connected
            } catch (apiError: ApiException) {
                sawNonMatinee = true
                lastError = apiError
            } catch (formatError: IllegalArgumentException) {
                sawNonMatinee = true
                lastError = formatError
            } catch (cause: Throwable) {
                lastError = cause
            }
        }
        return ConnectResult.Failure(
            kind = if (sawNonMatinee) ConnectErrorKind.NOT_MATINEE else ConnectErrorKind.FAILED,
            cause = lastError,
        )
    }

    fun addServer() {
        val current = _state.value.auth
        if (current is AuthState.SignedIn || current is AuthState.Offline) {
            beforeAdding = current
        }
        candidateOrigin = null
        candidateConfig = null
        candidateName = null
        publish(AuthState.NoServer(canCancel = store.activeOrigin != null))
    }

    fun cancelAdd() {
        candidateOrigin = null
        candidateConfig = null
        candidateName = null
        val origin = store.activeOrigin
        if (origin != null) accents.loadForOrigin(origin)
        val back = beforeAdding
        beforeAdding = null
        if (back != null) {
            publish(back)
        } else {
            start()
        }
    }

    fun switchTo(origin: String) {
        val key = originKey(origin)
        if (store.activeOrigin != key) {
            store.setOfflineMode(false)
        }
        candidateOrigin = null
        candidateConfig = null
        candidateName = null
        beforeAdding = null
        store.setActive(key)
        rebindActiveApi()
        start()
    }

    suspend fun removeServer(origin: String) {
        val key = originKey(origin)
        if (key in removingOrigins) return
        removingOrigins = removingOrigins + key
        publish(_state.value.auth)
        try {
            val token = store.tokenOf(key)
            val tempApi = buildBoundApi(
                client = httpClient,
                origin = key,
                userAgent = platform.device.userAgent,
                bearerToken = token,
                boundGeneration = generation,
                currentGeneration = { generation },
            )
            withTimeoutOrNull(8_000L) {
                runCatching { onBeforeRemoveServer(key, tempApi) }
            }
            if (!token.isNullOrEmpty()) {
                withTimeoutOrNull(10_000L) {
                    runCatching { tempApi.auth.signOut() }
                }
            }
            onCredentialsChanged(key, null)
            accents.clearOrigin(key)
            val wasActive = store.activeOrigin == key
            store.removeServer(key)
            if (store.servers.isEmpty()) {
                store.setOfflineMode(false)
            }
            if (wasActive) {
                rebindActiveApi()
                start()
            } else {
                publish(_state.value.auth)
            }
        } finally {
            removingOrigins = removingOrigins - key
            publish(_state.value.auth)
        }
    }

    suspend fun signOut() {
        val origin = store.activeOrigin ?: return
        val api = activeApi
        if (api != null && store.tokenOf(origin) != null) {
            withTimeoutOrNull(5_000L) {
                runCatching { api.auth.signOut() }
            }
        }
        clearToken(origin)
        start()
    }

    fun setOfflineMode(on: Boolean) {
        if (platform.device.isTv) {
            store.setOfflineMode(false)
            return
        }
        store.setOfflineMode(on)
        val origin = store.activeOrigin
        if (on && origin != null) {
            val user = currentLastUser(origin)
            if (user != null) {
                publish(AuthState.Offline(displayOf(origin), user))
                return
            }
        }
        start()
    }

    fun enterOfflineMode() {
        setOfflineMode(true)
    }

    fun activeSignInOrigin(): String? = candidateOrigin ?: store.activeOrigin

    suspend fun browserSignIn(): SignInResult {
        val authBefore = _state.value.auth
        if (authBefore !is AuthState.SignedOut) return SignInResult.Cancelled
        val targetOrigin = activeSignInOrigin() ?: return SignInResult.Cancelled
        val pkce = BrowserPkceRequest.create()
        val api = plainApiFor(targetOrigin)
        val authorizeUrl = api.paths.authorize(
            redirectUri = BrowserPkceRequest.REDIRECT_URI,
            state = pkce.state,
            codeChallenge = pkce.challenge,
            platform = platform.device.platform.wire,
            deviceName = platform.device.name,
        ).toString()

        val callbackRaw = try {
            platform.browserAuth.authenticate(authorizeUrl, BrowserPkceRequest.CALLBACK_SCHEME)
        } catch (cause: Throwable) {
            return SignInResult.Failure(SignInErrorKind.FAILED, cause)
        } ?: return SignInResult.Cancelled

        val callbackUrl = runCatching { Url(callbackRaw) }.getOrNull()
            ?: return SignInResult.Failure(SignInErrorKind.WRONG_STATE)
        if (!BrowserPkceRequest.isValidCallback(callbackUrl)) {
            return SignInResult.Failure(SignInErrorKind.WRONG_STATE)
        }
        val stateParam = callbackUrl.parameters["state"]
        val codeParam = callbackUrl.parameters["code"]
        if (stateParam != pkce.state || codeParam.isNullOrBlank()) {
            return SignInResult.Failure(SignInErrorKind.WRONG_STATE)
        }

        return try {
            val session = api.auth.app.token(code = codeParam, codeVerifier = pkce.verifier)
            if (_state.value.auth != authBefore) return SignInResult.Cancelled
            completeSignIn(targetOrigin, session)
            SignInResult.SignedIn
        } catch (cause: Throwable) {
            SignInResult.Failure(SignInErrorKind.FAILED, cause)
        }
    }

    fun completeSignIn(origin: String, session: AppSession) {
        val key = originKey(origin)
        val addingName = if (candidateOrigin == key) candidateName else null
        store.upsertServer(origin = key, name = addingName, user = session.user)
        store.setToken(key, session.token)
        store.setOfflineMode(false)
        store.setActive(key)
        candidateOrigin = null
        candidateConfig = null
        candidateName = null
        beforeAdding = null
        rebindActiveApi()
        onCredentialsChanged(key, session.token)
        publish(AuthState.SignedIn(displayOf(key), session.user))
        val api = activeApi
        if (api != null) {
            scope.launch {
                runCatching {
                    api.account.sessions.identify(ClientIdentity(name = platform.device.clientName))
                }
            }
            scope.launch {
                runCatching {
                    val cfg = api.auth.config()
                    accents.saveForOrigin(key, cfg.themeAccents)
                }
            }
        }
    }

    fun updateUser(user: User) {
        val origin = store.activeOrigin ?: return
        store.upsertServer(origin = origin, user = user)
        val auth = _state.value.auth
        if (auth is AuthState.SignedIn) {
            publish(AuthState.SignedIn(auth.server, user))
        }
    }

    suspend fun refreshUser(): User? {
        val origin = store.activeOrigin ?: return null
        val api = activeApi ?: return null
        val res = runCatching { api.auth.session() }.getOrNull() ?: return null
        val user = res.user ?: return null
        updateUser(user)
        return user
    }

    private fun clearToken(origin: String) {
        store.setOfflineMode(false)
        store.setToken(origin, null)
        store.clearUser(origin)
        onCredentialsChanged(origin, null)
        rebindActiveApi()
    }

    private fun rebindActiveApi() {
        generation++
        val origin = store.activeOrigin
        if (origin == null) {
            activeApi = null
            return
        }
        val boundGen = generation
        activeApi = buildBoundApi(
            client = httpClient,
            origin = origin,
            userAgent = platform.device.userAgent,
            bearerToken = store.tokenOf(origin),
            boundGeneration = boundGen,
            currentGeneration = { generation },
        )
    }

    private fun isCurrent(madeGen: Long, mine: Long): Boolean =
        generation == madeGen && checkId == mine

    private fun buildState(auth: AuthState): SessionState {
        val origin = store.activeOrigin
        return SessionState(
            auth = auth,
            version = generation,
            activeOrigin = origin,
            servers = store.servers,
            offlineMode = store.offlineMode && !platform.device.isTv,
            removing = removingOrigins,
            api = activeApi,
            lastUser = currentLastUser(origin),
        )
    }

    private fun publish(auth: AuthState) {
        _state.value = buildState(auth)
    }
}
