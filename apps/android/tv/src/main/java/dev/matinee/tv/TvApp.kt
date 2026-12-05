package dev.matinee.tv

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.VideoLibrary
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.DrawerValue
import androidx.tv.material3.Icon
import androidx.tv.material3.LocalTextStyle
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.ModalNavigationDrawer
import androidx.tv.material3.NavigationDrawerItem
import androidx.tv.material3.NavigationDrawerItemDefaults
import androidx.tv.material3.NavigationDrawerScope
import androidx.tv.material3.Text
import androidx.tv.material3.rememberDrawerState
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.CatalogPick
import dev.matinee.core.MatineeMark
import dev.matinee.core.MatineePalette
import dev.matinee.core.OfflineProgressStore
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest

/** The drawer's destinations, top to bottom. */
enum class TvTab(@StringRes val label: Int, val icon: ImageVector, val selectedIcon: ImageVector) {
    Search(R.string.tv_nav_search, Icons.Outlined.Search, Icons.Filled.Search),
    Home(R.string.tv_nav_home, Icons.Outlined.Home, Icons.Filled.Home),
    Media(R.string.tv_nav_media, Icons.Outlined.VideoLibrary, Icons.Filled.VideoLibrary),
    Explore(R.string.tv_nav_explore, Icons.Outlined.Explore, Icons.Filled.Explore),
    Profile(R.string.tv_nav_profile, Icons.Outlined.Person, Icons.Filled.Person),
    Settings(R.string.tv_nav_settings, Icons.Outlined.Settings, Icons.Filled.Settings),
}

/** A full-screen page opened over the tabs. */
sealed interface TvRoute {
    data class TitlePage(val id: String) : TvRoute
    data class CatalogTitle(val pick: CatalogPick) : TvRoute
    data class Player(val itemId: String, val startFromBeginning: Boolean = false) : TvRoute
    data class Library(val id: String, val name: String) : TvRoute
    data class Collection(val id: String, val name: String) : TvRoute
    data class Person(val name: String, val tmdbId: Int? = null) : TvRoute
    data object AddServer : TvRoute
}

/** A route on the stack, with an id of its own so the same title opened twice keeps two states. */
data class TvPage(val id: Int, val route: TvRoute)

/**
 * The collapsed drawer's width; the tabs' content starts after it. A collapsed
 * drawer item is 56 dp wide, so the rail's side padding is (64 - 56) / 2.
 */
private val TvRailWidth = 64.dp
private val TvRailPadding = 4.dp

/** The layer id of the tabs, under every page. */
private const val SHELL = -1

/** How long the tabs wait for their content to offer focus before the drawer takes it. */
private const val CONTENT_FOCUS_WAIT_MS = 2_000

private fun FocusRequester.tryFocus(): Boolean = runCatching { requestFocus() }.getOrDefault(false)

/** One layer's focus: the requester that enters it and the element it goes back to. */
@Stable
private class TvLayerState {
    val focus = FocusRequester()
    val memory = TvFocusMemory()
}

/** What fills the screen: signing in, "Who's watching?", or the app for one account and profile. */
private sealed interface TvGate {
    data object SignIn : TvGate
    data object AddAccount : TvGate
    data class SessionExpired(val serverUrl: String?) : TvGate
    data class Picker(val locked: Boolean) : TvGate
    data class Shell(val accountId: String, val profileId: String?, val generation: Int) : TvGate
}

/**
 * The app for the active server and profile, "Who's watching?" in front of
 * it, or the way to add a server when there's none. A switch of account or
 * profile rebuilds everything under it, so nothing of the last one stays,
 * and the new one fades in over it. A profile that waits for its PIN shows
 * the picker with its keypad instead of the app.
 */
@Composable
fun TvRoot() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val toast = remember { TvToast(scope) }
    // Every saved account's profiles, freshened once a launch, so the picker shows new ones.
    LaunchedEffect(Unit) { Account.refreshSaved() }
    val key = Accounts.activeKey
    // "Who's watching?" from inside the app, on a profile that may show: it goes over the app,
    // which stays as it was. A cold launch and a profile waiting for its PIN replace the app, so
    // nothing of a profile mounts before it's picked or unlocked.
    val overApp = TvProfiles.pickerOpen && TvProfiles.coversApp && !Account.locked
    val gate = when {
        key == null -> TvGate.SignIn
        TvProfiles.addingAccount -> TvGate.AddAccount
        Account.sessionExpired -> TvGate.SessionExpired(Accounts.active?.url)
        TvProfiles.pickerOpen && !overApp -> TvGate.Picker(locked = false)
        Account.locked -> TvGate.Picker(locked = true)
        else -> TvGate.Shell(key.first, key.second, TvProfiles.generation)
    }
    val covered = overApp && gate is TvGate.Shell
    CompositionLocalProvider(LocalTvToast provides toast) {
        Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
            AnimatedContent(
                targetState = gate,
                transitionSpec = { fadeIn(tween(320, delayMillis = 120)) togetherWith fadeOut(tween(120)) },
                label = "account",
            ) { shown ->
                when (shown) {
                    TvGate.SignIn -> Box(Modifier.fillMaxSize()) {
                        SignInScreen(onBack = null)
                        TvToastHost(toast, Modifier.align(Alignment.BottomCenter))
                    }
                    // Straight to the QR code for the server showing; Change server picks another.
                    TvGate.AddAccount -> Box(Modifier.fillMaxSize()) {
                        SignInScreen(
                            onBack = { TvProfiles.addingAccount = false },
                            initialServer = Accounts.active?.url,
                            onSignedIn = { TvProfiles.close() },
                        )
                        TvToastHost(toast, Modifier.align(Alignment.BottomCenter))
                    }
                    is TvGate.SessionExpired -> Box(Modifier.fillMaxSize()) {
                        SignInScreen(
                            onBack = null,
                            initialServer = shown.serverUrl,
                            onSignedIn = { Account.sessionExpired = false },
                        )
                        TvToastHost(toast, Modifier.align(Alignment.BottomCenter))
                    }
                    is TvGate.Picker -> Box(Modifier.fillMaxSize()) {
                        ProfilePickerScreen(locked = shown.locked)
                        TvToastHost(toast, Modifier.align(Alignment.BottomCenter))
                    }
                    is TvGate.Shell -> {
                        // A sign-in kept from before may not know whose it is yet, or that its profile wants a PIN.
                        LaunchedEffect(shown) {
                            Account.ensure()
                            Account.identifyClient(context, "Matinee Android TV")
                            OfflineProgressStore.syncActive()
                        }
                        // Under the picker, or fading out after a switch: nothing in it plays, takes keys, or takes focus.
                        TvShell(covered = covered || shown != gate)
                    }
                }
            }
            AnimatedVisibility(visible = covered, enter = fadeIn(tween(240)), exit = fadeOut(tween(160))) {
                Box(Modifier.fillMaxSize()) {
                    ProfilePickerScreen(locked = false)
                    TvToastHost(toast, Modifier.align(Alignment.BottomCenter))
                }
            }
        }
    }
}

/**
 * The shell: the tabs behind a navigation drawer, and pages stacked over
 * them. Every layer stays composed while one above covers it, so Back
 * lands on the very card you left from, scroll and all. Only the top
 * layer draws, takes keys, and can be entered by focus; [LocalTvPageActive]
 * tells a screen whether it's that one.
 *
 * Focus: Left from a tab's first column opens the drawer on the selected
 * tab; Right goes back to the element you came from. When the top layer has
 * no focus (it just opened, or what had focus went away), the shell hands
 * it focus as soon as it has something focusable.
 *
 * Back: a page closes; on a tab other than Home, Home shows; on Home, the
 * drawer opens; with the drawer open on Home, the app goes to the background.
 *
 * [covered]: something over the whole shell ("Who's watching?") has the screen. No layer is the
 * top one meanwhile, so nothing plays or takes keys or focus; once uncovered, focus goes back to
 * where it was.
 */
@Composable
fun TvShell(covered: Boolean = false) {
    var tab by rememberSaveable { mutableStateOf(TvTab.Home) }
    val stack = remember { mutableStateListOf<TvPage>() }
    val closing = remember { mutableStateListOf<Int>() }
    var nextId by remember { mutableIntStateOf(0) }
    // Each tab keeps its scroll and picks while another shows.
    val saved = rememberSaveableStateHolder()
    val layers = remember { HashMap<Int, TvLayerState>() }
    fun layer(id: Int) = layers.getOrPut(id) { TvLayerState() }
    val tabFocus = remember { TvTab.entries.associateWith { FocusRequester() } }
    val contentFocus = remember { FocusRequester() }
    // Each tab's own content, so focus goes into the tab that's coming in and
    // not the one still fading out under it.
    val tabContentFocus = remember { TvTab.entries.associateWith { FocusRequester() } }
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val drawerOpen = drawerState.currentValue == DrawerValue.Open
    var focusedLayer by remember { mutableStateOf<Int?>(null) }
    var contentFocusAsk by remember { mutableIntStateOf(0) }

    val activeId = stack.lastOrNull { it.id !in closing }?.id ?: SHELL
    // Whether layer id is the one that shows and takes keys.
    fun isTop(id: Int) = !covered && id == activeId
    val push: (TvRoute) -> Unit = { stack.add(TvPage(nextId++, it)) }
    val pop: () -> Unit = { stack.lastOrNull { it.id !in closing }?.let { closing.add(it.id) } }
    val onLayerFocus: (Int, Boolean) -> Unit = { id, has ->
        if (has) focusedLayer = id else if (focusedLayer == id) focusedLayer = null
    }

    // Focus always ends up on the top layer, once it has somewhere to go; while covered, there's none.
    LaunchedEffect(activeId, covered) {
        if (covered) return@LaunchedEffect
        snapshotFlow { focusedLayer == activeId }.collectLatest { has ->
            if (has) return@collectLatest
            var waited = 0
            while (true) {
                val target = if (activeId == SHELL && waited < CONTENT_FOCUS_WAIT_MS) contentFocus else layer(activeId).focus
                if (target.tryFocus()) break
                delay(60)
                waited += 60
            }
        }
    }
    val shell = layer(SHELL)
    // After a tab is picked in the drawer, focus follows into its content once it's there:
    // back to where it was on that tab, or else the tab's first element.
    LaunchedEffect(contentFocusAsk) {
        if (contentFocusAsk == 0) return@LaunchedEffect
        var waited = 0
        while (waited < CONTENT_FOCUS_WAIT_MS && !shell.memory.restore() && !tabContentFocus.getValue(tab).tryFocus()) {
            delay(60)
            waited += 60
        }
    }
    // A new tab starts fresh: what had focus on the last one is about to go.
    val selectTab: (TvTab) -> Unit = {
        if (it != tab) {
            shell.memory.last = null
            tab = it
        }
        contentFocusAsk++
    }

    Box(Modifier.fillMaxSize()) {
        TvLayer(SHELL, active = isTop(SHELL), closing = false, firstFadeIn = false, state = shell, onFocus = onLayerFocus, onClosed = {}) {
            BackHandler(enabled = isTop(SHELL) && !(drawerOpen && tab == TvTab.Home)) {
                when {
                    tab != TvTab.Home -> {
                        if (drawerOpen) {
                            shell.memory.last = null
                            tab = TvTab.Home
                            tabFocus.getValue(TvTab.Home).tryFocus()
                        } else {
                            selectTab(TvTab.Home)
                        }
                    }
                    else -> tabFocus.getValue(TvTab.Home).tryFocus()
                }
            }
            ModalNavigationDrawer(
                drawerState = drawerState,
                scrimBrush = Brush.horizontalGradient(listOf(Color.Black.copy(alpha = .78f), Color.Black.copy(alpha = .35f))),
                drawerContent = { value ->
                    TvDrawer(
                        selected = tab,
                        open = value == DrawerValue.Open,
                        tabFocus = tabFocus,
                        onSelect = selectTab,
                    )
                },
            ) {
                Box(
                    Modifier.fillMaxSize().padding(start = TvRailWidth)
                        .focusRequester(contentFocus)
                        // Back from the drawer, focus returns to where it left.
                        .focusProperties { onEnter = { shell.memory.restore() } }
                        .focusGroup(),
                ) {
                    Crossfade(targetState = tab, animationSpec = tween(220), label = "tab") { shown ->
                        Box(Modifier.fillMaxSize().focusRequester(tabContentFocus.getValue(shown)).focusGroup()) {
                            saved.SaveableStateProvider("tab:${shown.name}") { TvTabContent(shown, push, selectTab) }
                        }
                    }
                }
            }
        }
        stack.forEach { page ->
            key(page.id) {
                val isClosing = page.id in closing
                TvLayer(
                    page.id,
                    active = isTop(page.id),
                    closing = isClosing,
                    firstFadeIn = true,
                    state = layer(page.id),
                    onFocus = onLayerFocus,
                    onClosed = {
                        stack.remove(page)
                        closing.remove(page.id)
                        layers.remove(page.id)
                    },
                ) {
                    // Before the screen's own, so a screen's BackHandler (a menu, a dialog) goes first.
                    BackHandler(enabled = isTop(page.id)) { pop() }
                    TvDestination(page.route, push, pop)
                }
            }
        }
    }
}

/**
 * One layer of the shell, filling the screen on the page surface. While
 * covered it stops drawing, swallows every key but Back, and turns focus
 * away, so a screen under another can't take it even by asking.
 */
@Composable
private fun TvLayer(
    id: Int,
    active: Boolean,
    closing: Boolean,
    firstFadeIn: Boolean,
    state: TvLayerState,
    onFocus: (Int, Boolean) -> Unit,
    onClosed: () -> Unit,
    content: @Composable BoxScope.() -> Unit,
) {
    val alpha = remember { Animatable(if (firstFadeIn) 0f else 1f) }
    var shown by remember { mutableStateOf(!firstFadeIn) }
    LaunchedEffect(active, closing) {
        when {
            closing -> {
                alpha.animateTo(0f, tween(200))
                onClosed()
            }
            // A new page fades in over the one it covers; a page shown again is
            // already in place under the one fading out.
            active && !shown -> {
                shown = true
                alpha.animateTo(1f, tween(240))
            }
            active -> alpha.snapTo(1f)
            else -> {
                delay(260)
                alpha.snapTo(0f)
            }
        }
    }
    val toast = LocalTvToast.current
    Box(
        Modifier.fillMaxSize()
            .graphicsLayer { this.alpha = alpha.value }
            .background(MaterialTheme.colorScheme.surface)
            .onPreviewKeyEvent { !active && it.key != Key.Back && it.key != Key.Escape }
            .onFocusChanged { onFocus(id, it.hasFocus) }
            .focusProperties { onEnter = { if (!active) cancelFocusChange() } }
            .focusGroup(),
    ) {
        Box(
            Modifier.fillMaxSize()
                .focusRequester(state.focus)
                .focusProperties { onEnter = { state.memory.restore() } }
                .focusGroup(),
        ) {
            CompositionLocalProvider(LocalTvPageActive provides active, LocalTvFocusMemory provides state.memory) {
                content()
                // The toast lives on the page that shows, so Down from the page reaches its action.
                if (active) TvToastHost(toast, Modifier.align(Alignment.BottomCenter))
            }
        }
    }
}

@Composable
private fun TvTabContent(tab: TvTab, push: (TvRoute) -> Unit, selectTab: (TvTab) -> Unit) {
    val openTitle: (String) -> Unit = { push(TvRoute.TitlePage(it)) }
    val openCatalog: (CatalogPick) -> Unit = { push(TvRoute.CatalogTitle(it)) }
    when (tab) {
        TvTab.Search -> SearchScreen(onOpenTitle = openTitle, onOpenCatalog = openCatalog)
        TvTab.Home -> HomeScreen(
            onOpenTitle = openTitle,
            onPlay = { itemId, fromStart -> push(TvRoute.Player(itemId, fromStart)) },
            onOpenLibrary = { push(TvRoute.Library(it.id, it.name)) },
        )
        TvTab.Media -> MediaScreen(
            onOpenTitle = openTitle,
            onOpenCollection = { push(TvRoute.Collection(it.id, it.name)) },
            onOpenLibrary = { push(TvRoute.Library(it.id, it.name)) },
        )
        TvTab.Explore -> ExploreScreen(onOpenTitle = openTitle, onOpenCatalog = openCatalog, onOpenSearch = { selectTab(TvTab.Search) })
        TvTab.Profile -> ProfileScreen(onOpenTitle = openTitle)
        TvTab.Settings -> SettingsScreen(onAddServer = { push(TvRoute.AddServer) })
    }
}

@Composable
private fun TvDestination(route: TvRoute, push: (TvRoute) -> Unit, pop: () -> Unit) {
    val openTitle: (String) -> Unit = { push(TvRoute.TitlePage(it)) }
    val openCatalog: (CatalogPick) -> Unit = { push(TvRoute.CatalogTitle(it)) }
    val openPerson: (String, Int?) -> Unit = { name, tmdbId -> push(TvRoute.Person(name, tmdbId)) }
    when (route) {
        is TvRoute.TitlePage -> TitleScreen(
            id = route.id,
            onBack = pop,
            onPlay = { itemId, fromStart -> push(TvRoute.Player(itemId, fromStart)) },
            onOpenPerson = openPerson,
        )
        is TvRoute.CatalogTitle -> CatalogTitleScreen(route.pick, onBack = pop, onOpenTitle = openTitle, onOpenPerson = openPerson)
        is TvRoute.Player -> PlayerScreen(route.itemId, route.startFromBeginning, onBack = pop)
        is TvRoute.Library -> LibraryScreen(route.id, route.name, onBack = pop, onOpenTitle = openTitle)
        is TvRoute.Collection -> CollectionScreen(route.id, route.name, onBack = pop, onOpenTitle = openTitle, onOpenCatalog = openCatalog)
        is TvRoute.Person -> PersonScreen(route.name, route.tmdbId, onBack = pop, onOpenTitle = openTitle, onOpenCatalog = openCatalog)
        TvRoute.AddServer -> SignInScreen(onBack = pop)
    }
}

/**
 * The drawer: a narrow rail of icons at rest, and labels, the wordmark, and
 * who you are on which server once focus is in it. Entering it always lands
 * on the selected tab.
 */
@Composable
private fun NavigationDrawerScope.TvDrawer(
    selected: TvTab,
    open: Boolean,
    tabFocus: Map<TvTab, FocusRequester>,
    onSelect: (TvTab) -> Unit,
) {
    val account = Accounts.active
    val me = Account.me
    Column(
        Modifier.fillMaxHeight()
            .background(
                if (open) {
                    Brush.horizontalGradient(listOf(MatineePalette.SurfaceContainerLowest, MatineePalette.SurfaceContainerLow))
                } else {
                    Brush.horizontalGradient(listOf(MatineePalette.SurfaceContainerLowest, MatineePalette.Surface))
                },
            )
            .padding(horizontal = TvRailPadding, vertical = TvVerticalPadding)
            .focusProperties { onEnter = { tabFocus.getValue(selected).tryFocus() } }
            .focusGroup(),
    ) {
        Row(Modifier.height(48.dp), verticalAlignment = Alignment.CenterVertically) {
            // As wide as a collapsed item, so the mark sits over the icons.
            Box(Modifier.width(56.dp).height(48.dp), contentAlignment = Alignment.Center) { MatineeMark(Modifier.size(26.dp)) }
            AnimatedVisibility(open, enter = fadeIn() + expandHorizontally(), exit = fadeOut() + shrinkHorizontally()) {
                TvWordmark(Modifier.padding(start = 2.dp).height(16.dp))
            }
        }
        Spacer(Modifier.weight(1f))
        listOf(TvTab.Search, TvTab.Home, TvTab.Media, TvTab.Explore).forEach { item ->
            TvDrawerItem(item, selected, tabFocus, onSelect)
        }
        Spacer(Modifier.weight(1f))
        val name = me?.shownName ?: account?.displayName ?: account?.userName
        // A two-line drawer item is fixed at 56 dp, 32 of it inside the list item's
        // padding. The label styles' lines (17 + 14 sp) fit that with a dp to
        // spare; they're spelled out so a theme change can't make them clip.
        NavigationDrawerItem(
            selected = selected == TvTab.Profile,
            onClick = { onSelect(TvTab.Profile) },
            leadingContent = { TvAvatar(me?.initial ?: name?.take(1)?.uppercase().orEmpty(), 24.dp, me?.avatarUrl) },
            supportingContent = account?.host?.let { host ->
                {
                    Text(
                        host,
                        style = MaterialTheme.typography.labelSmall.copy(fontSize = 11.sp, lineHeight = 14.sp),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            },
            modifier = Modifier.focusRequester(tabFocus.getValue(TvTab.Profile)),
            colors = drawerItemColors(),
        ) {
            Text(
                name ?: stringResource(TvTab.Profile.label),
                style = if (account?.host != null) MaterialTheme.typography.labelLarge.copy(fontSize = 13.sp, lineHeight = 17.sp) else LocalTextStyle.current,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Spacer(Modifier.height(4.dp))
        TvDrawerItem(TvTab.Settings, selected, tabFocus, onSelect)
    }
}

@Composable
private fun NavigationDrawerScope.TvDrawerItem(
    item: TvTab,
    selected: TvTab,
    tabFocus: Map<TvTab, FocusRequester>,
    onSelect: (TvTab) -> Unit,
) {
    val isSelected = item == selected
    val label = stringResource(item.label)
    NavigationDrawerItem(
        selected = isSelected,
        onClick = { onSelect(item) },
        leadingContent = { Icon(if (isSelected) item.selectedIcon else item.icon, contentDescription = if (hasFocus) null else label) },
        modifier = Modifier.focusRequester(tabFocus.getValue(item)),
        colors = drawerItemColors(),
    ) {
        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
    Spacer(Modifier.height(4.dp))
}

@Composable
private fun drawerItemColors() = NavigationDrawerItemDefaults.colors(
    selectedContainerColor = MatineePalette.SurfaceContainerHighest,
    selectedContentColor = MaterialTheme.colorScheme.onSurface,
    inactiveContentColor = MaterialTheme.colorScheme.onSurfaceVariant,
)
