package dev.matinee.proto

import android.app.Activity
import android.content.pm.ActivityInfo
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.material3.Scaffold
import androidx.compose.material3.ShortNavigationBar
import androidx.compose.material3.ShortNavigationBarItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

enum class Tab(val label: String, val icon: ImageVector, val selectedIcon: ImageVector) {
    Home("Home", Icons.Outlined.Home, Icons.Filled.Home),
    Media("Media", Icons.Outlined.VideoLibrary, Icons.Filled.VideoLibrary),
    Explore("Explore", Icons.Outlined.Explore, Icons.Filled.Explore),
    Downloads("Downloads", Icons.Outlined.Download, Icons.Filled.Download),
}

sealed interface Route {
    data class TitlePage(val id: String) : Route
    data class Player(val itemId: String, val local: DownloadEntry? = null) : Route
}

/** The shell: four tabs in a ShortNavigationBar; pages opened from a tab cover the bar. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun App() {
    var tab by rememberSaveable { mutableStateOf(Tab.Home) }
    val stack = remember { mutableStateListOf<Route>() }
    val push: (Route) -> Unit = { stack.add(it) }
    val pop: () -> Unit = { stack.removeAt(stack.lastIndex) }

    BackHandler(enabled = stack.isNotEmpty()) { pop() }
    BackHandler(enabled = stack.isEmpty() && tab != Tab.Home) { tab = Tab.Home }

    AnimatedContent(
        targetState = stack.lastOrNull(),
        transitionSpec = { fadeIn() togetherWith fadeOut() },
        label = "route",
    ) { route ->
        when (route) {
            null -> Scaffold(
                containerColor = MaterialTheme.colorScheme.surface,
                bottomBar = {
                    ShortNavigationBar {
                        Tab.entries.forEach { t ->
                            ShortNavigationBarItem(
                                selected = t == tab,
                                onClick = { tab = t },
                                icon = { Icon(if (t == tab) t.selectedIcon else t.icon, contentDescription = null) },
                                label = { Text(t.label) },
                            )
                        }
                    }
                },
            ) { padding ->
                TabContent(
                    tab,
                    padding,
                    onOpenTitle = { push(Route.TitlePage(it)) },
                    onPlay = { push(Route.Player(it)) },
                    onPlayLocal = { push(Route.Player(it.itemId, local = it)) },
                )
            }
            is Route.TitlePage -> MatineeTheme(colorScheme = SaltAndStaticScheme) {
                TitleScreen(id = route.id, onBack = pop, onPlay = { itemId: String -> push(Route.Player(itemId)) })
            }
            is Route.Player -> Landscape {
                MatineeTheme(colorScheme = SaltAndStaticScheme) { PlayerScreen(itemId = route.itemId, onBack = pop, local = route.local) }
            }
        }
    }
}

@Composable
private fun TabContent(
    tab: Tab,
    padding: PaddingValues,
    onOpenTitle: (String) -> Unit,
    onPlay: (String) -> Unit,
    onPlayLocal: (DownloadEntry) -> Unit,
) {
    when (tab) {
        Tab.Home -> HomeScreen(contentPadding = padding, onOpenTitle = onOpenTitle, onPlay = onPlay)
        Tab.Media -> MediaScreen(contentPadding = padding, onOpenTitle = onOpenTitle)
        Tab.Explore -> ExploreScreen(contentPadding = padding, onOpenTitle = onOpenTitle)
        Tab.Downloads -> DownloadsScreen(contentPadding = padding, onPlayLocal = { onPlayLocal(it) })
    }
}

@Composable
private fun NotSketched(name: String, padding: PaddingValues) {
    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface), contentAlignment = Alignment.Center) {
        Text("$name isn't in this prototype yet", style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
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
        onDispose {
            controller.show(WindowInsetsCompat.Type.systemBars())
            activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }
    content()
}
