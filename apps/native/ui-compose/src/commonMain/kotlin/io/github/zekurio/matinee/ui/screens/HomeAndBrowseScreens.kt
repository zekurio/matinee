package io.github.zekurio.matinee.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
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
import io.github.zekurio.matinee.api.FeaturedTitle
import io.github.zekurio.matinee.api.Favorites
import io.github.zekurio.matinee.api.Library
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.NextUpEntry
import io.github.zekurio.matinee.api.SearchResults
import io.github.zekurio.matinee.api.TitleFilters
import io.github.zekurio.matinee.api.TitleKind
import io.github.zekurio.matinee.api.TitleSummary
import io.github.zekurio.matinee.api.WatchedEntry
import io.github.zekurio.matinee.core.foldSearchText
import io.github.zekurio.matinee.core.formatRuntime
import io.github.zekurio.matinee.core.itemNames
import io.github.zekurio.matinee.downloads.HomeSnapshot
import io.github.zekurio.matinee.navigation.Route
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.ChipStrip
import io.github.zekurio.matinee.ui.kit.EmptyState
import io.github.zekurio.matinee.ui.kit.ErrorState
import io.github.zekurio.matinee.ui.kit.KitBadge
import io.github.zekurio.matinee.ui.kit.KitIcon
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.KitSheet
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeButton
import io.github.zekurio.matinee.ui.kit.MatineeTextField
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.MatineeWordmark
import io.github.zekurio.matinee.ui.kit.PageHeader
import io.github.zekurio.matinee.ui.kit.SectionHeader
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.kit.WidthClass
import io.github.zekurio.matinee.ui.media.MatineeArtwork
import io.github.zekurio.matinee.ui.media.MatineeAvatar
import io.github.zekurio.matinee.ui.media.MediaRail
import io.github.zekurio.matinee.ui.media.PersonChipCard
import io.github.zekurio.matinee.ui.media.PosterCard
import io.github.zekurio.matinee.ui.media.TitlePosterCard
import io.github.zekurio.matinee.ui.media.WideMediaCard
import io.github.zekurio.matinee.ui.media.progressFractionOf
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay

@Composable
fun HomeScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val sessionState by graph.session.state.collectAsState()
    val mediaTick by graph.mediaChanges.collectAsState()
    val strings = MatineeTheme.strings

    if (sessionState.isOffline) {
        OfflineHomeScreen(graph = graph, onNavigate = onNavigate)
        return
    }

    val api = sessionState.api ?: return
    val origin = sessionState.activeOrigin

    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var featured by remember { mutableStateOf<List<FeaturedTitle>>(emptyList()) }
    var continueWatching by remember { mutableStateOf<List<MediaItem>>(emptyList()) }
    var nextUp by remember { mutableStateOf<List<NextUpEntry>>(emptyList()) }
    var libraries by remember { mutableStateOf<List<Library>>(emptyList()) }
    var libraryTitles by remember { mutableStateOf<Map<String, List<TitleSummary>>>(emptyMap()) }
    var reloadNonce by remember { mutableIntStateOf(0) }

    LaunchedEffect(api, mediaTick, reloadNonce) {
        loading = featured.isEmpty() && continueWatching.isEmpty() && libraryTitles.isEmpty()
        error = null
        try {
            coroutineScope {
                val featJob = async { runCatching { api.home.featured(limit = 8) }.getOrDefault(emptyList()) }
                val cwJob = async { runCatching { api.home.continueWatching(limit = 20) }.getOrDefault(emptyList()) }
                val nextJob = async { runCatching { api.home.nextUp(limit = 20) }.getOrDefault(emptyList()) }
                val libsJob = async { api.libraries.list() }

                val feat = featJob.await()
                val cw = cwJob.await()
                val nxt = nextJob.await()
                val libs = libsJob.await()

                featured = feat
                continueWatching = cw
                nextUp = nxt
                libraries = libs

                if (origin != null) {
                    graph.downloads.saveHomeSnapshot(
                        origin,
                        HomeSnapshot(
                            continueWatchingIds = cw.map { it.id },
                            nextUpIds = nxt.map { it.item.id },
                        ),
                    )
                }

                val shelves = LinkedHashMap<String, List<TitleSummary>>()
                for (lib in libs) {
                    val page = runCatching {
                        api.titles.list(libraryId = lib.id, sort = "added", order = "desc", limit = 16)
                    }.getOrNull()
                    if (page != null && page.items.isNotEmpty()) {
                        shelves[lib.id] = page.items
                    }
                }
                libraryTitles = shelves
            }
        } catch (cause: Throwable) {
            error = cause.message ?: strings.homeLoadFailed
        } finally {
            loading = false
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(MatineeTheme.colors.background)) {
        // Top bar with wordmark, Search, Profile avatar, Settings
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            MatineeWordmark(height = 20.dp)
            Spacer(Modifier.weight(1f))
            MatineeButton(
                onClick = { onNavigate(Route.Search) },
                icon = Lucide.search,
                look = ButtonLook.GHOST,
                size = ButtonSize.ICON,
            )
            MatineeButton(
                onClick = { onNavigate(Route.Favorites) },
                icon = Lucide.heart,
                look = ButtonLook.GHOST,
                size = ButtonSize.ICON,
            )
            MatineeButton(
                onClick = { onNavigate(Route.Settings()) },
                icon = Lucide.settings,
                look = ButtonLook.GHOST,
                size = ButtonSize.ICON,
            )
            val user = sessionState.currentUser
            Box(modifier = Modifier.clickable { onNavigate(Route.Profile) }) {
                MatineeAvatar(
                    name = user?.displayName ?: user?.username,
                    avatarUrl = user?.avatarUrl,
                    size = 32.dp,
                )
            }
        }

        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = MatineeTheme.colors.accent)
            }
        } else if (error != null && featured.isEmpty() && continueWatching.isEmpty() && libraryTitles.isEmpty()) {
            ErrorState(message = error, onRetry = { reloadNonce++ }, modifier = Modifier.fillMaxSize())
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(22.dp),
            ) {
                if (featured.isNotEmpty()) {
                    item(key = "featured") {
                        FeaturedShowcase(
                            items = featured,
                            onPlay = { f -> onNavigate(Route.Play(f.item.id)) },
                            onOpen = { f -> onNavigate(Route.TitleDetail(f.title.id)) },
                        )
                    }
                }

                if (continueWatching.isNotEmpty()) {
                    item(key = "continue") {
                        MediaRail(
                            title = strings.browseContinueWatching,
                            items = continueWatching,
                            key = { it.id },
                        ) { item ->
                            val names = itemNames(item, strings)
                            WideMediaCard(
                                title = names.showName,
                                subtitle = item.label.code?.let { "$it · ${names.title}" } ?: names.title,
                                artwork = item.episode?.still ?: item.title?.images?.backdrop ?: item.title?.images?.poster,
                                progress = progressFractionOf(item),
                                onClick = { onNavigate(Route.Play(item.id)) },
                            )
                        }
                    }
                }

                if (nextUp.isNotEmpty()) {
                    item(key = "next-up") {
                        MediaRail(
                            title = strings.browseNextUp,
                            items = nextUp,
                            key = { it.item.id },
                        ) { entry ->
                            val item = entry.item
                            val names = itemNames(item, strings)
                            WideMediaCard(
                                title = names.showName,
                                subtitle = item.label.code?.let { "$it · ${names.title}" } ?: names.title,
                                artwork = item.episode?.still ?: item.title?.images?.backdrop,
                                progress = progressFractionOf(item),
                                onClick = { onNavigate(Route.EpisodeDetail(item.id)) },
                            )
                        }
                    }
                }

                for (lib in libraries) {
                    val shelf = libraryTitles[lib.id].orEmpty()
                    if (shelf.isNotEmpty()) {
                        item(key = "lib-${lib.id}") {
                            MediaRail(
                                title = lib.name,
                                items = shelf,
                                key = { it.id },
                                actionLabel = strings.commonSeeAll,
                                onAction = { onNavigate(Route.Media(initialLibraryId = lib.id, sortNewest = true)) },
                            ) { title ->
                                TitlePosterCard(
                                    title = title,
                                    onClick = { onNavigate(Route.TitleDetail(title.id)) },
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
private fun FeaturedShowcase(
    items: List<FeaturedTitle>,
    onPlay: (FeaturedTitle) -> Unit,
    onOpen: (FeaturedTitle) -> Unit,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    var index by remember(items) { mutableIntStateOf(0) }
    val current = items[index.coerceIn(0, items.lastIndex)]

    LaunchedEffect(items) {
        if (items.size <= 1) return@LaunchedEffect
        while (true) {
            delay(7_000L)
            index = (index + 1) % items.size
        }
    }

    BoxWithConstraints(modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp)) {
        val isWide = WidthClass.of(maxWidth) != WidthClass.COMPACT
        val aspect = if (isWide) 21f / 9f else 16f / 10f
        val shape = RoundedCornerShape(KitRadius.xl)
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(aspect)
                .clip(shape)
                .border(1.dp, colors.border, shape)
                .clickable { onOpen(current) },
        ) {
            MatineeArtwork(
                artwork = current.title.images.backdrop ?: current.title.images.poster,
                size = ArtworkSize.LARGE,
                contentDescription = current.title.name,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 0.10f),
                            0.5f to Color.Black.copy(alpha = 0.45f),
                            1f to Color.Black.copy(alpha = 0.88f),
                        ),
                    ),
            )
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                BasicText(
                    text = current.title.name,
                    style = (if (isWide) text.xxl else text.xl).copy(fontWeight = FontWeight.Bold, color = Color.White),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                val meta = listOfNotNull(
                    current.title.year?.toString(),
                    formatRuntime(current.title.runtimeMinutes, strings),
                    current.title.contentRating,
                ).joinToString(" · ")
                if (meta.isNotEmpty()) {
                    BasicText(text = meta, style = text.xs.copy(color = Color.White.copy(alpha = 0.8f)))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    MatineeButton(
                        onClick = { onPlay(current) },
                        label = strings.playerPlay,
                        icon = Lucide.play,
                        look = ButtonLook.INVERSE,
                        size = ButtonSize.SM,
                    )
                    MatineeButton(
                        onClick = { onOpen(current) },
                        label = strings.webCommonNotFoundTitle.takeIf { false } ?: strings.commonSeeAll,
                        icon = Lucide.info,
                        look = ButtonLook.SCRIM,
                        size = ButtonSize.SM,
                    )
                }
            }
        }
    }
}

@Composable
private fun OfflineHomeScreen(
    graph: AppGraph,
    onNavigate: (Route) -> Unit,
) {
    val sessionState by graph.session.state.collectAsState()
    val allEntries by graph.downloads.entries.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    val origin = sessionState.activeOrigin
    val finished = remember(allEntries, origin) {
        graph.downloads.finishedForServer(origin).values.toList()
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = strings.downloadsOffline,
            subtitle = sessionState.activeServer?.label,
            trailing = {
                MatineeButton(
                    onClick = { onNavigate(Route.Search) },
                    icon = Lucide.search,
                    look = ButtonLook.GHOST,
                    size = ButtonSize.ICON,
                )
                MatineeButton(
                    onClick = { graph.session.setOfflineMode(false) },
                    label = strings.commonRetry,
                    look = ButtonLook.OUTLINE,
                    size = ButtonSize.SM,
                )
            },
        )
        if (finished.isEmpty()) {
            EmptyState(
                icon = Lucide.download,
                title = strings.downloadsEmpty,
                message = strings.downloadsEmptyHint,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(finished, key = { it.entry.id }) { dl ->
                    val item = dl.meta?.item
                    val title = item?.let { itemNames(it, strings).showName } ?: dl.entry.name
                    val subtitle = item?.label?.code
                    WideMediaCard(
                        title = title,
                        subtitle = subtitle,
                        artwork = item?.title?.images?.backdrop ?: item?.title?.images?.poster,
                        localImagePath = dl.entry.image,
                        progress = item?.let(::progressFractionOf),
                        onClick = { onNavigate(Route.Play(dl.entry.id)) },
                        width = 320.dp,
                    )
                }
            }
        }
    }
}

@Composable
fun MediaScreen(
    graph: AppGraph,
    initialKind: String?,
    initialLibraryId: String?,
    sortNewest: Boolean,
    onNavigate: (Route) -> Unit,
) {
    val sessionState by graph.session.state.collectAsState()
    val api = sessionState.api ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    var libraries by remember { mutableStateOf<List<Library>>(emptyList()) }
    var selectedLibraryId by remember(initialLibraryId) { mutableStateOf(initialLibraryId) }
    var selectedKind by remember(initialKind) { mutableStateOf(initialKind) }
    var sort by remember(sortNewest) { mutableStateOf(if (sortNewest) "added" else "title") }
    var order by remember(sortNewest) { mutableStateOf(if (sortNewest) "desc" else "asc") }
    var watchedFilter by remember { mutableStateOf<String?>(null) }
    var showFilters by remember { mutableStateOf(false) }

    var titles by remember { mutableStateOf<List<TitleSummary>>(emptyList()) }
    var total by remember { mutableIntStateOf(0) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(api) {
        libraries = runCatching { api.libraries.list() }.getOrDefault(emptyList())
    }

    LaunchedEffect(api, selectedLibraryId, selectedKind, sort, order, watchedFilter) {
        loading = true
        error = null
        try {
            val filters = TitleFilters(watched = watchedFilter).takeIf { watchedFilter != null }
            val (loadedItems, loadedTotal) = if (selectedLibraryId != null) {
                val p = api.titles.list(
                    libraryId = selectedLibraryId!!,
                    kind = selectedKind,
                    filters = filters,
                    sort = sort,
                    order = order,
                    limit = 100,
                    offset = 0,
                )
                p.items to p.total
            } else {
                val p = api.titles.browse(
                    kind = selectedKind,
                    filters = filters,
                    sort = sort,
                    order = order,
                    limit = 100,
                    offset = 0,
                )
                p.items to p.total
            }
            titles = loadedItems
            total = loadedTotal
        } catch (cause: Throwable) {
            error = cause.message ?: strings.webCommonErrorUnknown
        } finally {
            loading = false
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(
            title = strings.tabMedia,
            subtitle = if (total > 0) "$total" else null,
            trailing = {
                MatineeButton(
                    onClick = { onNavigate(Route.Search) },
                    icon = Lucide.search,
                    look = ButtonLook.GHOST,
                    size = ButtonSize.ICON,
                )
                MatineeButton(
                    onClick = { showFilters = true },
                    icon = Lucide.listFilter,
                    look = ButtonLook.OUTLINE,
                    size = ButtonSize.ICON,
                )
            },
        )

        val chipItems = buildList {
            add("all" to strings.tabMedia)
            add(TitleKind.movie to strings.favoritesMovies)
            add(TitleKind.show to strings.favoritesShows)
            for (lib in libraries) {
                add("lib:${lib.id}" to lib.name)
            }
        }
        val activeChip = when {
            selectedLibraryId != null -> "lib:$selectedLibraryId"
            selectedKind != null -> selectedKind!!
            else -> "all"
        }
        ChipStrip(
            items = chipItems,
            selectedId = activeChip,
            onSelect = { id ->
                when {
                    id == "all" -> {
                        selectedLibraryId = null
                        selectedKind = null
                    }
                    id.startsWith("lib:") -> {
                        selectedLibraryId = id.removePrefix("lib:")
                        selectedKind = null
                    }
                    else -> {
                        selectedLibraryId = null
                        selectedKind = id
                    }
                }
            },
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
        )

        when {
            loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
            error != null -> ErrorState(message = error, onRetry = { sort = sort }, modifier = Modifier.fillMaxSize())
            titles.isEmpty() -> EmptyState(
                icon = Lucide.film,
                title = strings.searchNoMatchHint,
                modifier = Modifier.fillMaxSize(),
            )
            else -> LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 118.dp),
                contentPadding = PaddingValues(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
                modifier = Modifier.fillMaxSize(),
            ) {
                items(titles, key = { it.id }) { title ->
                    TitlePosterCard(
                        title = title,
                        onClick = { onNavigate(Route.TitleDetail(title.id)) },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }

    if (showFilters) {
        KitSheet(onDismiss = { showFilters = false }, title = strings.tabMedia) {
            SectionHeader(title = "Sort")
            ChipStrip(
                items = listOf(
                    "title:asc" to "A-Z",
                    "added:desc" to "Recently Added",
                    "year:desc" to "Newest Year",
                    "rating:desc" to "Top Rated",
                ),
                selectedId = "$sort:$order",
                onSelect = { pair ->
                    val parts = pair.split(':')
                    sort = parts[0]
                    order = parts[1]
                },
            )
            Spacer(Modifier.height(8.dp))
            SectionHeader(title = "Watched")
            ChipStrip(
                items = listOf(
                    "all" to "All",
                    "unwatched" to "Unwatched",
                    "watched" to "Watched",
                ),
                selectedId = watchedFilter ?: "all",
                onSelect = { watchedFilter = if (it == "all") null else it },
            )
        }
    }
}

@Composable
fun BrowseScreen(
    graph: AppGraph,
    genre: String?,
    studio: String?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val api = graph.session.state.collectAsState().value.api ?: return
    val colors = MatineeTheme.colors
    var titles by remember { mutableStateOf<List<TitleSummary>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, genre, studio) {
        loading = true
        val filters = TitleFilters(
            genres = genre?.let(::listOf),
            studios = studio?.let(::listOf),
        )
        titles = runCatching { api.titles.browse(filters = filters, limit = 100).items }.getOrDefault(emptyList())
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = genre ?: studio ?: MatineeTheme.strings.tabMedia, onBack = onBack)
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 118.dp),
                contentPadding = PaddingValues(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                items(titles, key = { it.id }) { title ->
                    TitlePosterCard(title = title, onClick = { onNavigate(Route.TitleDetail(title.id)) })
                }
            }
        }
    }
}

@Composable
fun SearchScreen(
    graph: AppGraph,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val sessionState by graph.session.state.collectAsState()
    val allDownloads by graph.downloads.entries.collectAsState()
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    var query by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var results by remember { mutableStateOf<SearchResults?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(query, sessionState.api, sessionState.isOffline) {
        if (sessionState.isOffline) return@LaunchedEffect
        val trimmed = query.trim()
        if (trimmed.length < 2) {
            results = null
            error = null
            return@LaunchedEffect
        }
        delay(220L)
        val api = sessionState.api ?: return@LaunchedEffect
        loading = true
        error = null
        try {
            results = api.search.query(query = trimmed)
        } catch (cause: Throwable) {
            error = cause.message ?: strings.searchFailed
        } finally {
            loading = false
        }
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.searchTitle, onBack = onBack)
        Box(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) {
            MatineeTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = if (sessionState.isOffline) strings.searchOfflineScope else strings.searchField,
                leadingIcon = Lucide.search,
                trailing = if (query.isNotEmpty()) {
                    {
                        MatineeButton(
                            onClick = { query = "" },
                            icon = Lucide.x,
                            look = ButtonLook.GHOST,
                            size = ButtonSize.ICON_SM,
                        )
                    }
                } else null,
            )
        }

        if (sessionState.isOffline) {
            val folded = foldSearchText(query)
            val matched = remember(allDownloads, sessionState.activeOrigin, folded) {
                graph.downloads.finishedForServer(sessionState.activeOrigin).values.filter { dl ->
                    if (folded.isEmpty()) true
                    else foldSearchText(dl.entry.name).contains(folded) ||
                        foldSearchText(dl.meta?.item?.label?.showName.orEmpty()).contains(folded)
                }
            }
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                items(matched, key = { it.entry.id }) { dl ->
                    WideMediaCard(
                        title = dl.entry.name,
                        subtitle = dl.meta?.item?.label?.code,
                        artwork = dl.meta?.item?.title?.images?.backdrop,
                        localImagePath = dl.entry.image,
                        progress = dl.meta?.item?.let(::progressFractionOf),
                        onClick = { onNavigate(Route.Play(dl.entry.id)) },
                        width = 320.dp,
                    )
                }
            }
            return
        }

        when {
            query.trim().length < 2 -> EmptyState(
                icon = Lucide.search,
                title = strings.searchEmptyHint,
                modifier = Modifier.fillMaxSize(),
            )
            loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
            error != null -> ErrorState(message = error, onRetry = { query = query }, modifier = Modifier.fillMaxSize())
            results != null -> {
                val r = results!!
                val empty = r.titles.isEmpty() && r.people.isEmpty() && r.genres.isEmpty() && r.studios.isEmpty() && r.users.isEmpty()
                if (empty) {
                    EmptyState(icon = Lucide.searchX, title = strings.searchNoMatchHint, modifier = Modifier.fillMaxSize())
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(20.dp),
                    ) {
                        if (r.titles.isNotEmpty()) {
                            item(key = "titles") {
                                MediaRail(title = strings.searchTitlesHeading, items = r.titles, key = { it.id }) { title ->
                                    TitlePosterCard(title = title, onClick = { onNavigate(Route.TitleDetail(title.id)) })
                                }
                            }
                        }
                        if (r.people.isNotEmpty()) {
                            item(key = "people") {
                                MediaRail(title = strings.searchSectionCast, items = r.people, key = { it.name }) { p ->
                                    PersonChipCard(
                                        name = p.name,
                                        role = null,
                                        portrait = p.photo,
                                        onClick = { onNavigate(Route.Person(p.name, null)) },
                                    )
                                }
                            }
                        }
                        if (r.genres.isNotEmpty()) {
                            item(key = "genres") {
                                Column(
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    SectionHeader(title = strings.searchSectionGenres)
                                    ChipStrip(
                                        items = r.genres.map { it.name to "${it.name} (${it.titleCount})" },
                                        selectedId = null,
                                        onSelect = { onNavigate(Route.Browse(genre = it)) },
                                    )
                                }
                            }
                        }
                        if (r.studios.isNotEmpty()) {
                            item(key = "studios") {
                                Column(
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    SectionHeader(title = strings.searchSectionStudios)
                                    ChipStrip(
                                        items = r.studios.map { it.name to "${it.name} (${it.titleCount})" },
                                        selectedId = null,
                                        onSelect = { onNavigate(Route.Browse(studio = it)) },
                                    )
                                }
                            }
                        }
                        if (r.users.isNotEmpty()) {
                            item(key = "users") {
                                Column(
                                    modifier = Modifier.padding(horizontal = 16.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    SectionHeader(title = strings.searchSectionProfiles)
                                    for (u in r.users) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(KitRadius.control))
                                                .clickable { onNavigate(Route.UserProfile(u.username)) }
                                                .padding(8.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        ) {
                                            MatineeAvatar(name = u.displayName ?: u.username, avatarUrl = u.avatarUrl, size = 34.dp)
                                            BasicText(
                                                text = u.displayName ?: u.username,
                                                style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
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
}

@Composable
fun FavoritesScreen(
    graph: AppGraph,
    username: String?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val targetUser = username ?: st.currentUser?.username ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    var data by remember { mutableStateOf<Favorites?>(null) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, targetUser) {
        loading = true
        data = runCatching { api.profiles.favorites(username = targetUser, limit = 100) }.getOrNull()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.favoritesTitle, onBack = onBack)
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else {
            val fav = data
            val isEmpty = fav == null || (fav.movies.isEmpty() && fav.shows.isEmpty() && fav.seasons.isEmpty() && fav.episodes.isEmpty())
            if (isEmpty) {
                EmptyState(icon = Lucide.heart, title = strings.favoritesEmpty, message = strings.favoritesEmptyHint, modifier = Modifier.fillMaxSize())
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(vertical = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(20.dp),
                ) {
                    if (fav.movies.isNotEmpty()) {
                        item(key = "movies") {
                            MediaRail(title = strings.favoritesMovies, items = fav.movies, key = { it.id }) { m ->
                                TitlePosterCard(title = m, onClick = { onNavigate(Route.TitleDetail(m.id)) })
                            }
                        }
                    }
                    if (fav.shows.isNotEmpty()) {
                        item(key = "shows") {
                            MediaRail(title = strings.favoritesShows, items = fav.shows, key = { it.id }) { s ->
                                TitlePosterCard(title = s, onClick = { onNavigate(Route.TitleDetail(s.id)) })
                            }
                        }
                    }
                    if (fav.seasons.isNotEmpty()) {
                        item(key = "seasons") {
                            MediaRail(title = strings.favoritesSeasons, items = fav.seasons, key = { "${it.title.id}:${it.season.number}" }) { fs ->
                                PosterCard(
                                    title = fs.title.name,
                                    subtitle = fs.season.name,
                                    artwork = fs.season.poster ?: fs.title.images.poster,
                                    onClick = { onNavigate(Route.SeasonDetail(fs.title.id, fs.season.number)) },
                                )
                            }
                        }
                    }
                    if (fav.episodes.isNotEmpty()) {
                        item(key = "episodes") {
                            MediaRail(title = strings.favoritesEpisodes, items = fav.episodes, key = { it.id }) { ep ->
                                val names = itemNames(ep, strings)
                                WideMediaCard(
                                    title = names.showName,
                                    subtitle = names.title,
                                    artwork = ep.episode?.still ?: ep.title?.images?.backdrop,
                                    progress = progressFractionOf(ep),
                                    onClick = { onNavigate(Route.EpisodeDetail(ep.id)) },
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
fun RecentScreen(
    graph: AppGraph,
    username: String?,
    onBack: () -> Unit,
    onNavigate: (Route) -> Unit,
) {
    val st by graph.session.state.collectAsState()
    val api = st.api ?: return
    val targetUser = username ?: st.currentUser?.username ?: return
    val strings = MatineeTheme.strings
    val colors = MatineeTheme.colors

    var entries by remember { mutableStateOf<List<WatchedEntry>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(api, targetUser) {
        loading = true
        entries = runCatching { api.profiles.recent(username = targetUser, limit = 60) }.getOrNull().orEmpty()
        loading = false
    }

    Column(modifier = Modifier.fillMaxSize().background(colors.background)) {
        PageHeader(title = strings.profileRecent, onBack = onBack)
        if (loading) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Spinner(size = 28.dp, color = colors.accent)
            }
        } else if (entries.isEmpty()) {
            EmptyState(icon = Lucide.clock, title = strings.profileRecentEmpty, modifier = Modifier.fillMaxSize())
        } else {
            LazyColumn(
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(entries, key = { "${it.item.id}:${it.watchedAt}" }) { entry ->
                    val names = itemNames(entry.item, strings)
                    WideMediaCard(
                        title = names.showName,
                        subtitle = entry.item.label.code?.let { "$it · ${names.title}" } ?: names.title,
                        artwork = entry.item.episode?.still ?: entry.item.title?.images?.backdrop,
                        progress = progressFractionOf(entry.item),
                        onClick = {
                            if (entry.item.episodeNumber != null) onNavigate(Route.EpisodeDetail(entry.item.id))
                            else entry.item.title?.id?.let { onNavigate(Route.TitleDetail(it)) } ?: onNavigate(Route.Play(entry.item.id))
                        },
                        width = 340.dp,
                    )
                }
            }
        }
    }
}
