package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.Artwork
import io.github.zekurio.matinee.api.ArtworkSize
import io.github.zekurio.matinee.api.CatalogBrowseTitle
import io.github.zekurio.matinee.api.DiscoverRails
import io.github.zekurio.matinee.api.FeaturedTitle
import io.github.zekurio.matinee.api.Library
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.NextUpEntry
import io.github.zekurio.matinee.api.RequestId
import io.github.zekurio.matinee.api.RequestItem
import io.github.zekurio.matinee.api.Title
import io.github.zekurio.matinee.api.TitleSummary
import io.github.zekurio.matinee.api.WatchStats
import io.github.zekurio.matinee.core.KnownLogValues
import io.github.zekurio.matinee.core.MAX_LOG_LINES
import io.github.zekurio.matinee.core.formatAppLog
import io.github.zekurio.matinee.core.formatRuntime
import io.github.zekurio.matinee.core.itemNames
import io.github.zekurio.matinee.core.seasonName
import io.github.zekurio.matinee.l10n.AppLanguage
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.SubtitleEdge
import io.github.zekurio.matinee.player.SUBTITLE_SCALES
import io.github.zekurio.matinee.player.SubtitleColorChoice
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.KitCard
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeTextField
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.media.MatineeArtwork
import io.github.zekurio.matinee.ui.media.TvPosterCard
import io.github.zekurio.matinee.ui.media.TvWideCard
import io.github.zekurio.matinee.ui.media.progressFractionOf
import io.github.zekurio.matinee.ui.tv.TvBackdropScrim
import io.github.zekurio.matinee.ui.tv.TvButton
import io.github.zekurio.matinee.ui.tv.TvConfirmPanel
import io.github.zekurio.matinee.ui.tv.TvMetrics
import io.github.zekurio.matinee.ui.tv.TvSeeAllCard
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

@Composable
fun TvHomeScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val mediaTick by graph.mediaChanges.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    var featured by remember { mutableStateOf<List<FeaturedTitle>>(emptyList()) }
    var continueWatching by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var nextUp by remember { mutableStateOf<List<NextUpEntry>>(emptyList()) }
    var libraries by remember { mutableStateOf<List<Library>>(emptyList()) }
    var shelves by remember { mutableStateOf<Map<String, List<TitleSummary>>>(emptyMap()) }
    var focusedBackdrop by remember { mutableStateOf<Artwork?>(null) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, mediaTick) {
        loading = featured.isEmpty() && shelves.isEmpty()
        runCatching {
            coroutineScope {
                val fJob = async { runCatching { api.home.featured(limit = 6) }.getOrDefault(emptyList()) }
                val cwJob = async { runCatching { api.home.continueWatching(limit = 16) }.getOrDefault(emptyList()) }
                val nxtJob = async { runCatching { api.home.nextUp(limit = 16) }.getOrDefault(emptyList()) }
                val libsJob = async { api.libraries.list() }
                featured = fJob.await()
                continueWatching = cwJob.await()
                nextUp = nxtJob.await()
                val libs = libsJob.await()
                libraries = libs
                if (focusedBackdrop == null) {
                    focusedBackdrop = featured.firstOrNull()?.title?.images?.backdrop
                }
                val map = LinkedHashMap<String, List<TitleSummary>>()
                for (lib in libs) {
                    val page = runCatching { api.titles.list(libraryId = lib.id, sort = "added", order = "desc", limit = 16) }.getOrNull()
                    if (page != null && page.items.isNotEmpty()) map[lib.id] = page.items
                }
                shelves = map
            }
        }
        loading = false
    }

    Box(modifier = Modifier.fillMaxSize().background(colors.background)) {
        focusedBackdrop?.let { art ->
            MatineeArtwork(artwork = art, size = ArtworkSize.LARGE, modifier = Modifier.fillMaxSize())
            TvBackdropScrim()
        }

        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(size = 34.dp, color = colors.accent) }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(top = 28.dp, bottom = 36.dp),
                verticalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                featured.firstOrNull()?.let { hero ->
                    item(key = "hero") {
                        Column(
                            modifier = Modifier.padding(horizontal = TvMetrics.frame),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            BasicText(
                                text = hero.title.name,
                                style = text.tvDisplay.copy(color = colors.foreground),
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            hero.title.overview?.takeIf { it.isNotBlank() }?.let { ov ->
                                BasicText(
                                    text = ov,
                                    style = text.tvCaption.copy(color = colors.mutedForeground),
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.fillMaxWidth(0.65f),
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                TvButton(
                                    label = strings.playerPlay,
                                    icon = Lucide.play,
                                    primary = true,
                                    onClick = { onNavigate(Route.Play(hero.item.id)) },
                                )
                                TvButton(
                                    label = strings.commonSeeAll,
                                    icon = Lucide.info,
                                    onClick = { onNavigate(Route.TitleDetail(hero.title.id)) },
                                )
                            }
                        }
                    }
                }

                if (continueWatching.isNotEmpty()) {
                    item(key = "tv-cw") {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            BasicText(
                                text = strings.browseContinueWatching,
                                style = text.tvTitle.copy(color = colors.foreground),
                                modifier = Modifier.padding(horizontal = TvMetrics.frame),
                            )
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = TvMetrics.frame),
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                            ) {
                                items(continueWatching, key = { it.id }) { item ->
                                    val names = itemNames(item, strings)
                                    TvWideCard(
                                        title = names.showName,
                                        subtitle = item.label.code ?: names.title,
                                        artwork = item.episode?.still ?: item.title?.images?.backdrop,
                                        progress = progressFractionOf(item),
                                        onFocused = { focusedBackdrop = item.title?.images?.backdrop ?: item.episode?.still },
                                        onClick = { onNavigate(Route.Play(item.id)) },
                                    )
                                }
                            }
                        }
                    }
                }

                if (nextUp.isNotEmpty()) {
                    item(key = "tv-next") {
                        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            BasicText(
                                text = strings.browseNextUp,
                                style = text.tvTitle.copy(color = colors.foreground),
                                modifier = Modifier.padding(horizontal = TvMetrics.frame),
                            )
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = TvMetrics.frame),
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                            ) {
                                items(nextUp, key = { it.item.id }) { entry ->
                                    val names = itemNames(entry.item, strings)
                                    TvWideCard(
                                        title = names.showName,
                                        subtitle = entry.item.label.code ?: names.title,
                                        artwork = entry.item.episode?.still ?: entry.item.title?.images?.backdrop,
                                        progress = progressFractionOf(entry.item),
                                        onFocused = { focusedBackdrop = entry.item.title?.images?.backdrop },
                                        onClick = { onNavigate(Route.EpisodeDetail(entry.item.id)) },
                                    )
                                }
                            }
                        }
                    }
                }

                for (lib in libraries) {
                    val items = shelves[lib.id].orEmpty()
                    if (items.isNotEmpty()) {
                        item(key = "tv-lib-${lib.id}") {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                BasicText(
                                    text = lib.name,
                                    style = text.tvTitle.copy(color = colors.foreground),
                                    modifier = Modifier.padding(horizontal = TvMetrics.frame),
                                )
                                LazyRow(
                                    contentPadding = PaddingValues(horizontal = TvMetrics.frame),
                                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                                ) {
                                    items(items, key = { it.id }) { title ->
                                        TvPosterCard(
                                            title = title.name,
                                            subtitle = title.year?.toString(),
                                            artwork = title.images.poster,
                                            watched = title.watched,
                                            onFocused = { focusedBackdrop = title.images.backdrop ?: title.images.poster },
                                            onClick = { onNavigate(Route.TitleDetail(title.id)) },
                                        )
                                    }
                                    item(key = "see-all-${lib.id}") {
                                        TvSeeAllCard(
                                            label = strings.commonSeeAll,
                                            onClick = { onNavigate(Route.Media(initialLibraryId = lib.id, sortNewest = true)) },
                                        )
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
fun TvMediaGridScreen(
    graph: AppGraph,
    kind: String?,
    libraryId: String?,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    var titles by remember { mutableStateOf<List<TitleSummary>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, kind, libraryId) {
        loading = true
        titles = runCatching {
            if (libraryId != null) api.titles.list(libraryId = libraryId, kind = kind, limit = 120).items
            else api.titles.browse(kind = kind, limit = 120).items
        }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background).padding(TvMetrics.frame)) {
        BasicText(
            text = when (kind) {
                "movie" -> strings.favoritesMovies
                "show" -> strings.favoritesShows
                else -> strings.tabMedia
            },
            style = text.tvHeadline.copy(color = colors.foreground),
        )
        Spacer(Modifier.height(16.dp))
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(size = 32.dp, color = colors.accent) }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 136.dp),
                horizontalArrangement = Arrangement.spacedBy(16.dp),
                verticalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                items(titles, key = { it.id }) { t ->
                    TvPosterCard(
                        title = t.name,
                        subtitle = t.year?.toString(),
                        artwork = t.images.poster,
                        watched = t.watched,
                        onClick = { onNavigate(Route.TitleDetail(t.id)) },
                    )
                }
            }
        }
    }
}

@Composable
fun TvTitleScreen(
    graph: AppGraph,
    titleId: String,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()

    var title by remember { mutableStateOf<Title?>(null) }
    var items by remember { mutableStateOf<List<MediaItem>>(emptyList()) }

    LaunchedEffect(api, titleId) {
        title = runCatching { api.titles.get(titleId) }.getOrNull()
        items = runCatching { api.titles.items(id = titleId) }.getOrDefault(emptyList())
    }

    val current = title
    if (current == null) {
        Box(Modifier.fillMaxSize().background(colors.background), contentAlignment = Alignment.Center) {
            Spinner(size = 32.dp, color = colors.accent)
        }
        return
    }
    val playItem = current.next ?: items.firstOrNull()

    Box(modifier = Modifier.fillMaxSize().background(colors.background)) {
        MatineeArtwork(artwork = current.images.backdrop ?: current.images.poster, size = ArtworkSize.LARGE, modifier = Modifier.fillMaxSize())
        TvBackdropScrim()

        LazyColumn(
            contentPadding = PaddingValues(TvMetrics.frame),
            verticalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            item(key = "tv-head") {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    BasicText(current.name, style = text.tvDisplay.copy(color = colors.foreground))
                    val meta = listOfNotNull(
                        current.year?.toString(),
                        formatRuntime(current.runtimeMinutes, strings),
                        current.contentRating,
                    ).joinToString(" · ")
                    if (meta.isNotEmpty()) BasicText(meta, style = text.tvFacts.copy(color = colors.mutedForeground))
                    current.overview?.takeIf { it.isNotBlank() }?.let { ov ->
                        BasicText(
                            text = ov,
                            style = text.tvBody.copy(color = colors.foreground.copy(alpha = 0.85f)),
                            maxLines = 4,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.fillMaxWidth(0.7f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        if (playItem != null) {
                            TvButton(label = strings.playerPlay, icon = Lucide.play, primary = true, onClick = { onNavigate(Route.Play(playItem.id)) })
                        }
                        TvButton(
                            label = if (current.favorite) "Favorited" else "Favorite",
                            icon = if (current.favorite) Lucide.heartFilled else Lucide.heart,
                            onClick = {
                                scope.launch {
                                    runCatching { api.favorites.set(current.id, !current.favorite) }
                                        .onSuccess { title = current.copy(favorite = !current.favorite) }
                                }
                            },
                        )
                        TvButton(
                            label = if (current.watched) "Watched" else "Mark watched",
                            icon = Lucide.check,
                            onClick = {
                                scope.launch {
                                    runCatching { api.playback.setTitleWatched(current.id, !current.watched) }
                                        .onSuccess { title = current.copy(watched = !current.watched) }
                                }
                            },
                        )
                    }
                }
            }

            val allSeasons = current.seasons + listOfNotNull(current.specials)
            if (allSeasons.isNotEmpty()) {
                item(key = "tv-seasons") {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        BasicText(strings.favoritesSeasons, style = text.tvTitle.copy(color = colors.foreground))
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            items(allSeasons, key = { it.number ?: -1 }) { s ->
                                TvPosterCard(
                                    title = s.name.ifBlank { seasonName(s.number, strings) },
                                    subtitle = "${s.watchedCount}/${s.itemCount}",
                                    artwork = s.poster ?: current.images.poster,
                                    watched = s.itemCount > 0 && s.watchedCount >= s.itemCount,
                                    onClick = { onNavigate(Route.SeasonDetail(current.id, s.number)) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun TvDiscoverScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    var rails by remember { mutableStateOf<DiscoverRails?>(null) }
    var rows by remember { mutableStateOf<Map<String, List<CatalogBrowseTitle>>>(emptyMap()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api) {
        loading = true
        runCatching {
            val r = api.discover.rails()
            rails = r
            val map = LinkedHashMap<String, List<CatalogBrowseTitle>>()
            for (rail in r.rails) {
                val res = runCatching { api.discover.row(rail.id, rail.seed) }.getOrNull()
                if (res != null && res.items.isNotEmpty()) map[rail.id] = res.items
            }
            rows = map
        }
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background).padding(vertical = TvMetrics.frame)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = TvMetrics.frame),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            BasicText(strings.tabExplore, style = text.tvHeadline.copy(color = colors.foreground))
            TvButton(label = strings.webSettingsSectionRequestsLabel, icon = Lucide.inbox, onClick = { onNavigate(Route.Requests()) })
        }
        Spacer(Modifier.height(16.dp))
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { Spinner(size = 32.dp, color = colors.accent) }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(22.dp)) {
                for (rail in rails?.rails.orEmpty()) {
                    val items = rows[rail.id].orEmpty()
                    if (items.isNotEmpty()) {
                        item(key = rail.id) {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                BasicText(
                                    text = rail.seed?.name ?: rail.id.replace('_', ' '),
                                    style = text.tvTitle.copy(color = colors.foreground),
                                    modifier = Modifier.padding(horizontal = TvMetrics.frame),
                                )
                                LazyRow(
                                    contentPadding = PaddingValues(horizontal = TvMetrics.frame),
                                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                                ) {
                                    items(items, key = { "${it.ref.kind}:${it.ref.provider}:${it.ref.providerId}" }) { item ->
                                        TvPosterCard(
                                            title = item.name,
                                            subtitle = item.year?.toString(),
                                            artwork = item.poster,
                                            onClick = { onNavigate(Route.CatalogDetail(item.ref.kind, item.ref.provider, item.ref.providerId)) },
                                        )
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
fun TvRequestsScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val hubVersion by graph.requestsHub.version.collectAsState()
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    var items by remember { mutableStateOf<List<RequestItem>>(emptyList()) }
    var confirmCancel by remember { mutableStateOf<RequestItem?>(null) }

    LaunchedEffect(api, hubVersion) {
        items = runCatching { api.requests.mine(limit = 50).items }.getOrDefault(emptyList())
    }

    Box(modifier = Modifier.fillMaxSize().background(colors.background)) {
        Column(modifier = Modifier.fillMaxSize().padding(TvMetrics.frame), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            BasicText(strings.webSettingsSectionRequestsLabel, style = text.tvHeadline.copy(color = colors.foreground))
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(items, key = { it.id }) { req ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            BasicText(req.title.name, style = text.tvLabel.copy(color = colors.foreground))
                            BasicText(req.state, style = text.tvCaption.copy(color = colors.mutedForeground))
                        }
                        TvButton(label = strings.webRequestsCancel, destructive = true, onClick = { confirmCancel = req })
                    }
                }
            }
        }

        // TV request actions always confirm with Cancel focused (`undo = false`).
        confirmCancel?.let { target ->
            TvConfirmPanel(
                visible = true,
                title = strings.webRequestsCancel,
                message = strings.tvRequestsCancelDescription,
                confirmLabel = strings.webRequestsCancel,
                cancelLabel = strings.tvRequestsKeep,
                destructive = true,
                onDismiss = { confirmCancel = null },
                onConfirm = {
                    confirmCancel = null
                    graph.requestsHub.holdAndRun(
                        ids = listOf(target.id),
                        message = strings.webRequestsToastCancelled(target.title.name),
                        undo = false,
                    ) {
                        api.requests.cancel(RequestId(target.id))
                    }
                },
            )
        }
    }
}

@Composable
fun TvProfileScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val user = st.currentUser ?: return
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    var stats by remember { mutableStateOf<WatchStats?>(null) }

    LaunchedEffect(api, user.username) {
        stats = runCatching { api.profiles.stats(user.username, range = "30d", timeZone = graph.platform.device.timeZone) }.getOrNull()
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().background(colors.background),
        contentPadding = PaddingValues(TvMetrics.frame),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item(key = "head") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column {
                    BasicText(user.displayName ?: user.username, style = text.tvHeadline.copy(color = colors.foreground))
                    BasicText("@${user.username}", style = text.tvCaption.copy(color = colors.mutedForeground))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    TvButton(label = strings.favoritesTitle, icon = Lucide.heart, onClick = { onNavigate(Route.Favorites) })
                    TvButton(label = strings.profileRecent, icon = Lucide.clock, onClick = { onNavigate(Route.Recent) })
                }
            }
        }
        stats?.let { s ->
            item(key = "tv-chart") {
                WatchTimeChartCard(
                    title = strings.webStatsFigureWatchTime,
                    buckets = s.buckets,
                    scaleTop = s.scaleTop,
                    totalSeconds = s.totals.watchSeconds,
                    plays = s.totals.plays,
                )
            }
            if (s.activity.isNotEmpty()) {
                item(key = "tv-heat") {
                    ViewingTimesHeatmapCard(title = strings.webStatsHeatmapTitle, cells = s.activity)
                }
            }
        }
    }
}

@Composable
fun TvSettingsScreen(
    graph: AppGraph,
) {
    val st by graph.session.state.collectAsState()
    val prefs by graph.playerPrefs.state.collectAsState()
    val localeOverride by graph.localeStore.override.collectAsState()
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val scope = rememberCoroutineScope()

    val categories = listOf(
        "playback" to strings.settingsPagePlayback,
        "subtitles" to strings.settingsSubtitlesTitle,
        "languages" to "Languages",
        "devices" to strings.tvSettingsDevices,
        "account" to strings.tvSettingsAccount,
        "about" to strings.aboutTitle,
    )
    var selected by remember { mutableStateOf("playback") }
    var confirmSignOut by remember { mutableStateOf(false) }
    var showServers by remember { mutableStateOf(false) }
    var logText by remember { mutableStateOf<String?>(null) }

    Box(modifier = Modifier.fillMaxSize().background(colors.background)) {
        Row(
            modifier = Modifier.fillMaxSize().padding(TvMetrics.frame),
            horizontalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            Column(modifier = Modifier.width(240.dp).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                BasicText(strings.webSettingsTitle, style = text.tvHeadline.copy(color = colors.foreground))
                Spacer(Modifier.height(8.dp))
                for ((id, label) in categories) {
                    TvButton(
                        label = label,
                        primary = selected == id,
                        modifier = Modifier.fillMaxWidth(),
                        onClick = { selected = id },
                    )
                }
            }

            LazyColumn(
                modifier = Modifier.weight(1f).fillMaxHeight(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                when (selected) {
                    "playback" -> {
                        if (graph.platform.playerHost.supportsMedia3) {
                            item(key = "engine") {
                                TvButton(
                                    label = "${strings.playerStatsEngine}: ${prefs.engine.id.uppercase()}",
                                    onClick = {
                                        val next = if (prefs.engine == PlayerEngineKind.MPV) PlayerEngineKind.MEDIA3 else PlayerEngineKind.MPV
                                        graph.playerPrefs.update { it.copy(engine = next) }
                                    },
                                )
                            }
                        }
                        item(key = "fps") {
                            TvButton(
                                label = "${strings.tvSettingsFrameRate}: ${if (prefs.matchFrameRate) "On" else "Off"}",
                                onClick = { graph.playerPrefs.update { it.copy(matchFrameRate = !it.matchFrameRate) } },
                            )
                        }
                        item(key = "autoplay") {
                            TvButton(
                                label = "${strings.playerUpNext}: ${if (prefs.autoplayNext) "On" else "Off"}",
                                onClick = { graph.playerPrefs.update { it.copy(autoplayNext = !it.autoplayNext) } },
                            )
                        }
                    }
                    "subtitles" -> {
                        item(key = "scale") {
                            val idx = SUBTITLE_SCALES.indexOf(prefs.subtitleScale).coerceAtLeast(0)
                            TvButton(
                                label = "${strings.settingsSubtitlesSize}: ${(prefs.subtitleScale * 100).toInt()}%",
                                onClick = {
                                    val next = SUBTITLE_SCALES[(idx + 1) % SUBTITLE_SCALES.size]
                                    graph.playerPrefs.update { it.copy(subtitleScale = next) }
                                },
                            )
                        }
                        item(key = "color") {
                            val idx = SubtitleColorChoice.entries.indexOf(prefs.subtitleColor)
                            TvButton(
                                label = "${strings.settingsSubtitlesColor}: ${prefs.subtitleColor.id}",
                                onClick = {
                                    val next = SubtitleColorChoice.entries[(idx + 1) % SubtitleColorChoice.entries.size]
                                    graph.playerPrefs.update { it.copy(subtitleColor = next) }
                                },
                            )
                        }
                        item(key = "edge") {
                            val idx = SubtitleEdge.entries.indexOf(prefs.subtitleEdge)
                            TvButton(
                                label = "${strings.settingsSubtitlesEdge}: ${prefs.subtitleEdge.id}",
                                onClick = {
                                    val next = SubtitleEdge.entries[(idx + 1) % SubtitleEdge.entries.size]
                                    graph.playerPrefs.update { it.copy(subtitleEdge = next) }
                                },
                            )
                        }
                    }
                    "languages" -> {
                        item(key = "lang") {
                            val current = localeOverride
                            TvButton(
                                label = "App language: ${current?.tag ?: "System"}",
                                onClick = {
                                    val next = when (current) {
                                        null -> AppLanguage.EN
                                        AppLanguage.EN -> AppLanguage.DE
                                        AppLanguage.DE -> null
                                    }
                                    graph.localeStore.set(next)
                                },
                            )
                        }
                    }
                    "devices" -> {
                        item(key = "dev") {
                            KitCard {
                                BasicText(strings.tvSettingsThisTv, style = text.tvLabel.copy(color = colors.foreground))
                                BasicText(graph.platform.device.name, style = text.tvCaption.copy(color = colors.mutedForeground))
                            }
                        }
                    }
                    "account" -> {
                        item(key = "acct") {
                            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                TvButton(label = strings.serversTitle, icon = Lucide.server, onClick = { showServers = true })
                                TvButton(label = "Sign out", icon = Lucide.logOut, destructive = true, onClick = { confirmSignOut = true })
                            }
                        }
                    }
                    "about" -> {
                        item(key = "about") {
                            KitCard {
                                BasicText("${strings.aboutVersion}: ${graph.platform.device.appVersion}", style = text.tvLabel.copy(color = colors.foreground))
                                BasicText("${strings.aboutDevice}: ${graph.platform.device.systemName} ${graph.platform.device.osVersion}", style = text.tvCaption.copy(color = colors.mutedForeground))
                                Spacer(Modifier.height(8.dp))
                                TvButton(
                                    label = "Show app log",
                                    onClick = {
                                        scope.launch {
                                            val raw = graph.platform.system.readLog(MAX_LOG_LINES)
                                            logText = formatAppLog(
                                                raw,
                                                KnownLogValues(
                                                    server = st.activeServer?.display,
                                                    account = listOfNotNull(st.currentUser?.username, st.currentUser?.displayName),
                                                ),
                                            )
                                        }
                                    },
                                )
                                logText?.let { body ->
                                    BasicText(body, style = text.xs.copy(color = colors.mutedForeground))
                                }
                            }
                        }
                    }
                }
            }
        }

        TvServerPanel(visible = showServers, graph = graph, onDismiss = { showServers = false })

        // TV sign-out confirms with Cancel focused.
        TvConfirmPanel(
            visible = confirmSignOut,
            title = "Sign out",
            message = strings.tvSignOutDescription,
            confirmLabel = "Sign out",
            cancelLabel = strings.commonCancel,
            destructive = true,
            onDismiss = { confirmSignOut = false },
            onConfirm = {
                confirmSignOut = false
                scope.launch { graph.session.signOut() }
            },
        )
    }
}
