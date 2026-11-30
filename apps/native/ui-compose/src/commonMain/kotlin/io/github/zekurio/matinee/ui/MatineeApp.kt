package io.github.zekurio.matinee.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.Permission
import io.github.zekurio.matinee.core.AuthState
import io.github.zekurio.matinee.core.can
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.AccentPair
import io.github.zekurio.matinee.ui.kit.DynamicPalettePair
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.MatineeThemeProvider
import io.github.zekurio.matinee.ui.kit.MobileTabBar
import io.github.zekurio.matinee.ui.kit.ThemePreferences
import io.github.zekurio.matinee.ui.kit.ToastHost
import io.github.zekurio.matinee.ui.media.ProvideArtworkEnvironment
import io.github.zekurio.matinee.ui.player.PlayerScreen
import io.github.zekurio.matinee.ui.screens.BrowseScreen
import io.github.zekurio.matinee.ui.screens.CatalogBrowseScreen
import io.github.zekurio.matinee.ui.screens.CatalogScreen
import io.github.zekurio.matinee.ui.screens.ConnectScreen
import io.github.zekurio.matinee.ui.screens.ConnectingScreen
import io.github.zekurio.matinee.ui.screens.DownloadsScreen
import io.github.zekurio.matinee.ui.screens.EpisodeScreen
import io.github.zekurio.matinee.ui.screens.ExploreScreen
import io.github.zekurio.matinee.ui.screens.FavoritesScreen
import io.github.zekurio.matinee.ui.screens.FolderPickerScreen
import io.github.zekurio.matinee.ui.screens.HomeScreen
import io.github.zekurio.matinee.ui.screens.IdentifyScreen
import io.github.zekurio.matinee.ui.screens.ImagesScreen
import io.github.zekurio.matinee.ui.screens.LibraryEditorScreen
import io.github.zekurio.matinee.ui.screens.LicenseTextScreen
import io.github.zekurio.matinee.ui.screens.LinkDeviceScreen
import io.github.zekurio.matinee.ui.screens.MediaScreen
import io.github.zekurio.matinee.ui.screens.PersonScreen
import io.github.zekurio.matinee.ui.screens.ProfileScreen
import io.github.zekurio.matinee.ui.screens.RecentScreen
import io.github.zekurio.matinee.ui.screens.RequestsScreen
import io.github.zekurio.matinee.ui.screens.SearchScreen
import io.github.zekurio.matinee.ui.screens.SeasonScreen
import io.github.zekurio.matinee.ui.screens.SettingsPageScreen
import io.github.zekurio.matinee.ui.screens.SettingsScreen
import io.github.zekurio.matinee.ui.screens.SignInScreen
import io.github.zekurio.matinee.ui.screens.StatisticsScreen
import io.github.zekurio.matinee.ui.screens.TitleScreen
import io.github.zekurio.matinee.ui.screens.TvDiscoverScreen
import io.github.zekurio.matinee.ui.screens.TvHomeScreen
import io.github.zekurio.matinee.ui.screens.TvMediaGridScreen
import io.github.zekurio.matinee.ui.screens.TvProfileScreen
import io.github.zekurio.matinee.ui.screens.TvRequestsScreen
import io.github.zekurio.matinee.ui.screens.TvSettingsScreen
import io.github.zekurio.matinee.ui.screens.TvTitleScreen
import io.github.zekurio.matinee.ui.screens.UnreachableScreen
import io.github.zekurio.matinee.ui.screens.UserProfileScreen
import io.github.zekurio.matinee.ui.tv.TvClock
import io.github.zekurio.matinee.ui.tv.TvDrawer

/**
 * Root Compose Multiplatform application shared across Android, Android TV, iOS, iPadOS, and tvOS.
 * Only platform cores (players, downloads, keystore/keychain, watch-next, display, camera) differ
 * behind [AppGraph.platform].
 */
@Composable
fun MatineeApp(
    graph: AppGraph,
    dynamicPalette: DynamicPalettePair? = null,
    onExitApp: () -> Unit = {},
) {
    val isTv = graph.platform.device.isTv
    val sessionState by graph.session.state.collectAsState()
    val routerState by graph.router.state.collectAsState()
    val localeOverride by graph.localeStore.override.collectAsState()
    val serverAccents by graph.accentsStore.accents.collectAsState()
    val currentToast by graph.toasts.active.collectAsState()
    val activeStrings = remember(localeOverride) { graph.localeStore.strings }

    var themePrefs by remember {
        mutableStateOf(ThemePreferences.decode(graph.platform.keyValue.getString(ThemePreferences.STORAGE_KEY)))
    }
    var previewLightAccent by remember { mutableStateOf<String?>(null) }
    var previewDarkAccent by remember { mutableStateOf<String?>(null) }

    val effectiveAccents = AccentPair(
        light = previewLightAccent ?: serverAccents?.light,
        dark = previewDarkAccent ?: serverAccents?.dark,
    )

    // Apple TV Menu/Back should only leave the app on Home when the drawer is open (or auth routes).
    LaunchedEffect(isTv, routerState.authRoute, routerState.tvStack.size, routerState.tvDrawerOpen) {
        if (isTv) {
            val leaves = routerState.authRoute != null || (routerState.tvStack.size <= 1 && routerState.tvDrawerOpen)
            graph.platform.setAppleTvBackLeavesApp(leaves)
        }
    }

    ProvideArtworkEnvironment(
        paths = sessionState.api?.paths,
        session = graph.session,
        httpClient = graph.httpClient,
    ) {
        MatineeThemeProvider(
            preferences = themePrefs,
            strings = activeStrings,
            isTv = isTv,
            accents = effectiveAccents,
            dynamicPalette = dynamicPalette,
        ) {
            val currentRoute = if (isTv) routerState.currentTvRoute else routerState.currentHandsetRoute
            val isPlayer = currentRoute is Route.Play
            val rootBg = if (isPlayer) Color.Transparent else MatineeTheme.colors.background

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(rootBg)
                    .onPreviewKeyEvent { ev ->
                        if (isTv && !isPlayer && ev.type == KeyEventType.KeyUp && (ev.key == Key.Back || ev.key == Key.Escape)) {
                            if (!graph.router.handleBack()) {
                                onExitApp()
                            }
                            true
                        } else {
                            false
                        }
                    },
            ) {
                when (val route = currentRoute) {
                    Route.Connect -> {
                        val canCancel = (sessionState.auth as? AuthState.NoServer)?.canCancel == true
                        ConnectScreen(graph = graph, canCancel = canCancel, isTv = isTv)
                    }
                    Route.Connecting -> {
                        val srv = (sessionState.auth as? AuthState.Connecting)?.server.orEmpty()
                        ConnectingScreen(server = srv)
                    }
                    Route.Unreachable -> {
                        val unreachable = sessionState.auth as? AuthState.Unreachable
                        if (unreachable != null) {
                            UnreachableScreen(graph = graph, state = unreachable, isTv = isTv)
                        }
                    }
                    Route.SignIn -> {
                        val signedOut = sessionState.auth as? AuthState.SignedOut
                        if (signedOut != null) {
                            SignInScreen(
                                graph = graph,
                                server = signedOut.server,
                                config = signedOut.config,
                                adding = signedOut.adding,
                                isTv = isTv,
                            )
                        }
                    }
                    is Route.Play -> {
                        PlayerScreen(
                            graph = graph,
                            itemId = route.itemId,
                            startAt = route.startAt,
                            onBack = { graph.router.handleBack() },
                            onSwitchItem = { nextId -> graph.router.replaceTop(Route.Play(nextId)) },
                        )
                    }
                    else -> {
                        if (isTv) {
                            TvShell(
                                graph = graph,
                                route = route,
                                drawerOpen = routerState.tvDrawerOpen,
                                activeDestination = routerState.tvDestination,
                                onNavigate = { graph.router.push(it) },
                                onBack = { graph.router.handleBack() },
                            )
                        } else {
                            HandsetShell(
                                graph = graph,
                                route = route,
                                activeTab = routerState.activeTab,
                                showTabBar = routerState.overlayStack.isEmpty(),
                                themePrefs = themePrefs,
                                hasDynamicColor = dynamicPalette != null,
                                onUpdateTheme = { next ->
                                    themePrefs = next
                                    graph.platform.keyValue.putString(ThemePreferences.STORAGE_KEY, next.encode())
                                },
                                onPreviewBranding = { l, d ->
                                    previewLightAccent = l
                                    previewDarkAccent = d
                                },
                                onNavigate = { graph.router.push(it) },
                                onBack = { graph.router.handleBack() },
                            )
                        }
                    }
                }

                ToastHost(
                    toast = currentToast,
                    onAction = { id -> graph.toasts.triggerAction(id) },
                    onDismiss = { id -> graph.toasts.dismiss(id) },
                    isTv = isTv,
                    modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = if (!isTv && routerState.overlayStack.isEmpty()) 76.dp else 20.dp),
                )
            }
        }
    }
}

@Composable
private fun HandsetShell(
    graph: AppGraph,
    route: Route,
    activeTab: io.github.zekurio.matinee.navigation.HandsetTab,
    showTabBar: Boolean,
    themePrefs: ThemePreferences,
    hasDynamicColor: Boolean,
    onUpdateTheme: (ThemePreferences) -> Unit,
    onPreviewBranding: (String?, String?) -> Unit,
    onNavigate: (Route) -> Unit,
    onBack: () -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val showExplore = can(st.currentUser, Permission.catalogRead)

    Column(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.weight(1f)) {
            when (route) {
                Route.Home -> HomeScreen(graph = graph, onNavigate = onNavigate)
                is Route.Media -> MediaScreen(
                    graph = graph,
                    initialKind = route.initialKind,
                    initialLibraryId = route.initialLibraryId,
                    sortNewest = route.sortNewest,
                    onNavigate = onNavigate,
                )
                Route.Downloads -> DownloadsScreen(graph = graph, onNavigate = onNavigate)
                Route.Explore, Route.Discover -> ExploreScreen(graph = graph, onNavigate = onNavigate)
                Route.Search -> SearchScreen(graph = graph, onBack = onBack, onNavigate = onNavigate)
                Route.Favorites -> FavoritesScreen(graph = graph, username = null, onBack = onBack, onNavigate = onNavigate)
                Route.Recent -> RecentScreen(graph = graph, username = null, onBack = onBack, onNavigate = onNavigate)
                Route.Profile -> ProfileScreen(graph = graph, onBack = onBack, onNavigate = onNavigate)
                Route.Statistics -> StatisticsScreen(graph = graph, onBack = onBack)
                is Route.TitleDetail -> TitleScreen(graph = graph, titleId = route.titleId, onBack = onBack, onNavigate = onNavigate)
                is Route.SeasonDetail -> SeasonScreen(graph = graph, titleId = route.titleId, seasonNumber = route.season, onBack = onBack, onNavigate = onNavigate)
                is Route.EpisodeDetail -> EpisodeScreen(graph = graph, itemId = route.itemId, onBack = onBack, onNavigate = onNavigate)
                is Route.Person -> PersonScreen(graph = graph, name = route.name, tmdbId = route.tmdbId, onBack = onBack, onNavigate = onNavigate)
                is Route.Browse -> BrowseScreen(graph = graph, genre = route.genre, studio = route.studio, onBack = onBack, onNavigate = onNavigate)
                is Route.DownloadsShow -> DownloadsScreen(graph = graph, onNavigate = onNavigate)
                is Route.UserProfile -> UserProfileScreen(graph = graph, username = route.username, onBack = onBack, onNavigate = onNavigate)
                is Route.UserFavorites -> FavoritesScreen(graph = graph, username = route.username, onBack = onBack, onNavigate = onNavigate)
                is Route.UserRecent -> RecentScreen(graph = graph, username = route.username, onBack = onBack, onNavigate = onNavigate)
                is Route.CatalogDetail -> CatalogScreen(graph, route.kind, route.provider, route.providerId, route.libraryId, onBack, onNavigate)
                is Route.CatalogBrowse -> CatalogBrowseScreen(graph, route.kind, route.sort, onBack, onNavigate)
                is Route.Requests -> RequestsScreen(graph, initialQueue = route.queue, onBack = onBack, onNavigate = onNavigate)
                is Route.Identify -> IdentifyScreen(graph, route.titleId, onBack)
                is Route.Images -> ImagesScreen(graph, route.titleId, route.season, route.episode, onBack)
                is Route.Settings -> SettingsScreen(graph, themePrefs, onUpdateTheme, onBack, onNavigate)
                is Route.SettingsPage -> SettingsPageScreen(graph, route.pageKey, themePrefs, hasDynamicColor, onUpdateTheme, onPreviewBranding, onBack, onNavigate)
                is Route.LicenseText -> LicenseTextScreen(route.packageName, onBack)
                Route.LinkDevice -> LinkDeviceScreen(graph, onBack)
                is Route.LibraryEditor -> LibraryEditorScreen(graph, route.libraryId, onBack, onNavigate)
                is Route.FolderPicker -> FolderPickerScreen(graph, route.initialPath, onBack)
                is Route.ConnectionEditor, is Route.UserAccess, is Route.AccessGroup -> onBack()
                else -> HomeScreen(graph = graph, onNavigate = onNavigate)
            }
        }
        if (showTabBar) {
            MobileTabBar(
                activeTab = activeTab,
                offline = st.isOffline,
                showExplore = showExplore,
                onSelect = { graph.router.selectTab(it) },
            )
        }
    }
}

@Composable
private fun TvShell(
    graph: AppGraph,
    route: Route,
    drawerOpen: Boolean,
    activeDestination: io.github.zekurio.matinee.navigation.TvDestination,
    onNavigate: (Route) -> Unit,
    onBack: () -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val showDiscover = can(st.currentUser, Permission.catalogRead)

    Box(modifier = Modifier.fillMaxSize()) {
        Row(modifier = Modifier.fillMaxSize()) {
            TvDrawer(
                expanded = drawerOpen,
                active = activeDestination,
                showDiscover = showDiscover,
                userName = st.currentUser?.displayName ?: st.currentUser?.username,
                onSelect = { graph.router.selectTvDestination(it) },
                onExpandChange = { graph.router.setTvDrawerOpen(it) },
            )
            Box(modifier = Modifier.weight(1f).fillMaxSize()) {
                when (route) {
                    Route.Home -> TvHomeScreen(graph = graph, onNavigate = onNavigate)
                    is Route.Media -> TvMediaGridScreen(graph, route.initialKind, route.initialLibraryId, onNavigate)
                    Route.Favorites -> FavoritesScreen(graph, username = null, onBack = onBack, onNavigate = onNavigate)
                    Route.Recent -> RecentScreen(graph, username = null, onBack = onBack, onNavigate = onNavigate)
                    Route.Search -> SearchScreen(graph, onBack = onBack, onNavigate = onNavigate)
                    Route.Discover, Route.Explore -> TvDiscoverScreen(graph, onNavigate)
                    is Route.TitleDetail -> TvTitleScreen(graph, route.titleId, onNavigate)
                    is Route.SeasonDetail -> SeasonScreen(graph, route.titleId, route.season, onBack, onNavigate)
                    is Route.EpisodeDetail -> EpisodeScreen(graph, route.itemId, onBack, onNavigate)
                    is Route.Person -> PersonScreen(graph, route.name, route.tmdbId, onBack, onNavigate)
                    is Route.Browse -> BrowseScreen(graph, route.genre, route.studio, onBack, onNavigate)
                    is Route.CatalogDetail -> CatalogScreen(graph, route.kind, route.provider, route.providerId, route.libraryId, onBack, onNavigate)
                    is Route.CatalogBrowse -> CatalogBrowseScreen(graph, route.kind, route.sort, onBack, onNavigate)
                    is Route.Requests -> TvRequestsScreen(graph, onNavigate)
                    Route.Profile -> TvProfileScreen(graph, onNavigate)
                    is Route.Settings, is Route.SettingsPage -> TvSettingsScreen(graph)
                    else -> TvHomeScreen(graph = graph, onNavigate = onNavigate)
                }
            }
        }
        TvClock(modifier = Modifier.align(Alignment.TopEnd).padding(top = 18.dp, end = 24.dp))
    }
}
