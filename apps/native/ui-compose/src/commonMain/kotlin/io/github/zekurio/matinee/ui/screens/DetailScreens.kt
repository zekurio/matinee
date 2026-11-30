package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.ArtworkSize
import io.github.zekurio.matinee.api.Explicit
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.MetadataMatch
import io.github.zekurio.matinee.api.Permission
import io.github.zekurio.matinee.api.Person
import io.github.zekurio.matinee.api.RemoteImage
import io.github.zekurio.matinee.api.Title
import io.github.zekurio.matinee.core.ToastKind
import io.github.zekurio.matinee.core.can
import io.github.zekurio.matinee.core.formatRating
import io.github.zekurio.matinee.core.formatRuntime
import io.github.zekurio.matinee.core.isWatched
import io.github.zekurio.matinee.core.itemNames
import io.github.zekurio.matinee.core.mediaFlags
import io.github.zekurio.matinee.core.seasonName
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ActionSheet
import io.github.zekurio.matinee.ui.kit.ActionSheetItem
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.ChipStrip
import io.github.zekurio.matinee.ui.kit.ErrorState
import io.github.zekurio.matinee.ui.kit.ExpandableText
import io.github.zekurio.matinee.ui.kit.KitBadge
import io.github.zekurio.matinee.ui.kit.KitCard
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeButton
import io.github.zekurio.matinee.ui.kit.MatineeTextField
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.PageHeader
import io.github.zekurio.matinee.ui.kit.SectionHeader
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.kit.WatchProgressBar
import io.github.zekurio.matinee.ui.kit.WatchedBadge
import io.github.zekurio.matinee.ui.media.MatineeArtwork
import io.github.zekurio.matinee.ui.media.MatineeImageUrl
import io.github.zekurio.matinee.ui.media.MediaRail
import io.github.zekurio.matinee.ui.media.PersonChipCard
import io.github.zekurio.matinee.ui.media.PosterCard
import io.github.zekurio.matinee.ui.media.TitlePosterCard
import io.github.zekurio.matinee.ui.media.progressFractionOf
import kotlinx.coroutines.launch

@Composable
fun TitleScreen(
    graph: AppGraph,
    titleId: String,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val user = st.currentUser
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val scope = rememberCoroutineScope()

    var title by remember { mutableStateOf<Title?>(null) }
    var items by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var reloadNonce by remember { mutableIntStateOf(0) }
    var showMenu by remember { mutableStateOf(false) }
    var downloadTarget by remember { mutableStateOf<MediaItem?>(null) }

    LaunchedEffect(api, titleId, reloadNonce) {
        loading = title == null
        error = null
        try {
            val t = api.titles.get(titleId)
            title = t
            items = runCatching { api.titles.items(id = titleId) }.getOrDefault(emptyList())
        } catch (cause: Throwable) {
            error = cause.message ?: strings.titleLoadError
        } finally {
            loading = false
        }
    }

    val current = title
    val primaryItem = current?.next ?: items.firstOrNull()

    Box(modifier = Modifier.fillMaxSize().background(colors.background)) {
        when {
            loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
            error != null && current == null -> ErrorState(message = error, onRetry = { reloadNonce++ }, onHome = onBack, modifier = Modifier.fillMaxSize())
            current != null -> LazyColumn(
                contentPadding = PaddingValues(bottom = 32.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                item(key = "hero") {
                    Box(modifier = Modifier.fillMaxWidth().aspectRatio(16f / 10f)) {
                        MatineeArtwork(
                            artwork = current.images.backdrop ?: current.images.poster,
                            size = ArtworkSize.LARGE,
                            contentDescription = current.name,
                            modifier = Modifier.fillMaxSize(),
                        )
                        Box(
                            modifier = Modifier.fillMaxSize().background(
                                Brush.verticalGradient(
                                    0f to Color.Black.copy(alpha = 0.45f),
                                    0.45f to Color.Transparent,
                                    1f to colors.background,
                                ),
                            ),
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(14.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            MatineeButton(onClick = onBack, icon = Lucide.arrowLeft, look = ButtonLook.SCRIM, size = ButtonSize.ICON)
                            MatineeButton(onClick = { showMenu = true }, icon = Lucide.ellipsis, look = ButtonLook.SCRIM, size = ButtonSize.ICON)
                        }
                    }
                }

                item(key = "header") {
                    Column(
                        modifier = Modifier.padding(horizontal = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        BasicText(
                            text = current.name,
                            style = text.xxl.copy(fontWeight = FontWeight.Bold, color = colors.foreground),
                        )
                        val facts = listOfNotNull(
                            current.year?.toString(),
                            formatRuntime(current.runtimeMinutes, strings),
                            current.contentRating,
                            current.rating?.let { "★ ${formatRating(it, strings)}" },
                        ).joinToString(" · ")
                        if (facts.isNotEmpty()) {
                            BasicText(text = facts, style = text.sm.copy(color = colors.mutedForeground))
                        }
                        if (current.genres.isNotEmpty()) {
                            ChipStrip(
                                items = current.genres.map { it to it },
                                selectedId = null,
                                onSelect = { g -> onNavigate(Route.Browse(genre = g)) },
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            if (primaryItem != null) {
                                MatineeButton(
                                    onClick = { onNavigate(Route.Play(primaryItem.id)) },
                                    label = strings.playerPlay,
                                    icon = Lucide.play,
                                    look = ButtonLook.PRIMARY,
                                    size = ButtonSize.LG,
                                    modifier = Modifier.weight(1f),
                                )
                            }
                            MatineeButton(
                                onClick = {
                                    scope.launch {
                                        runCatching { api.favorites.set(titleId = current.id, favorite = !current.favorite) }
                                            .onSuccess {
                                                title = current.copy(favorite = !current.favorite)
                                                graph.notifyMediaChanged()
                                            }
                                    }
                                },
                                icon = if (current.favorite) Lucide.heartFilled else Lucide.heart,
                                look = if (current.favorite) ButtonLook.TINTED else ButtonLook.OUTLINE,
                                size = ButtonSize.ICON,
                            )
                            MatineeButton(
                                onClick = {
                                    scope.launch {
                                        runCatching { api.playback.setTitleWatched(titleId = current.id, watched = !current.watched) }
                                            .onSuccess {
                                                title = current.copy(watched = !current.watched)
                                                graph.notifyMediaChanged()
                                            }
                                    }
                                },
                                icon = Lucide.check,
                                look = if (current.watched) ButtonLook.TINTED else ButtonLook.OUTLINE,
                                size = ButtonSize.ICON,
                            )
                            if (primaryItem != null && graph.platform.downloads.supported) {
                                MatineeButton(
                                    onClick = { downloadTarget = primaryItem },
                                    icon = Lucide.download,
                                    look = ButtonLook.OUTLINE,
                                    size = ButtonSize.ICON,
                                )
                            }
                        }
                        current.overview?.takeIf { it.isNotBlank() }?.let { ov ->
                            ExpandableText(body = ov)
                        }
                    }
                }

                // Seasons (for TV shows)
                val allSeasons = current.seasons + listOfNotNull(current.specials)
                if (allSeasons.isNotEmpty()) {
                    item(key = "seasons") {
                        MediaRail(
                            title = strings.favoritesSeasons,
                            items = allSeasons,
                            key = { it.number ?: -1 },
                        ) { s ->
                            PosterCard(
                                title = s.name.ifBlank { seasonName(s.number, strings) },
                                subtitle = "${s.watchedCount}/${s.itemCount}",
                                artwork = s.poster ?: current.images.poster,
                                watched = s.itemCount > 0 && s.watchedCount >= s.itemCount,
                                onClick = { onNavigate(Route.SeasonDetail(current.id, s.number)) },
                            )
                        }
                    }
                }

                // Cast & Crew
                if (current.credits.isNotEmpty()) {
                    item(key = "cast") {
                        MediaRail(
                            title = strings.searchSectionCast,
                            items = current.credits.take(24),
                            key = { "${it.name}:${it.kind}:${it.role.orEmpty()}" },
                        ) { c ->
                            PersonChipCard(
                                name = c.name,
                                role = c.role,
                                portrait = c.photo,
                                onClick = { onNavigate(Route.Person(c.name, c.tmdbId)) },
                            )
                        }
                    }
                }

                // Media files / probe specs for movies
                if (allSeasons.isEmpty() && items.isNotEmpty()) {
                    item(key = "files") {
                        Column(
                            modifier = Modifier.padding(horizontal = 16.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            for (it in items) {
                                val flags = mediaFlags(it)
                                KitCard(onClick = { onNavigate(Route.Play(it.id)) }) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                    ) {
                                        BasicText(
                                            text = it.fileTitle,
                                            style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
                                            modifier = Modifier.weight(1f),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                        if (flags.isNotEmpty()) {
                                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                for (flag in flags) KitBadge(label = flag)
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

    if (showMenu && current != null) {
        val canManage = can(user, Permission.titleUpdate)
        ActionSheet(
            title = current.name,
            onDismiss = { showMenu = false },
            items = buildList {
                if (primaryItem != null) {
                    add(ActionSheetItem(label = strings.actionsPlayFromStart, icon = Lucide.play) {
                        onNavigate(Route.Play(primaryItem.id, startAt = 0.0))
                    })
                }
                if (canManage) {
                    add(ActionSheetItem(label = "Refresh metadata", icon = Lucide.refreshCw) {
                        scope.launch {
                            runCatching { api.titles.refresh(current.id) }
                                .onSuccess {
                                    graph.toasts.show("Metadata refresh queued", kind = ToastKind.SUCCESS)
                                    reloadNonce++
                                }
                        }
                    })
                    add(ActionSheetItem(label = "Identify", icon = Lucide.search) {
                        onNavigate(Route.Identify(current.id))
                    })
                    add(ActionSheetItem(label = "Images", icon = Lucide.image) {
                        onNavigate(Route.Images(current.id))
                    })
                }
            },
        )
    }

    downloadTarget?.let { item ->
        DownloadSheet(graph = graph, item = item, onDismiss = { downloadTarget = null })
    }
}

@Composable
fun SeasonScreen(
    graph: AppGraph,
    titleId: String,
    seasonNumber: Int?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    var title by remember { mutableStateOf<Title?>(null) }
    var episodes by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, titleId, seasonNumber) {
        loading = true
        title = runCatching { api.titles.get(titleId) }.getOrNull()
        episodes = runCatching { api.titles.items(id = titleId, season = Explicit(seasonNumber)) }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = seasonName(seasonNumber, strings),
            subtitle = title?.name,
            onBack = onBack,
        )
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(episodes, key = { it.id }) { ep ->
                    val names = itemNames(ep, strings)
                    KitCard(onClick = { onNavigate(Route.EpisodeDetail(ep.id)) }) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Box(
                                modifier = Modifier
                                    .width(124.dp)
                                    .aspectRatio(16f / 9f)
                                    .clip(RoundedCornerShape(KitRadius.md)),
                            ) {
                                MatineeArtwork(
                                    artwork = ep.episode?.still ?: ep.title?.images?.backdrop,
                                    size = ArtworkSize.SMALL,
                                    modifier = Modifier.fillMaxSize(),
                                )
                                if (isWatched(ep)) {
                                    WatchedBadge(modifier = Modifier.align(Alignment.TopEnd).padding(4.dp), size = 18.dp)
                                }
                                progressFractionOf(ep)?.takeIf { it > 0.01f }?.let { frac ->
                                    WatchProgressBar(progress = frac, modifier = Modifier.align(Alignment.BottomCenter))
                                }
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                ep.label.code?.let { code ->
                                    BasicText(text = code, style = text.xs.copy(color = colors.accent, fontWeight = FontWeight.SemiBold))
                                }
                                BasicText(
                                    text = names.title,
                                    style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                ep.episode?.overview?.let { ov ->
                                    BasicText(
                                        text = ov,
                                        style = text.xs.copy(color = colors.mutedForeground),
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                            MatineeButton(
                                onClick = { onNavigate(Route.Play(ep.id)) },
                                icon = Lucide.play,
                                look = ButtonLook.TINTED,
                                size = ButtonSize.ICON_SM,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun EpisodeScreen(
    graph: AppGraph,
    itemId: String,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val scope = rememberCoroutineScope()

    var item by remember { mutableStateOf<MediaItem?>(null) }
    var loading by remember { mutableStateOf(true) }
    var showDownload by remember { mutableStateOf(false) }

    LaunchedEffect(api, itemId) {
        loading = true
        item = runCatching { api.media.get(itemId) }.getOrNull()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = item?.let { itemNames(it, strings).title } ?: "",
            subtitle = item?.label?.showName,
            onBack = onBack,
        )
        if (loading || item == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            val ep = item!!
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                item(key = "still") {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .aspectRatio(16f / 9f)
                            .clip(RoundedCornerShape(KitRadius.panel)),
                    ) {
                        MatineeArtwork(
                            artwork = ep.episode?.still ?: ep.title?.images?.backdrop,
                            size = ArtworkSize.LARGE,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                }
                item(key = "actions") {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        MatineeButton(
                            onClick = { onNavigate(Route.Play(ep.id)) },
                            label = strings.playerPlay,
                            icon = Lucide.play,
                            look = ButtonLook.PRIMARY,
                            size = ButtonSize.LG,
                            modifier = Modifier.weight(1f),
                        )
                        MatineeButton(
                            onClick = {
                                scope.launch {
                                    runCatching { api.playback.setWatched(itemId = ep.id, watched = !isWatched(ep)) }
                                        .onSuccess {
                                            item = api.media.get(ep.id)
                                            graph.notifyMediaChanged()
                                        }
                                }
                            },
                            icon = Lucide.check,
                            look = if (isWatched(ep)) ButtonLook.TINTED else ButtonLook.OUTLINE,
                            size = ButtonSize.ICON,
                        )
                        if (graph.platform.downloads.supported) {
                            MatineeButton(
                                onClick = { showDownload = true },
                                icon = Lucide.download,
                                look = ButtonLook.OUTLINE,
                                size = ButtonSize.ICON,
                            )
                        }
                    }
                }
                val flags = mediaFlags(ep)
                if (flags.isNotEmpty()) {
                    item(key = "flags") {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            for (f in flags) KitBadge(label = f)
                        }
                    }
                }
                ep.episode?.overview?.takeIf { it.isNotBlank() }?.let { ov ->
                    item(key = "overview") {
                        ExpandableText(body = ov)
                    }
                }
            }
        }
    }

    if (showDownload && item != null) {
        DownloadSheet(graph = graph, item = item!!, onDismiss = { showDownload = false })
    }
}

@Composable
fun PersonScreen(
    graph: AppGraph,
    name: String,
    tmdbId: String?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    var person by remember { mutableStateOf<Person?>(null) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, name, tmdbId) {
        loading = true
        person = runCatching { api.people.get(name = name, tmdbId = tmdbId) }.getOrNull()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = name, onBack = onBack)
        if (loading || person == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            val p = person!!
            LazyColumn(
                contentPadding = PaddingValues(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp),
            ) {
                p.profile?.biography?.takeIf { it.isNotBlank() }?.let { bio ->
                    item(key = "bio") {
                        Box(Modifier.padding(horizontal = 16.dp)) {
                            ExpandableText(body = bio, collapsedLines = 5)
                        }
                    }
                }
                if (p.credits.isNotEmpty()) {
                    item(key = "library") {
                        MediaRail(
                            title = MatineeTheme.strings.tabMedia,
                            items = p.credits,
                            key = { "${it.title.id}:${it.role.orEmpty()}" },
                        ) { c ->
                            TitlePosterCard(title = c.title, onClick = { onNavigate(Route.TitleDetail(c.title.id)) })
                        }
                    }
                }
                if (p.catalog.isNotEmpty()) {
                    item(key = "catalog") {
                        MediaRail(
                            title = MatineeTheme.strings.tabExplore,
                            items = p.catalog,
                            key = { "${it.ref.kind}:${it.ref.provider}:${it.ref.providerId}" },
                        ) { c ->
                            PosterCard(
                                title = c.name,
                                subtitle = c.year?.toString(),
                                artwork = c.poster,
                                onClick = { onNavigate(Route.CatalogDetail(c.ref.kind, c.ref.provider, c.ref.providerId)) },
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun IdentifyScreen(
    graph: AppGraph,
    titleId: String,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val scope = rememberCoroutineScope()

    var query by remember { mutableStateOf("") }
    var matches by remember { mutableStateOf<List<MetadataMatch>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }

    LaunchedEffect(api, titleId) {
        val t = runCatching { api.titles.get(titleId) }.getOrNull()
        if (t != null) query = t.name
    }

    fun search() {
        val q = query.trim()
        if (q.isEmpty()) return
        scope.launch {
            loading = true
            matches = runCatching { api.titles.findMatches(id = titleId, query = q) }.getOrDefault(emptyList())
            loading = false
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = "Identify", onBack = onBack)
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MatineeTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = "Title",
                onSubmit = { search() },
                modifier = Modifier.weight(1f),
            )
            MatineeButton(onClick = { search() }, icon = Lucide.search, look = ButtonLook.PRIMARY, size = ButtonSize.ICON, loading = loading)
        }
        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(matches, key = { "${it.provider}:${it.id}" }) { m ->
                KitCard(
                    onClick = {
                        scope.launch {
                            runCatching { api.titles.identify(id = titleId, providerId = m.id) }
                                .onSuccess {
                                    graph.notifyMediaChanged()
                                    onBack()
                                }
                        }
                    },
                ) {
                    BasicText(
                        text = m.name + (m.year?.let { " ($it)" } ?: ""),
                        style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                    )
                    m.overview?.let { ov ->
                        BasicText(text = ov, style = text.xs.copy(color = colors.mutedForeground), maxLines = 3, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
        }
    }
}

@Composable
fun ImagesScreen(
    graph: AppGraph,
    titleId: String,
    season: Int?,
    episode: Int?,
    onBack: () -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    val scope = rememberCoroutineScope()
    var kind by remember { mutableStateOf("poster") }
    var remotes by remember { mutableStateOf<List<RemoteImage>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, titleId, season, episode, kind) {
        loading = true
        remotes = runCatching {
            api.titles.remoteImages(id = titleId, slot = kind, season = season, episode = episode)
        }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = "Images", onBack = onBack)
        ChipStrip(
            items = listOf("poster" to "Poster", "backdrop" to "Backdrop", "logo" to "Logo"),
            selectedId = kind,
            onSelect = { kind = it },
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
        )
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(remotes, key = { it.id }) { img ->
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .aspectRatio(if (kind == "poster") 2f / 3f else 16f / 9f)
                            .clip(RoundedCornerShape(KitRadius.panel))
                            .border(1.dp, colors.border, RoundedCornerShape(KitRadius.panel))
                            .clickable {
                                scope.launch {
                                    runCatching {
                                        api.titles.setImage(
                                            id = titleId,
                                            slot = kind,
                                            imageId = img.id,
                                            season = season,
                                            episode = episode,
                                        )
                                    }.onSuccess {
                                        graph.notifyMediaChanged()
                                        onBack()
                                    }
                                }
                            },
                    ) {
                        MatineeArtwork(artwork = img.preview, size = ArtworkSize.MEDIUM, modifier = Modifier.fillMaxSize())
                    }
                }
            }
        }
    }
}
