package io.github.zekurio.matinee

import io.github.zekurio.matinee.api.AuthConfig
import io.github.zekurio.matinee.api.LibraryPreferences
import io.github.zekurio.matinee.api.LoginBackdrop
import io.github.zekurio.matinee.api.ProfileSharing
import io.github.zekurio.matinee.api.ThemeAccents
import io.github.zekurio.matinee.api.User
import io.github.zekurio.matinee.core.AuthState
import io.github.zekurio.matinee.core.BrowserPkceRequest
import io.github.zekurio.matinee.core.ServerAccentsStore
import io.github.zekurio.matinee.core.SessionController
import io.github.zekurio.matinee.core.SessionStore
import io.github.zekurio.matinee.core.Unreachability
import io.github.zekurio.matinee.navigation.HandsetTab
import io.github.zekurio.matinee.navigation.MatineeRouter
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.navigation.TvDestination
import io.github.zekurio.matinee.platform.DeviceFacts
import io.github.zekurio.matinee.platform.DevicePlatform
import io.github.zekurio.matinee.platform.InMemoryKeyValueStore
import io.github.zekurio.matinee.platform.SecretStore
import io.github.zekurio.matinee.platform.SecretStoreException
import io.github.zekurio.matinee.platform.StubPlatformServices
import io.ktor.client.HttpClient
import io.ktor.client.engine.mock.MockEngine
import io.ktor.client.engine.mock.respond
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.http.Url
import io.ktor.http.headersOf
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

private class FlakySecretStore : SecretStore {
    val backing = LinkedHashMap<String, String>()
    var failReads = false

    override fun read(key: String): String? {
        if (failReads) throw SecretStoreException("keystore locked")
        return backing[key]
    }

    override fun write(key: String, value: String?) {
        if (value == null) backing.remove(key) else backing[key] = value
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class SessionAndAuthTest {
    private val sampleUser = User(
        id = "u1",
        username = "alex",
        displayName = "Alex",
        role = "member",
        permissions = listOf("library:read"),
        avatarUrl = null,
        avatarSource = "initials",
        playback = null,
        library = LibraryPreferences(showSpecials = false),
        sharing = ProfileSharing(favorites = true, stats = true),
    )

    private val sampleConfig = AuthConfig(
        setup = null,
        passkeys = true,
        passkeySignUp = false,
        oidc = null,
        themeAccents = ThemeAccents(light = null, dark = null),
        loginBackdrop = LoginBackdrop(enabled = false, artwork = "backdrops", blur = 0, fade = 50),
    )

    @Test
    fun unreadableKeystoreNeverWipesSavedTokenAndRecoversOnRetry() = runTest(UnconfinedTestDispatcher()) {
        val prefs = InMemoryKeyValueStore()
        val secrets = FlakySecretStore()

        val initialStore = SessionStore(prefs, secrets)
        initialStore.upsertServer("https://home.example.com/", user = sampleUser)
        initialStore.setActive("https://home.example.com/")
        initialStore.setToken("https://home.example.com/", "persisted-token")

        secrets.failReads = true
        val lockedStore = SessionStore(prefs, secrets)
        assertTrue(lockedStore.isUnreadable("https://home.example.com/"))
        assertNull(lockedStore.tokenOf("https://home.example.com/"))
        assertEquals("persisted-token", secrets.backing.values.single())

        val engine = MockEngine { req ->
            when (req.url.encodedPath) {
                "/api/v1/auth/session" -> respond(
                    content = """{"user":${sampleUser.toJson()}}""",
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                )
                "/api/v1/auth/config" -> respond(
                    content = sampleConfig.toJson().toString(),
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                )
                else -> respond("{}", HttpStatusCode.OK)
            }
        }
        val controller = SessionController(
            store = lockedStore,
            httpClient = HttpClient(engine),
            platform = StubPlatformServices(keyValue = prefs, secrets = secrets),
            accents = ServerAccentsStore(prefs),
            scope = backgroundScope,
        )
        val firstSettled = controller.state.first { it.auth !is AuthState.Connecting }.auth
        val unreachable = assertIs<AuthState.Unreachable>(firstSettled)
        assertEquals(Unreachability.UNREADABLE_SESSION, unreachable.reason)
        assertEquals("persisted-token", secrets.backing.values.single())

        secrets.failReads = false
        controller.retry()
        val recovered = controller.state.first { it.auth is AuthState.SignedIn }.auth
        val signedIn = assertIs<AuthState.SignedIn>(recovered)
        assertEquals("alex", signedIn.user.username)
        assertEquals("persisted-token", lockedStore.tokenOf("https://home.example.com/"))
    }

    @Test
    fun explicitServerRejectionClearsTokenAndTransitionsToSignedOut() = runTest(UnconfinedTestDispatcher()) {
        val prefs = InMemoryKeyValueStore()
        val secrets = FlakySecretStore()
        val store = SessionStore(prefs, secrets)
        store.upsertServer("https://home.example.com/", user = sampleUser)
        store.setActive("https://home.example.com/")
        store.setToken("https://home.example.com/", "revoked-token")

        val engine = MockEngine { req ->
            when (req.url.encodedPath) {
                "/api/v1/auth/session" -> respond(
                    content = """{"user":null}""",
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                )
                "/api/v1/auth/config" -> respond(
                    content = sampleConfig.toJson().toString(),
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                )
                else -> respond("{}", HttpStatusCode.OK)
            }
        }
        val controller = SessionController(
            store = store,
            httpClient = HttpClient(engine),
            platform = StubPlatformServices(keyValue = prefs, secrets = secrets),
            accents = ServerAccentsStore(prefs),
            scope = backgroundScope,
        )
        val settled = controller.state.first { it.auth !is AuthState.Connecting }.auth
        assertIs<AuthState.SignedOut>(settled)
        assertNull(store.tokenOf("https://home.example.com/"))
        assertTrue(secrets.backing.isEmpty())
    }

    @Test
    fun tvNeverStartsInOfflineMode() = runTest(UnconfinedTestDispatcher()) {
        val prefs = InMemoryKeyValueStore()
        val secrets = FlakySecretStore()
        val store = SessionStore(prefs, secrets)
        store.upsertServer("https://home.example.com/", user = sampleUser)
        store.setActive("https://home.example.com/")
        store.setToken("https://home.example.com/", "tv-token")
        store.setOfflineMode(true)

        val engine = MockEngine { req ->
            when (req.url.encodedPath) {
                "/api/v1/auth/session" -> respond(
                    content = """{"user":${sampleUser.toJson()}}""",
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                )
                "/api/v1/auth/config" -> respond(
                    content = sampleConfig.toJson().toString(),
                    status = HttpStatusCode.OK,
                    headers = headersOf(HttpHeaders.ContentType, ContentType.Application.Json.toString()),
                )
                else -> respond("{}", HttpStatusCode.OK)
            }
        }
        val tvPlatform = StubPlatformServices(
            device = DeviceFacts.fallback.copy(platform = DevicePlatform.ANDROID_TV),
            keyValue = prefs,
            secrets = secrets,
        )
        val controller = SessionController(
            store = store,
            httpClient = HttpClient(engine),
            platform = tvPlatform,
            accents = ServerAccentsStore(prefs),
            scope = backgroundScope,
        )
        val settled = controller.state.first { it.auth !is AuthState.Connecting }.auth
        assertIs<AuthState.SignedIn>(settled)
        assertFalse(store.offlineMode)
    }

    @Test
    fun browserPkceCallbackValidation() {
        assertTrue(BrowserPkceRequest.isValidCallback(Url("matinee://auth/callback?code=abc&state=xyz")))
        assertFalse(BrowserPkceRequest.isValidCallback(Url("https://auth/callback?code=abc")))
        assertFalse(BrowserPkceRequest.isValidCallback(Url("matinee://other/callback?code=abc")))
        assertFalse(BrowserPkceRequest.isValidCallback(Url("matinee://auth/other?code=abc")))
    }

    @Test
    fun routerEnforcesTvDrawerBackRulesAndHandsetOfflineAndAddServerRestore() {
        val tvRouter = MatineeRouter(isTv = true)
        tvRouter.onAuthChanged(AuthState.SignedIn("https://s", sampleUser))

        // On Home with drawer closed -> Back opens drawer.
        assertTrue(tvRouter.handleBack())
        assertTrue(tvRouter.state.value.tvDrawerOpen)

        // On Home with drawer open -> Back returns false (exit app).
        assertFalse(tvRouter.handleBack())

        // Pushing a title and player: Back from Play pops Play directly.
        tvRouter.setTvDrawerOpen(false)
        tvRouter.selectTvDestination(TvDestination.MOVIES)
        tvRouter.push(Route.TitleDetail("t1"))
        tvRouter.push(Route.Play("item1"))
        assertTrue(tvRouter.handleBack())
        assertEquals(Route.TitleDetail("t1"), tvRouter.state.value.currentTvRoute)
        assertFalse(tvRouter.state.value.tvDrawerOpen)

        // Handset router: going offline from Media/Explore returns to Home; cancelling Add Server restores exact stack.
        val handset = MatineeRouter(isTv = false)
        val signedIn = AuthState.SignedIn("https://s", sampleUser)
        handset.onAuthChanged(signedIn)
        handset.selectTab(HandsetTab.EXPLORE)
        handset.push(Route.TitleDetail("t42"))

        // Enter Add Server (canCancel = true), then cancel back to same SignedIn state.
        handset.onAuthChanged(AuthState.NoServer(canCancel = true))
        assertEquals(Route.Connect, handset.state.value.currentHandsetRoute)
        handset.onAuthChanged(signedIn)
        assertEquals(Route.TitleDetail("t42"), handset.state.value.currentHandsetRoute)
        assertEquals(HandsetTab.EXPLORE, handset.state.value.activeTab)

        // Drop overlays and go offline while on Explore -> redirects to Home.
        handset.selectTab(HandsetTab.EXPLORE)
        handset.onAuthChanged(AuthState.Offline("https://s", sampleUser))
        assertEquals(HandsetTab.HOME, handset.state.value.activeTab)
    }
}
