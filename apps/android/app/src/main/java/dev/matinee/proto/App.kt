package dev.matinee.proto

import android.app.Activity
import android.content.pm.ActivityInfo
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.core.tween
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.VideoLibrary
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.ShortNavigationBar
import androidx.compose.material3.ShortNavigationBarItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.CatalogPick
import dev.matinee.core.CollectionSummary
import dev.matinee.core.LibraryInfo
import dev.matinee.core.OfflineProgressStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

enum class Tab(@androidx.annotation.StringRes val label: Int, val icon: ImageVector, val selectedIcon: ImageVector) {
    Home(R.string.nav_home, Icons.Outlined.Home, Icons.Filled.Home),
    Media(R.string.nav_media, Icons.Outlined.VideoLibrary, Icons.Filled.VideoLibrary),
    Explore(R.string.nav_explore, Icons.Outlined.Explore, Icons.Filled.Explore),
    Downloads(R.string.nav_downloads, Icons.Outlined.Download, Icons.Filled.Download),
}

sealed interface Route {
    data class TitlePage(val id: String) : Route
    data class EpisodePage(val itemId: String) : Route
    data class CatalogTitle(val pick: CatalogPick) : Route
    data class Player(val itemId: String, val local: DownloadEntry? = null) : Route
    data object Profile : Route
    data object Settings : Route
    data class Search(val scope: SearchScope) : Route
    data class Collection(val id: String, val name: String) : Route
    data class Library(val id: String, val name: String) : Route
    data class DownloadedShow(val titleId: String, val name: String) : Route
    data object AddServer : Route
}

/**
 * The app's one snackbar, for a message that should outlive the sheet or
 * page it came from, like a request's undo. A new message settles the one
 * showing.
 */
class AppSnackbar(val host: SnackbarHostState, private val scope: CoroutineScope) {
    fun show(message: String, action: String? = null, onAction: suspend () -> Unit = {}) {
        host.currentSnackbarData?.dismiss()
        scope.launch {
            val result = host.showSnackbar(
                message,
                actionLabel = action,
                duration = if (action != null) SnackbarDuration.Long else SnackbarDuration.Short,
            )
            if (result == SnackbarResult.ActionPerformed) onAction()
        }
    }
}

val LocalAppSnackbar = staticCompositionLocalOf<AppSnackbar> { error("No AppSnackbar") }

/** A route on the stack, with an id of its own so the same title opened twice keeps two states. */
private data class Page(val id: Int, val route: Route)

/**
 * The app for the active server and profile, or the way to add a server when
 * there's none. A switch of either rebuilds everything under it, so nothing of
 * the last one stays, and the new one fades in over it as a tab change does.
 * A profile that waits for its PIN asks for it in place of the app.
 */
@Composable
fun Root() {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        AnimatedContent(
            targetState = Accounts.activeKey?.let { (account, profile) -> Triple(account, profile, PhoneProfiles.generation) },
            modifier = Modifier.fillMaxSize(),
            transitionSpec = {
                ((fadeIn(tween(320, delayMillis = 120)) + scaleIn(tween(320, delayMillis = 120), initialScale = .97f)) togetherWith
                    fadeOut(tween(120))) using null
            },
            label = "account",
        ) { shown ->
            if (shown == null) {
                AddServerScreen(onBack = null)
            } else {
                // A sign-in kept from before may not know whose it is yet, or that its profile wants a PIN.
                val context = LocalContext.current
                LaunchedEffect(shown) {
                    Account.ensure()
                    Account.identifyClient(context, "Matinee Android")
                    OfflineProgressStore.syncActive()
                    if (!Account.locked) DownloadStore.resumeActive(context)
                }
                when {
                    Account.sessionExpired -> AddServerScreen(
                        onBack = null,
                        initialServer = Accounts.active?.url,
                        onSignedIn = { Account.sessionExpired = false },
                    )
                    Account.locked -> ProfileLockedScreen()
                    else -> App()
                }
            }
        }
    }
}

/** The shell: four tabs in a ShortNavigationBar; pages opened from a tab cover the bar. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun App() {
    var tab by rememberSaveable { mutableStateOf(Tab.Home) }
    val stack = remember { mutableStateListOf<Page>() }
    var nextId by remember { mutableStateOf(0) }
    // Each tab and each page keeps its scroll, search text, and picks while
    // something else covers it, and gets them back when it shows again.
    val saved = rememberSaveableStateHolder()
    val activity = LocalContext.current as Activity
    // One snackbar for the app, so a delete's undo still shows after the page it came from closes.
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val undo = remember(activity) { DownloadUndo(activity.applicationContext, snackbar, scope) }
    val appSnackbar = remember { AppSnackbar(snackbar, scope) }
    val push: (Route) -> Unit = { stack.add(Page(nextId++, it)) }
    val pop: () -> Unit = {
        // Leaving the player, the phone turns upright before the page under it
        // fades in, so that page never shows sideways for a moment.
        if (stack.last().route is Route.Player) uprightAgain(activity)
        saved.removeState("page:${stack.last().id}")
        stack.removeAt(stack.lastIndex)
    }

    BackHandler(enabled = stack.isNotEmpty()) { pop() }
    BackHandler(enabled = stack.isEmpty() && tab != Tab.Home) { tab = Tab.Home }

    // If the app restarted while adding a server in the browser, bring the sign-in screen back to consume it.
    LaunchedEffect(BrowserSignIn.callback) {
        if (BrowserSignIn.callback != null && stack.lastOrNull()?.route != Route.AddServer) {
            push(Route.AddServer)
        }
    }

    CompositionLocalProvider(LocalDownloadUndo provides undo, LocalAppSnackbar provides appSnackbar) {
    Box(Modifier.fillMaxSize()) {
    AnimatedContent(
        targetState = stack.lastOrNull(),
        modifier = Modifier.fillMaxSize(),
        transitionSpec = {
            val forward = (targetState?.id ?: -1) > (initialState?.id ?: -1)
            val leavingPlayer = initialState?.route is Route.Player
            val enteringPlayer = targetState?.route is Route.Player
            val spec = when {
                // Leaving the player drops its SurfaceView at once so it never overlaps
                // the returning page while orientation and system bars settle.
                leavingPlayer -> fadeIn(tween(180)) togetherWith ExitTransition.None
                // The player turns the phone, so it only fades.
                enteringPlayer -> fadeIn(tween(220)) togetherWith fadeOut(tween(120))
                // Material's shared axis: a page opens from the right and goes back to it.
                forward -> (slideInHorizontally(tween(350, easing = EmphasizedDecelerate)) { it / 6 } + fadeIn(tween(200, delayMillis = 60))) togetherWith
                    (slideOutHorizontally(tween(350, easing = EmphasizedAccelerate)) { -it / 10 } + fadeOut(tween(120)))
                else -> (slideInHorizontally(tween(350, easing = EmphasizedDecelerate)) { -it / 10 } + fadeIn(tween(200, delayMillis = 60))) togetherWith
                    (slideOutHorizontally(tween(300, easing = EmphasizedAccelerate)) { it / 6 } + fadeOut(tween(120)))
            }
            // Full-screen routes never animate their outer container size (default SizeTransform
            // springs between old and new bounds during orientation/insets changes).
            spec using null
        },
        label = "route",
    ) { page ->
        val route = page?.route
        saved.SaveableStateProvider(if (page == null) "tabs" else "page:${page.id}") {
        when (route) {
            null -> CompositionLocalProvider(LocalOpenProfile provides { push(Route.Profile) }) { Scaffold(
                containerColor = MaterialTheme.colorScheme.surface,
                snackbarHost = { SnackbarHost(snackbar) },
                bottomBar = {
                    ShortNavigationBar {
                        Tab.entries.forEach { t ->
                            ShortNavigationBarItem(
                                selected = t == tab,
                                onClick = { tab = t },
                                icon = { Icon(if (t == tab) t.selectedIcon else t.icon, contentDescription = null) },
                                label = { Text(androidx.compose.ui.res.stringResource(t.label)) },
                            )
                        }
                    }
                },
            ) { padding ->
                // Material's fade through: the old tab fades out fast, the new one
                // fades in and settles from slightly smaller.
                AnimatedContent(
                    targetState = tab,
                    modifier = Modifier.fillMaxSize(),
                    transitionSpec = {
                        ((fadeIn(tween(210, delayMillis = 90)) + scaleIn(tween(210, delayMillis = 90), initialScale = .96f)) togetherWith
                            fadeOut(tween(90))) using null
                    },
                    label = "tab",
                ) { shown ->
                    saved.SaveableStateProvider("tab:$shown") {
                        TabContent(
                            shown,
                            padding,
                            onOpenTitle = { push(Route.TitlePage(it)) },
                            onOpenCatalog = { push(Route.CatalogTitle(it)) },
                            onPlayLocal = { push(Route.Player(it.itemId, local = it)) },
                            onSearch = { push(Route.Search(it)) },
                            onOpenCollection = { push(Route.Collection(it.id, it.name)) },
                            onOpenLibrary = { push(Route.Library(it.id, it.name)) },
                            onOpenDownloadedShow = { id, name -> push(Route.DownloadedShow(id, name)) },
                            onBrowse = { tab = Tab.Media },
                        )
                    }
                }
            } }
            is Route.TitlePage -> TitleScreen(
                id = route.id,
                onBack = pop,
                onPlay = { itemId: String -> push(Route.Player(itemId)) },
                onOpenEpisode = { itemId: String -> push(Route.EpisodePage(itemId)) },
            )
            is Route.EpisodePage -> EpisodeScreen(id = route.itemId, onBack = pop, onPlay = { itemId: String -> push(Route.Player(itemId)) })
            is Route.CatalogTitle -> CatalogTitleScreen(pick = route.pick, onBack = pop, onOpenTitle = { push(Route.TitlePage(it)) })
            is Route.Player -> Landscape {
                // A film plays on black, so the player and its sheets stay dark in the light theme too.
                MatineeTheme(darkTheme = true) {
                    PlayerScreen(itemId = route.itemId, onBack = pop, local = route.local)
                }
            }
            Route.Profile -> Surface(color = MaterialTheme.colorScheme.surface) {
                ProfileScreen(
                    onBack = pop,
                    onOpenSettings = { push(Route.Settings) },
                    onOpenTitle = { push(Route.TitlePage(it)) },
                )
            }
            Route.Settings -> SettingsScreen(onBack = pop, onAddServer = { push(Route.AddServer) })
            Route.AddServer -> AddServerScreen(onBack = pop)
            is Route.Search -> SearchScreen(
                initialScope = route.scope,
                onBack = pop,
                onOpenTitle = { push(Route.TitlePage(it)) },
                onOpenCatalog = { push(Route.CatalogTitle(it)) },
            )
            is Route.Collection -> CollectionScreen(
                id = route.id,
                name = route.name,
                onBack = pop,
                onOpenTitle = { push(Route.TitlePage(it)) },
                onOpenCatalog = { push(Route.CatalogTitle(it)) },
            )
            is Route.Library -> LibraryScreen(
                id = route.id,
                name = route.name,
                onBack = pop,
                onOpenTitle = { push(Route.TitlePage(it)) },
            )
            is Route.DownloadedShow -> DownloadedShowScreen(
                titleId = route.titleId,
                name = route.name,
                onBack = pop,
                onPlayLocal = { push(Route.Player(it.itemId, local = it)) },
                onOpenTitle = { push(Route.TitlePage(it)) },
            )
        }
        }
    }
    // The tabs show the snackbar over their bar; a page that covers them shows it here.
    // Not over the player, which has the whole screen.
    val top = stack.lastOrNull()?.route
    if (top != null && top !is Route.Player) {
        SnackbarHost(snackbar, Modifier.align(Alignment.BottomCenter).navigationBarsPadding())
    }
    }
    }
}

@Composable
private fun TabContent(
    tab: Tab,
    padding: PaddingValues,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
    onPlayLocal: (DownloadEntry) -> Unit,
    onSearch: (SearchScope) -> Unit,
    onOpenCollection: (CollectionSummary) -> Unit,
    onOpenLibrary: (LibraryInfo) -> Unit,
    onOpenDownloadedShow: (titleId: String, name: String) -> Unit,
    onBrowse: () -> Unit,
) {
    when (tab) {
        Tab.Home -> HomeScreen(
            contentPadding = padding,
            onOpenTitle = onOpenTitle,
            onSearch = { onSearch(SearchScope.All) },
            onOpenLibrary = onOpenLibrary,
        )
        Tab.Media -> MediaScreen(
            contentPadding = padding,
            onOpenTitle = onOpenTitle,
            onSearch = { onSearch(SearchScope.Library) },
            onOpenCollection = onOpenCollection,
        )
        Tab.Explore -> ExploreScreen(
            contentPadding = padding,
            onOpenTitle = onOpenTitle,
            onOpenCatalog = onOpenCatalog,
            onSearch = { onSearch(SearchScope.Catalog) },
        )
        Tab.Downloads -> DownloadsScreen(
            contentPadding = padding,
            onPlayLocal = onPlayLocal,
            onOpenTitle = onOpenTitle,
            onOpenShow = onOpenDownloadedShow,
            onBrowse = onBrowse,
        )
    }
}

private val EmphasizedDecelerate = CubicBezierEasing(0.05f, 0.7f, 0.1f, 1f)
private val EmphasizedAccelerate = CubicBezierEasing(0.3f, 0f, 0.8f, 0.15f)

/** Gives the phone back its own orientation and system bars. */
private fun uprightAgain(activity: Activity) {
    WindowCompat.getInsetsController(activity.window, activity.window.decorView).show(WindowInsetsCompat.Type.systemBars())
    activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
}

/** Holds the phone sideways with the system bars hidden while [content] shows. */
@Composable
private fun Landscape(content: @Composable () -> Unit) {
    val activity = LocalContext.current as Activity
    DisposableEffect(Unit) {
        val controller = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
        onDispose { uprightAgain(activity) }
    }
    content()
}
