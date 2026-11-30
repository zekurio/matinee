package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.ActivityCell
import io.github.zekurio.matinee.api.Leaderboard
import io.github.zekurio.matinee.api.LibraryStats
import io.github.zekurio.matinee.api.LiveActivity
import io.github.zekurio.matinee.api.Permission
import io.github.zekurio.matinee.api.Profile
import io.github.zekurio.matinee.api.ServerStats
import io.github.zekurio.matinee.api.StatsBucket
import io.github.zekurio.matinee.api.WatchStats
import io.github.zekurio.matinee.core.can
import io.github.zekurio.matinee.core.formatBytes
import io.github.zekurio.matinee.core.formatRuntime
import io.github.zekurio.matinee.core.itemNames
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.query.LiveResult
import io.github.zekurio.matinee.query.reconnectingFlow
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.ChipStrip
import io.github.zekurio.matinee.ui.kit.KeyValueRow
import io.github.zekurio.matinee.ui.kit.KitBadge
import io.github.zekurio.matinee.ui.kit.KitCard
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeButton
import io.github.zekurio.matinee.ui.kit.MatineeSwitch
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.MeterBar
import io.github.zekurio.matinee.ui.kit.PageHeader
import io.github.zekurio.matinee.ui.kit.SectionHeader
import io.github.zekurio.matinee.ui.kit.SettingsRow
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.media.MatineeAvatar
import kotlin.math.max
import kotlin.math.roundToInt

@Composable
fun ProfileScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val user = st.currentUser ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    var showServers by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.tabProfile, onBack = onBack)
        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item(key = "user") {
                KitCard {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        MatineeAvatar(
                            name = user.displayName ?: user.username,
                            avatarUrl = user.avatarUrl,
                            size = 56.dp,
                        )
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            BasicText(
                                text = user.displayName ?: user.username,
                                style = text.lg.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                            )
                            BasicText(
                                text = "@${user.username}",
                                style = text.xs.copy(color = colors.mutedForeground),
                            )
                            if (user.role == "admin") {
                                KitBadge(label = strings.profileAdmin)
                            }
                        }
                    }
                }
            }
            item(key = "links") {
                KitCard(padding = 6.dp) {
                    if (!st.isOffline) {
                        SettingsRow(
                            title = strings.favoritesTitle,
                            icon = Lucide.heart,
                            onClick = { onNavigate(Route.Favorites) },
                        )
                        SettingsRow(
                            title = strings.profileRecent,
                            icon = Lucide.clock,
                            onClick = { onNavigate(Route.Recent) },
                        )
                        if (can(user, Permission.statsRead)) {
                            SettingsRow(
                                title = strings.profileStatistics,
                                icon = Lucide.activity,
                                onClick = { onNavigate(Route.Statistics) },
                            )
                        }
                        if (can(user, Permission.requestRead)) {
                            SettingsRow(
                                title = strings.webSettingsSectionRequestsLabel,
                                icon = Lucide.inbox,
                                onClick = { onNavigate(Route.Requests()) },
                            )
                        }
                    }
                    SettingsRow(
                        title = strings.webSettingsTitle,
                        icon = Lucide.settings,
                        onClick = { onNavigate(Route.Settings()) },
                    )
                    SettingsRow(
                        title = strings.serversTitle,
                        subtitle = st.activeServer?.label,
                        icon = Lucide.server,
                        onClick = { showServers = true },
                    )
                    if (!graph.platform.device.isTv) {
                        SettingsRow(
                            title = strings.settingsOfflineMode,
                            icon = Lucide.cloudOff,
                            trailing = {
                                MatineeSwitch(
                                    checked = st.offlineMode,
                                    onCheckedChange = { on -> graph.session.setOfflineMode(on) },
                                )
                            },
                        )
                    }
                }
            }
        }
    }

    if (showServers) {
        ServerSwitcherSheet(graph = graph, onDismiss = { showServers = false })
    }
}

@Composable
fun UserProfileScreen(
    graph: AppGraph,
    username: String,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    var profile by remember { mutableStateOf<Profile?>(null) }
    var stats by remember { mutableStateOf<WatchStats?>(null) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, username) {
        loading = true
        profile = runCatching { api.profiles.get(username) }.getOrNull()
        stats = runCatching { api.profiles.stats(username, range = "30d", timeZone = graph.platform.device.timeZone) }.getOrNull()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = profile?.user?.displayName ?: username, onBack = onBack)
        if (loading || profile == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            val p = profile!!
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                item(key = "head") {
                    KitCard {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            MatineeAvatar(name = p.user.displayName ?: p.user.username, avatarUrl = p.user.avatarUrl, size = 52.dp)
                            Column {
                                BasicText(p.user.displayName ?: p.user.username, style = text.lg.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground))
                                BasicText("@${p.user.username}", style = text.xs.copy(color = colors.mutedForeground))
                            }
                        }
                    }
                }
                stats?.let { s ->
                    item(key = "stats") {
                        WatchTimeChartCard(
                            title = strings.webStatsFigureWatchTime,
                            buckets = s.buckets,
                            scaleTop = s.scaleTop,
                            totalSeconds = s.totals.watchSeconds,
                            plays = s.totals.plays,
                        )
                    }
                    if (s.activity.isNotEmpty()) {
                        item(key = "heatmap") {
                            ViewingTimesHeatmapCard(title = strings.webStatsHeatmapTitle, cells = s.activity)
                        }
                    }
                }
                if (p.sharing.favorites || p.self) {
                    item(key = "fav-link") {
                        KitCard(padding = 6.dp) {
                            SettingsRow(
                                title = strings.favoritesTitle,
                                icon = Lucide.heart,
                                onClick = { onNavigate(Route.UserFavorites(username)) },
                            )
                            SettingsRow(
                                title = strings.profileRecent,
                                icon = Lucide.clock,
                                onClick = { onNavigate(Route.UserRecent(username)) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun StatisticsScreen(
    graph: AppGraph,
    onBack: () -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val user = st.currentUser ?: return
    val isServerAdmin = can(user, Permission.serverStatsRead)
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    var tab by remember { mutableStateOf("activity") }
    var range by remember { mutableStateOf("30d") }
    var watchStats by remember { mutableStateOf<WatchStats?>(null) }
    var serverStats by remember { mutableStateOf<ServerStats?>(null) }
    var libraryStats by remember { mutableStateOf<LibraryStats?>(null) }
    var leaderboard by remember { mutableStateOf<Leaderboard?>(null) }
    var live by remember { mutableStateOf<LiveActivity?>(null) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, range, isServerAdmin, user.username) {
        loading = true
        watchStats = runCatching { api.profiles.stats(user.username, range = range, timeZone = graph.platform.device.timeZone) }.getOrNull()
        if (isServerAdmin) {
            serverStats = runCatching { api.stats.server(range = range, timeZone = graph.platform.device.timeZone) }.getOrNull()
        }
        libraryStats = runCatching { api.stats.library(range = range) }.getOrNull()
        leaderboard = runCatching { api.stats.leaderboard(range = range) }.getOrNull()
        loading = false
    }

    LaunchedEffect(api, isServerAdmin, tab) {
        if (!isServerAdmin || tab != "live") return@LaunchedEffect
        reconnectingFlow(open = { api.stats.live() }).collect { res ->
            if (res is LiveResult.Data) live = res.value
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.profileStatistics, onBack = onBack)
        ChipStrip(
            items = buildList {
                add("activity" to "Activity")
                add("library" to strings.webStatsLibraryLibraries)
                add("leaderboard" to "Leaderboard")
                if (isServerAdmin) add("live" to "Live")
            },
            selectedId = tab,
            onSelect = { tab = it },
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
        )
        if (tab != "live") {
            ChipStrip(
                items = listOf("7d" to "7d", "30d" to "30d", "90d" to "90d", "365d" to "1y", "all" to "All"),
                selectedId = range,
                onSelect = { range = it },
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }

        if (loading && tab != "live") {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                when (tab) {
                    "activity" -> {
                        val totals = serverStats?.totals ?: watchStats?.totals
                        val buckets = serverStats?.buckets ?: watchStats?.buckets.orEmpty()
                        val scaleTop = serverStats?.scaleTop ?: watchStats?.scaleTop ?: 1.0
                        val activity = serverStats?.activity ?: watchStats?.activity.orEmpty()
                        if (totals != null) {
                            item(key = "figures") {
                                KitCard {
                                    KeyValueRow(strings.webStatsFigureWatchTime, formatRuntime((totals.watchSeconds / 60.0).roundToInt(), strings) ?: "0m")
                                    KeyValueRow(strings.webStatsFigurePlays, totals.plays.toString())
                                    KeyValueRow(strings.webStatsFigureMoviesFinished, totals.movies.toString())
                                    KeyValueRow(strings.webStatsFigureEpisodesFinished, totals.episodes.toString())
                                    KeyValueRow(strings.webStatsFigureShowsWatched, totals.shows.toString())
                                }
                            }
                        }
                        if (buckets.isNotEmpty()) {
                            item(key = "chart") {
                                WatchTimeChartCard(
                                    title = strings.webStatsFigureWatchTime,
                                    buckets = buckets,
                                    scaleTop = scaleTop,
                                    totalSeconds = totals?.watchSeconds ?: 0.0,
                                    plays = totals?.plays ?: 0,
                                )
                            }
                        }
                        if (activity.isNotEmpty()) {
                            item(key = "heatmap") {
                                ViewingTimesHeatmapCard(title = strings.webStatsHeatmapTitle, cells = activity)
                            }
                        }
                    }
                    "library" -> {
                        libraryStats?.let { lib ->
                            item(key = "totals") {
                                KitCard {
                                    SectionHeader(title = strings.webStatsLibraryTotals)
                                    KeyValueRow(strings.webStatsLibraryMovies, lib.totals.movies.toString())
                                    KeyValueRow(strings.webStatsLibraryShows, lib.totals.shows.toString())
                                    KeyValueRow(strings.webStatsLibraryEpisodes, lib.totals.episodes.toString())
                                    KeyValueRow(strings.webStatsLibrarySize, formatBytes(lib.totals.sizeBytes.toLong(), strings))
                                }
                            }
                            if (lib.resolutions.isNotEmpty()) {
                                item(key = "res") {
                                    KitCard {
                                        SectionHeader(title = strings.webStatsLibraryResolution)
                                        val top = lib.resolutions.maxOf { it.files }.coerceAtLeast(1)
                                        for (r in lib.resolutions.take(8)) {
                                            KeyValueRow(r.label ?: r.name, r.files.toString())
                                            MeterBar(fraction = r.files.toFloat() / top)
                                        }
                                    }
                                }
                            }
                            if (lib.videoCodecs.isNotEmpty()) {
                                item(key = "vcodecs") {
                                    KitCard {
                                        SectionHeader(title = strings.webStatsLibraryVideoCodecs)
                                        val top = lib.videoCodecs.maxOf { it.files }.coerceAtLeast(1)
                                        for (c in lib.videoCodecs.take(8)) {
                                            KeyValueRow(c.label ?: c.name, c.files.toString())
                                            MeterBar(fraction = c.files.toFloat() / top)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    "leaderboard" -> {
                        val boards = leaderboard?.boards.orEmpty()
                        for (board in boards) {
                            item(key = "board-${board.metric}") {
                                KitCard {
                                    SectionHeader(title = board.metric)
                                    for (entry in board.entries.take(10)) {
                                        KeyValueRow(
                                            label = "#${entry.rank} ${entry.user.displayName ?: entry.user.username}",
                                            value = entry.value.roundToInt().toString(),
                                        )
                                    }
                                }
                            }
                        }
                    }
                    "live" -> {
                        val sessions = live?.sessions.orEmpty()
                        if (sessions.isEmpty()) {
                            item(key = "no-live") {
                                KitCard {
                                    BasicText(strings.webStatsLiveEmpty, style = text.sm.copy(color = colors.mutedForeground))
                                }
                            }
                        } else {
                            for ((idx, np) in sessions.withIndex()) {
                                item(key = "np-$idx") {
                                    KitCard {
                                        BasicText(
                                            text = np.user.displayName ?: np.user.username,
                                            style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                                        )
                                        np.item?.let { item ->
                                            BasicText(
                                                text = itemNames(item, strings).showName,
                                                style = text.xs.copy(color = colors.mutedForeground),
                                            )
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                            KitBadge(label = np.method)
                                            np.videoCodec?.let { KitBadge(label = it) }
                                            np.quality?.let { KitBadge(label = it) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun WatchTimeChartCard(
    title: String,
    buckets: List<StatsBucket>,
    scaleTop: Double,
    totalSeconds: Double,
    plays: Int,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    KitCard(modifier = modifier) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            BasicText(title, style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground))
            BasicText(
                text = (formatRuntime((totalSeconds / 60.0).roundToInt(), strings) ?: "0m") + " · $plays",
                style = text.xs.copy(color = colors.mutedForeground),
            )
        }
        val top = max(scaleTop, buckets.maxOfOrNull { it.watchSeconds } ?: 1.0).coerceAtLeast(1.0)
        Canvas(modifier = Modifier.fillMaxWidth().height(120.dp)) {
            if (buckets.isEmpty()) return@Canvas
            val gap = 3.dp.toPx()
            val barW = ((size.width - gap * (buckets.size - 1)) / buckets.size).coerceAtLeast(2f)
            val rad = CornerRadius(3.dp.toPx(), 3.dp.toPx())
            for ((i, b) in buckets.withIndex()) {
                val frac = (b.watchSeconds / top).toFloat().coerceIn(0f, 1f)
                val h = (size.height * frac).coerceAtLeast(if (b.watchSeconds > 0) 3.dp.toPx() else 1.dp.toPx())
                drawRoundRect(
                    color = if (b.watchSeconds > 0) colors.accent else colors.secondary,
                    topLeft = Offset(i * (barW + gap), size.height - h),
                    size = Size(barW, h),
                    cornerRadius = rad,
                )
            }
        }
    }
}

@Composable
fun ViewingTimesHeatmapCard(
    title: String,
    cells: List<ActivityCell>,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val bySlot = remember(cells) { cells.associateBy { it.weekday to it.hour } }
    val maxSec = remember(cells) { (cells.maxOfOrNull { it.watchSeconds } ?: 1.0).coerceAtLeast(1.0) }

    KitCard(modifier = modifier) {
        BasicText(title, style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground))
        Canvas(modifier = Modifier.fillMaxWidth().height(98.dp)) {
            val cols = 24
            val rows = 7
            val gap = 2.dp.toPx()
            val cw = (size.width - gap * (cols - 1)) / cols
            val ch = (size.height - gap * (rows - 1)) / rows
            val r = CornerRadius(2.dp.toPx(), 2.dp.toPx())
            for (day in 0 until rows) {
                for (hour in 0 until cols) {
                    val v = bySlot[day to hour]?.watchSeconds ?: 0.0
                    val alpha = if (v <= 0.0) 0f else (0.20f + 0.80f * (v / maxSec).toFloat()).coerceIn(0.2f, 1f)
                    val color = if (alpha == 0f) colors.secondary else colors.accent.copy(alpha = alpha)
                    drawRoundRect(
                        color = color,
                        topLeft = Offset(hour * (cw + gap), day * (ch + gap)),
                        size = Size(cw, ch),
                        cornerRadius = r,
                    )
                }
            }
        }
    }
}
