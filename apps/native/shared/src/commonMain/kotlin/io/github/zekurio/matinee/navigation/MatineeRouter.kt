package io.github.zekurio.matinee.navigation

import io.github.zekurio.matinee.core.AuthState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class RouterState(
    val authRoute: Route? = Route.Connecting,
    val activeTab: HandsetTab = HandsetTab.HOME,
    val mediaPreset: Route.Media = Route.Media(),
    val overlayStack: List<Route> = emptyList(),
    val tvDestination: TvDestination = TvDestination.HOME,
    val tvStack: List<Route> = listOf(Route.Home),
    val tvDrawerOpen: Boolean = false,
    val tabReselectTick: Long = 0L,
    val folderPickerResult: String? = null,
) {
    val currentHandsetRoute: Route
        get() = authRoute ?: overlayStack.lastOrNull() ?: when (activeTab) {
            HandsetTab.HOME -> Route.Home
            HandsetTab.MEDIA -> mediaPreset
            HandsetTab.DOWNLOADS -> Route.Downloads
            HandsetTab.EXPLORE -> Route.Explore
        }

    val currentTvRoute: Route
        get() = authRoute ?: tvStack.lastOrNull() ?: Route.Home
}

class MatineeRouter(private val isTv: Boolean) {
    private val _state = MutableStateFlow(RouterState())
    val state: StateFlow<RouterState> = _state.asStateFlow()

    private var savedBeforeAdd: RouterState? = null
    private var savedAuthBeforeAdd: AuthState? = null
    private var lastAuth: AuthState? = null

    fun onAuthChanged(auth: AuthState) {
        val before = lastAuth
        lastAuth = auth
        val target = authTargetRoute(auth)

        if (auth is AuthState.NoServer && auth.canCancel && (before is AuthState.SignedIn || before is AuthState.Offline)) {
            savedBeforeAdd = _state.value
            savedAuthBeforeAdd = before
        }

        if (target == null) {
            val restored = savedBeforeAdd
            val sameSession = savedAuthBeforeAdd == auth
            savedBeforeAdd = null
            savedAuthBeforeAdd = null
            if (restored != null && sameSession) {
                _state.value = restored.copy(authRoute = null)
                return
            }
            var next = _state.value.copy(authRoute = null)
            // Going offline while on Media or Explore redirects to Home.
            if (auth is AuthState.Offline && !isTv && (next.activeTab == HandsetTab.MEDIA || next.activeTab == HandsetTab.EXPLORE)) {
                next = next.copy(activeTab = HandsetTab.HOME)
            }
            _state.value = next
        } else {
            _state.value = _state.value.copy(authRoute = target, tvDrawerOpen = false)
        }
    }

    fun selectTab(tab: HandsetTab) {
        val st = _state.value
        if (st.activeTab == tab && st.overlayStack.isEmpty()) {
            _state.value = st.copy(tabReselectTick = st.tabReselectTick + 1L)
        } else {
            _state.value = st.copy(activeTab = tab, overlayStack = emptyList())
        }
    }

    fun openMediaLibrary(libraryId: String?, kind: String? = null, sortNewest: Boolean = false) {
        _state.value = _state.value.copy(
            activeTab = HandsetTab.MEDIA,
            mediaPreset = Route.Media(initialKind = kind, initialLibraryId = libraryId, sortNewest = sortNewest),
            overlayStack = emptyList(),
        )
    }

    fun selectTvDestination(destination: TvDestination) {
        val route = when (destination) {
            TvDestination.HOME -> Route.Home
            TvDestination.SEARCH -> Route.Search
            TvDestination.FAVORITES -> Route.Favorites
            TvDestination.DISCOVER -> Route.Discover
            TvDestination.MOVIES -> Route.movies()
            TvDestination.SHOWS -> Route.shows()
            TvDestination.PROFILE -> Route.Profile
            TvDestination.SETTINGS -> Route.Settings()
        }
        val stack = if (route == Route.Home) listOf(Route.Home) else listOf(Route.Home, route)
        _state.value = _state.value.copy(
            tvDestination = destination,
            tvStack = stack,
            tvDrawerOpen = false,
        )
    }

    fun setTvDrawerOpen(open: Boolean) {
        _state.value = _state.value.copy(tvDrawerOpen = open)
    }

    fun push(route: Route) {
        if (route.isAuthRoute) return
        val st = _state.value
        if (isTv) {
            _state.value = st.copy(tvStack = st.tvStack + route, tvDrawerOpen = false)
        } else {
            when (route) {
                Route.Home -> selectTab(HandsetTab.HOME)
                Route.Downloads -> selectTab(HandsetTab.DOWNLOADS)
                Route.Explore -> selectTab(HandsetTab.EXPLORE)
                is Route.Media -> openMediaLibrary(route.initialLibraryId, route.initialKind, route.sortNewest)
                else -> _state.value = st.copy(overlayStack = st.overlayStack + route)
            }
        }
    }

    fun replaceTop(route: Route) {
        if (route.isAuthRoute) return
        val st = _state.value
        if (isTv) {
            val base = if (st.tvStack.isNotEmpty()) st.tvStack.dropLast(1) else emptyList()
            _state.value = st.copy(tvStack = base + route, tvDrawerOpen = false)
        } else {
            val base = if (st.overlayStack.isNotEmpty()) st.overlayStack.dropLast(1) else emptyList()
            _state.value = st.copy(overlayStack = base + route)
        }
    }

    fun goHome() {
        if (isTv) {
            selectTvDestination(TvDestination.HOME)
        } else {
            _state.value = _state.value.copy(activeTab = HandsetTab.HOME, overlayStack = emptyList())
        }
    }

    fun deliverFolderPickerResult(path: String) {
        val st = _state.value
        _state.value = st.copy(
            overlayStack = st.overlayStack.dropLast(1),
            folderPickerResult = path,
        )
    }

    fun consumeFolderPickerResult(): String? {
        val res = _state.value.folderPickerResult ?: return null
        _state.value = _state.value.copy(folderPickerResult = null)
        return res
    }

    /**
     * Handles system/remote Back. Returns `true` if the app consumed Back,
     * `false` if the platform should exit the app.
     */
    fun handleBack(): Boolean {
        val st = _state.value
        if (st.authRoute != null) return false
        if (isTv) {
            val top = st.tvStack.lastOrNull() ?: Route.Home
            if (top is Route.Play) {
                _state.value = st.copy(tvStack = st.tvStack.dropLast(1).ifEmpty { listOf(Route.Home) })
                return true
            }
            if (st.tvDrawerOpen) {
                if (st.tvStack.size <= 1) {
                    // On Home with drawer open: Back exits the app.
                    return false
                }
                _state.value = st.copy(tvDrawerOpen = false)
                return true
            }
            if (st.tvStack.size > 1) {
                val popped = st.tvStack.dropLast(1)
                val dest = destinationFor(popped.lastOrNull())
                _state.value = st.copy(tvStack = popped, tvDestination = dest ?: st.tvDestination)
                return true
            }
            // On Home with drawer closed: Back opens the drawer.
            _state.value = st.copy(tvDrawerOpen = true)
            return true
        }

        if (st.overlayStack.isNotEmpty()) {
            _state.value = st.copy(overlayStack = st.overlayStack.dropLast(1))
            return true
        }
        if (st.activeTab != HandsetTab.HOME) {
            _state.value = st.copy(activeTab = HandsetTab.HOME)
            return true
        }
        return false
    }

    private fun destinationFor(route: Route?): TvDestination? = when (route) {
        Route.Home -> TvDestination.HOME
        Route.Search -> TvDestination.SEARCH
        Route.Favorites -> TvDestination.FAVORITES
        Route.Discover -> TvDestination.DISCOVER
        is Route.Media -> if (route.initialKind == "show") TvDestination.SHOWS else TvDestination.MOVIES
        Route.Profile -> TvDestination.PROFILE
        is Route.Settings -> TvDestination.SETTINGS
        else -> null
    }
}
