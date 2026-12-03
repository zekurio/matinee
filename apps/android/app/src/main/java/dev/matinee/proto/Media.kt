package dev.matinee.proto

import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.indication
import androidx.compose.material3.ripple
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.selected
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.material.icons.outlined.Timelapse
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.filled.FilterList
import androidx.compose.material.icons.automirrored.filled.Sort
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.statusBars
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material.icons.filled.SortByAlpha
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilterChip
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

private enum class MediaType(@androidx.annotation.StringRes val label: Int) {
    All(R.string.media_type_all),
    Movies(R.string.media_type_movies),
    Shows(R.string.media_type_shows),
    Collections(R.string.media_type_collections),
}

/** The server's sort keys, in the order the menu shows them. */
private enum class MediaSort(@androidx.annotation.StringRes val label: Int, val value: String, val icon: ImageVector) {
    Recent(R.string.media_sort_recent, "recent", Icons.AutoMirrored.Filled.Sort),
    Name(R.string.media_sort_name, "name", Icons.Filled.SortByAlpha),
    Year(R.string.media_sort_year, "year", Icons.Filled.CalendarMonth),
    Rating(R.string.media_sort_rating, "score", Icons.Filled.Star),
}

/** The server's watched filter, with null for every title. */
private enum class MediaWatched(@androidx.annotation.StringRes val label: Int, val value: String?, val icon: ImageVector) {
    Any(R.string.media_watched_any, null, Icons.Outlined.VideoLibrary),
    Unwatched(R.string.media_watched_unwatched, "unwatched", Icons.Outlined.VisibilityOff),
    InProgress(R.string.media_watched_in_progress, "inProgress", Icons.Outlined.Timelapse),
    Watched(R.string.media_watched_watched, "watched", Icons.Outlined.CheckCircle),
}

private const val PAGE = 60

/** Which titles a grid lists: one library's, or every library's with [libraryId] null. */
private data class TitleListKey(val libraryId: String?, val kind: String?, val sort: String, val watched: String?)

/** Every list a grid has shown, so a filter you come back to keeps its pages and its place. */
private val pagers = mutableMapOf<TitleListKey, TitlePager>()

private fun pagerFor(kind: String?, sort: String, watched: String?, libraryId: String? = null): TitlePager {
    val key = TitleListKey(libraryId, kind, sort, watched)
    return pagers.getOrPut(key) { TitlePager(key) }
}

/**
 * Pages of titles from the server, kept while the grid scrolls: 60 at a time,
 * until [total] is reached.
 */
private class TitlePager(val key: TitleListKey) {
    val titles = mutableStateListOf<TitleSummary>()

    var total by mutableStateOf(0)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var loading by mutableStateOf(false)
        private set
    var loadedOnce by mutableStateOf(false)
        private set

    private var exhausted = false

    suspend fun loadMore() {
        if (loading || exhausted) return
        loading = true
        error = null
        try {
            val page = Api.browse(
                kind = key.kind,
                sort = key.sort,
                watched = key.watched,
                limit = PAGE,
                offset = titles.size,
                libraryId = key.libraryId,
            )
            // A title added or removed while paging can shift the offset, so skip a repeat.
            titles.addAll(page.items.filter { next -> titles.none { it.id == next.id } })
            total = page.total
            exhausted = page.items.isEmpty() || titles.size >= page.total
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            error = peopleMessage(failure, AppText.get(R.string.media_load_failed))
        } finally {
            loading = false
            loadedOnce = true
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun MediaScreen(contentPadding: PaddingValues, onOpenTitle: (String) -> Unit, onSearch: () -> Unit, onOpenCollection: (CollectionSummary) -> Unit) {
    var type by rememberSaveable { mutableStateOf(MediaType.All) }
    var watched by rememberSaveable { mutableStateOf(MediaWatched.Any) }
    var sort by rememberSaveable { mutableStateOf(MediaSort.Recent) }
    var collectionsAttempt by remember { mutableIntStateOf(0) }

    val collections = type == MediaType.Collections
    val kind = when (type) {
        MediaType.Movies -> "movie"
        MediaType.Shows -> "show"
        else -> null
    }
    val pager = remember(kind, sort, watched) { pagerFor(kind, sort.value, watched.value) }
    // The grid on screen. A new filter's first page loads under the old grid,
    // dimmed, so the screen never blanks to a spinner between two lists.
    var settled by remember { mutableStateOf(pager) }
    LaunchedEffect(pager) {
        if (pager.titles.isEmpty()) pager.loadMore()
        settled = pager
    }
    val switching = settled !== pager

    val collectionsState by cached(if (collections) "collections" else "collections:idle", refresh = collectionsAttempt) {
        if (collections) Api.collections() else emptyList()
    }

    val motion = MaterialTheme.motionScheme
    val effects = motion.defaultEffectsSpec<Float>()
    val fastEffects = motion.fastEffectsSpec<Float>()
    val spatial = motion.defaultSpatialSpec<Float>()
    val fastSpatial = motion.fastSpatialSpec<Float>()

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().height(64.dp).padding(start = 16.dp, end = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    stringResource(R.string.media_heading),
                    style = MaterialTheme.typography.headlineLarge,
                    modifier = Modifier.weight(1f),
                )
                AnimatedVisibility(
                    visible = !collections && settled.titles.isNotEmpty(),
                    enter = fadeIn(effects),
                    exit = fadeOut(fastEffects),
                ) {
                    IconButton(onClick = { settled.titles.randomOrNull()?.let { onOpenTitle(it.id) } }) {
                        Icon(Icons.Filled.Shuffle, contentDescription = stringResource(R.string.media_random))
                    }
                }
                // Sort and filters sit up here, as on a library's page, so the type group
                // below has the whole width and "Sammlungen" fits in a large font too.
                AnimatedVisibility(
                    visible = !collections,
                    enter = fadeIn(effects) + scaleIn(spatial, initialScale = .6f),
                    exit = fadeOut(fastEffects) + scaleOut(fastSpatial, targetScale = .6f),
                ) {
                    FilterMenu(
                        sort = sort,
                        watched = watched,
                        total = settled.total,
                        onSort = { sort = it },
                        onWatched = { watched = it },
                    )
                }
                IconButton(onClick = onSearch) { Icon(Icons.Filled.Search, contentDescription = stringResource(R.string.media_search)) }
                AccountAvatar()
            }

            TypeGroup(type, onSelect = { type = it }, modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 12.dp))

            AnimatedContent(
                targetState = collections,
                modifier = Modifier.fillMaxWidth().weight(1f),
                transitionSpec = { fadeIn(effects) togetherWith fadeOut(fastEffects) },
                label = "body",
            ) { isCollections ->
                if (isCollections) {
                    val state = collectionsState
                    when {
                        state == null -> LoadingBox()
                        state.isFailure -> ErrorBox(
                            message = peopleMessage(state.exceptionOrNull(), stringResource(R.string.media_collections_failed)),
                            onRetry = { collectionsAttempt++ },
                        )
                        state.getOrNull().isNullOrEmpty() -> MessageBox(stringResource(R.string.media_no_collections))
                        else -> CollectionGrid(state.getOrNull().orEmpty(), contentPadding, onOpenCollection)
                    }
                } else {
                    Box(Modifier.fillMaxSize()) {
                        // A different filter or sort is a different list, so it starts at the top.
                        key(settled) {
                            TitleBrowser(
                                pager = settled,
                                contentPadding = contentPadding,
                                onOpenTitle = onOpenTitle,
                                modifier = Modifier.graphicsLayer { alpha = if (switching) .5f else 1f },
                            )
                        }
                        if (switching) {
                            LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 16.dp))
                        }
                    }
                }
            }
        }

    }
}

/**
 * One library's titles, opened from its shelf on Home: Media's grid with its
 * sort and watched filter, newest first to begin with. A library holds one
 * kind, so there's no type group.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun LibraryScreen(id: String, name: String, onBack: () -> Unit, onOpenTitle: (String) -> Unit) {
    var watched by rememberSaveable { mutableStateOf(MediaWatched.Any) }
    var sort by rememberSaveable { mutableStateOf(MediaSort.Recent) }
    val pager = remember(id, sort, watched) { pagerFor(kind = null, sort.value, watched.value, libraryId = id) }
    // As on Media, a new filter's first page loads under the old grid, dimmed.
    var settled by remember { mutableStateOf(pager) }
    LaunchedEffect(pager) {
        if (pager.titles.isEmpty()) pager.loadMore()
        settled = pager
    }
    val switching = settled !== pager
    // The count once there is one to trust; a failed first page has none.
    val count = settled.total.takeIf { settled.titles.isNotEmpty() || (settled.loadedOnce && settled.error == null) }
    val scrollBehavior = androidx.compose.material3.TopAppBarDefaults.exitUntilCollapsedScrollBehavior()

    androidx.compose.material3.Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        containerColor = MaterialTheme.colorScheme.surface,
        topBar = {
            androidx.compose.material3.LargeFlexibleTopAppBar(
                title = { Text(name) },
                // Always there, so the bar doesn't change height when the count arrives.
                subtitle = { Text(count?.let { pluralStringResource(R.plurals.media_titles, it, it) } ?: "") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.common_back))
                    }
                },
                actions = {
                    FilterMenu(
                        sort = sort,
                        watched = watched,
                        total = settled.total,
                        onSort = { sort = it },
                        onWatched = { watched = it },
                    )
                },
                scrollBehavior = scrollBehavior,
            )
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(top = padding.calculateTopPadding())) {
            key(settled) {
                TitleBrowser(
                    pager = settled,
                    contentPadding = padding,
                    onOpenTitle = onOpenTitle,
                    modifier = Modifier.graphicsLayer { alpha = if (switching) .5f else 1f },
                )
            }
            if (switching) {
                LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 16.dp))
            }
        }
    }
}

/** All, Movies, Shows, Collections as one connected toggle group. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TypeGroup(type: MediaType, onSelect: (MediaType) -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier,
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        MediaType.entries.forEachIndexed { index, entry ->
            val shapes = when (index) {
                0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                MediaType.entries.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
            }
            ToggleButton(
                checked = type == entry,
                onCheckedChange = { if (it) onSelect(entry) },
                shapes = shapes,
                modifier = Modifier.semantics { role = Role.RadioButton },
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
            ) {
                Text(stringResource(entry.label), maxLines = 1, softWrap = false)
            }
        }
    }
}

/**
 * Sort and the watched filter in one menu. The button turns tonal while either is off its default,
 * so a filtered grid never passes for the whole library.
 */
@Composable
private fun FilterMenu(
    sort: MediaSort,
    watched: MediaWatched,
    total: Int,
    onSort: (MediaSort) -> Unit,
    onWatched: (MediaWatched) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val active = sort != MediaSort.Recent || watched != MediaWatched.Any
    Box {
        if (active) {
            FilledTonalIconButton(onClick = { open = true }) {
                Icon(Icons.Filled.FilterList, contentDescription = stringResource(R.string.media_filter_changed))
            }
        } else {
            IconButton(onClick = { open = true }) {
                Icon(Icons.Filled.FilterList, contentDescription = stringResource(R.string.media_filter))
            }
        }
        // It stays open on a pick, so sort and filter can both change in one visit.
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            MenuHeading(stringResource(R.string.media_sort_by))
            MediaSort.entries.forEach { option ->
                MenuChoice(stringResource(option.label), option.icon, selected = option == sort) { onSort(option) }
            }
            HorizontalDivider(Modifier.padding(vertical = 4.dp))
            MenuHeading(stringResource(R.string.media_show))
            MediaWatched.entries.forEach { option ->
                MenuChoice(stringResource(option.label), option.icon, selected = option == watched) { onWatched(option) }
            }
            if (total > 0) {
                HorizontalDivider(Modifier.padding(vertical = 4.dp))
                Text(
                    pluralStringResource(R.plurals.media_titles, total, total),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun MenuHeading(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 4.dp),
    )
}

@Composable
private fun MenuChoice(label: String, icon: ImageVector, selected: Boolean, onClick: () -> Unit) {
    DropdownMenuItem(
        text = { Text(label, fontWeight = if (selected) FontWeight.SemiBold else null) },
        onClick = onClick,
        leadingIcon = { Icon(icon, contentDescription = null) },
        trailingIcon = if (selected) {
            { Icon(Icons.Filled.Check, contentDescription = stringResource(R.string.media_selected)) }
        } else {
            null
        },
        modifier = Modifier.semantics { this.selected = selected },
    )
}

@Composable
private fun TitleBrowser(
    pager: TitlePager,
    contentPadding: PaddingValues,
    onOpenTitle: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val gridState = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val nearEnd by remember(pager) {
        derivedStateOf {
            val last = gridState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: return@derivedStateOf false
            pager.titles.isNotEmpty() && last >= pager.titles.size - 10
        }
    }

    // A pager kept from before already has its pages; only a new one starts loading.
    LaunchedEffect(pager) { if (pager.titles.isEmpty()) pager.loadMore() }
    LaunchedEffect(nearEnd, pager.titles.size) { if (nearEnd) pager.loadMore() }

    val retry: () -> Unit = { scope.launch { pager.loadMore() } }

    when {
        pager.titles.isEmpty() && pager.error != null ->
            ErrorBox(message = pager.error ?: stringResource(R.string.media_load_failed), onRetry = retry)
        pager.titles.isEmpty() && (!pager.loadedOnce || pager.loading) -> LoadingBox()
        pager.titles.isEmpty() -> MessageBox(stringResource(R.string.media_no_titles))
        else -> LazyVerticalGrid(
            columns = GridCells.Adaptive(108.dp),
            state = gridState,
            modifier = modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = 16.dp,
                end = 16.dp,
                top = 4.dp,
                bottom = contentPadding.calculateBottomPadding() + 24.dp,
            ),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            items(pager.titles, key = { it.id }) { title ->
                TitleCell(title, onOpenTitle = { onOpenTitle(title.id) })
            }
            when {
                pager.loading -> item(span = { GridItemSpan(maxLineSpan) }) { FooterLoading() }
                pager.error != null -> item(span = { GridItemSpan(maxLineSpan) }) {
                    FooterError(message = pager.error ?: stringResource(R.string.media_load_more_failed), onRetry = retry)
                }
            }
        }
    }
}

@Composable
private fun TitleCell(title: TitleSummary, onOpenTitle: () -> Unit) {
    Column {
        Box(
            Modifier.fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(12.dp))
                .clickable(onClick = onOpenTitle),
        ) {
            ArtImage(title.images.poster, Modifier.matchParentSize())
            if (title.watched) {
                Box(
                    Modifier.align(Alignment.TopEnd).padding(6.dp).size(22.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.primary),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.Check,
                        contentDescription = stringResource(R.string.media_watched),
                        modifier = Modifier.size(15.dp),
                        tint = MaterialTheme.colorScheme.onPrimary,
                    )
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        PosterCaption(title.name, title.year?.toString(), hasMeta = true, nameLines = 3)
    }
}

@Composable
private fun CollectionGrid(
    collections: List<CollectionSummary>,
    contentPadding: PaddingValues,
    onOpen: (CollectionSummary) -> Unit,
) {
    LazyVerticalGrid(
        columns = GridCells.Adaptive(160.dp),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(
            start = 16.dp,
            end = 16.dp,
            top = 4.dp,
            bottom = contentPadding.calculateBottomPadding() + 24.dp,
        ),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        items(collections, key = { it.id }) { collection ->
            // The ripple stays on the art; the text under it isn't clipped by the card's corners.
            val press = remember { MutableInteractionSource() }
            Column(
                Modifier.clickable(interactionSource = press, indication = null, onClickLabel = stringResource(R.string.media_open_collection)) { onOpen(collection) },
            ) {
                CollectionArt(
                    collection,
                    Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(16.dp)).indication(press, ripple()),
                )
                Spacer(Modifier.height(6.dp))
                PosterCaption(
                    collection.name,
                    pluralStringResource(R.plurals.media_titles, collection.itemCount, collection.itemCount),
                )
            }
        }
    }
}

/** One poster when the collection has one, a 2x2 collage of its first four when it doesn't. */
@Composable
private fun CollectionArt(collection: CollectionSummary, modifier: Modifier = Modifier) {
    val poster = collection.poster
    if (poster != null) {
        ArtImage(poster, modifier)
        return
    }
    Column(
        modifier.background(MaterialTheme.colorScheme.surfaceContainerHigh),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        repeat(2) { row ->
            Row(Modifier.fillMaxWidth().weight(1f), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                repeat(2) { column ->
                    Box(Modifier.weight(1f).fillMaxHeight()) {
                        ArtImage(collection.previewPosters.getOrNull(row * 2 + column), Modifier.matchParentSize())
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun LoadingBox() {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingIndicator() }
}

@Composable
private fun MessageBox(message: String) {
    Box(Modifier.fillMaxSize().padding(32.dp), contentAlignment = Alignment.Center) {
        Text(
            message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun ErrorBox(message: String, onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(12.dp))
        Button(onClick = onRetry) { Text(stringResource(R.string.common_try_again)) }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun FooterLoading() {
    Box(Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
}

@Composable
private fun FooterError(message: String, onRetry: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            message,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.weight(1f),
        )
        TextButton(onClick = onRetry) { Text(stringResource(R.string.common_try_again)) }
    }
}

@kotlinx.serialization.Serializable
private data class CollectionItem(val title: TitleSummary)

/** One place in the series: a title in the library, or a part TMDB knows that isn't here. */
@kotlinx.serialization.Serializable
private data class CollectionEntry(val item: CollectionItem? = null, val missing: ExploreSummary? = null)

@kotlinx.serialization.Serializable
private data class CollectionDetail(
    val id: String,
    val name: String,
    val overview: String? = null,
    val itemCount: Int = 0,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val previewPosters: List<Artwork> = emptyList(),
    val items: List<CollectionItem> = emptyList(),
    val entries: List<CollectionEntry> = emptyList(),
) {
    /** The series in order, missing parts included; just the titles here when there's no series. */
    val shown: List<CollectionEntry> get() = entries.ifEmpty { items.map { CollectionEntry(item = it) } }

    val missing: List<ExploreSummary> get() = entries.mapNotNull { it.missing }

    /** The art behind the header: the collection's backdrop, or its first title's. */
    val hero: Artwork? get() = backdrop ?: items.firstNotNullOfOrNull { it.title.images.backdrop }

    /** The colour behind the header when there's no backdrop at all. */
    val tint: androidx.compose.ui.graphics.Color?
        get() = poster?.average
            ?: previewPosters.firstNotNullOfOrNull { it.average }
            ?: items.firstNotNullOfOrNull { it.title.images.poster?.average }

    /**
     * "2009–2031 · 1 of 5 in library", or "2001–2003 · 3 titles · 9h 18m" once
     * it's all here: a length is only the series' length when nothing's missing.
     * Watched shows on the posters, so it isn't repeated here.
     */
    val facts: String
        get() {
            val years = items.mapNotNull { it.title.year } + missing.mapNotNull { it.year }
            val span = years.takeIf { it.isNotEmpty() }?.let { if (it.min() == it.max()) "${it.min()}" else "${it.min()}–${it.max()}" }
            val count = when {
                missing.isNotEmpty() -> AppText.get(R.string.media_in_library, items.size, items.size + missing.size)
                else -> AppText.plural(R.plurals.media_titles, items.size, items.size)
            }
            val runtimes = items.mapNotNull { entry -> entry.title.runtimeMinutes?.takeIf { entry.title.kind == "movie" && it > 0 } }
            val runtime = if (missing.isEmpty() && items.isNotEmpty() && runtimes.size == items.size) formatMinutes(runtimes.sum()) else null
            return listOfNotNull(span, count, runtime).joinToString(" · ")
        }
}

/**
 * One collection: its backdrop and what the series is, then every part in
 * order, two to a row like the collections they're picked from. Parts that
 * aren't in the library are dimmed, and open their catalog sheet to request.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun CollectionScreen(
    id: String,
    name: String,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    val key = "collection:$id"
    var reload by remember { mutableIntStateOf(0) }
    val detail by cached(key, refresh = reload) { Server.get<CollectionDetail>("/collections/$id") }
    val loaded = detail?.getOrNull()
    val scrollBehavior = androidx.compose.material3.TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    val hero = loaded?.hero
    val tint = loaded?.tint
    val shade by androidx.compose.animation.core.animateFloatAsState(if (loaded != null) 1f else 0f, label = "hero")
    val statusTop = androidx.compose.foundation.layout.WindowInsets.statusBars
        .asPaddingValues().calculateTopPadding()
    val expanded = if (hero != null) 252.dp else androidx.compose.material3.TopAppBarDefaults.LargeFlexibleAppBarWithSubtitleExpandedHeight
    val surface = MaterialTheme.colorScheme.surface
    var sheet by remember { mutableStateOf<CatalogPick?>(null) }

    // A request changes this page, the requests row, and the marks on catalog rows.
    // The sheet has expired what a request changes, this collection with it.
    fun changed() {
        reload++
    }

    Box(Modifier.fillMaxSize().background(surface)) {
        // The header's art scrolls up at half speed and fades as the bar collapses.
        val headerLayer = Modifier.graphicsLayer {
            alpha = shade * (1f - scrollBehavior.state.collapsedFraction)
            translationY = scrollBehavior.state.heightOffset / 2f
        }
        if (hero != null) {
            Box(headerLayer.fillMaxWidth().height(statusTop + expanded + 24.dp)) {
                ArtImage(hero, Modifier.matchParentSize(), size = "medium")
                Box(
                    Modifier.matchParentSize().background(
                        androidx.compose.ui.graphics.Brush.verticalGradient(
                            0f to androidx.compose.ui.graphics.Color.Black.copy(alpha = .5f),
                            .28f to androidx.compose.ui.graphics.Color.Transparent,
                            .5f to surface.copy(alpha = .45f),
                            .8f to surface.copy(alpha = .92f),
                            1f to surface,
                        ),
                    ),
                )
            }
        } else if (tint != null) {
            Box(
                headerLayer.fillMaxWidth().height(260.dp).background(
                    androidx.compose.ui.graphics.Brush.verticalGradient(
                        listOf(tint.copy(alpha = .24f), androidx.compose.ui.graphics.Color.Transparent),
                    ),
                ),
            )
        }
        androidx.compose.material3.Scaffold(
            modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
            containerColor = androidx.compose.ui.graphics.Color.Transparent,
            topBar = {
                androidx.compose.material3.LargeFlexibleTopAppBar(
                    title = { Text(loaded?.name ?: name, maxLines = 2, overflow = TextOverflow.Ellipsis) },
                    subtitle = loaded?.let { { Text(it.facts, maxLines = 2, overflow = TextOverflow.Ellipsis) } },
                    navigationIcon = {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.common_back))
                        }
                    },
                    expandedHeight = expanded,
                    scrollBehavior = scrollBehavior,
                    colors = androidx.compose.material3.TopAppBarDefaults.topAppBarColors(
                        containerColor = androidx.compose.ui.graphics.Color.Transparent,
                        scrolledContainerColor = MaterialTheme.colorScheme.surfaceContainer,
                    ),
                )
            },
        ) { padding ->
            Box(Modifier.fillMaxSize().padding(top = padding.calculateTopPadding())) {
                when {
                    detail == null -> LoadingBox()
                    loaded == null -> ErrorBox(
                        message = peopleMessage(detail?.exceptionOrNull(), stringResource(R.string.media_collection_failed)),
                        onRetry = { reload++ },
                    )
                    loaded.shown.isEmpty() -> MessageBox(stringResource(R.string.media_collection_empty))
                    else -> LazyVerticalGrid(
                        columns = GridCells.Adaptive(160.dp),
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 32.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        loaded.overview?.takeIf { it.isNotBlank() }?.let { overview ->
                            item(span = { GridItemSpan(maxLineSpan) }, key = "overview") {
                                Overview(overview, key = loaded.id, lines = 2)
                            }
                        }
                        items(
                            loaded.shown,
                            key = { entry ->
                                entry.item?.title?.id ?: entry.missing?.ref?.let { "missing:${it.provider}:${it.providerId}" } ?: ""
                            },
                        ) { entry ->
                            entry.item?.let { TitleCell(it.title, onOpenTitle = { onOpenTitle(it.title.id) }) }
                            entry.missing?.let { part ->
                                val pick = CatalogPick(part.ref, part.name, part.year, part.poster)
                                MissingCell(part, onClick = { onOpenCatalog(pick) }, onRequest = { sheet = pick })
                            }
                        }
                    }
                }
            }
        }
    }

    sheet?.let { pick ->
        RequestSheet(
            pick = pick,
            onDismiss = { sheet = null },
            onOpenTitle = { titleId ->
                sheet = null
                onOpenTitle(titleId)
            },
            onChanged = ::changed,
        )
    }
}

/** A part of the series that isn't in the library: dimmed, with where it stands in the corner. */
@Composable
private fun MissingCell(part: ExploreSummary, onClick: () -> Unit, onRequest: () -> Unit) {
    Column {
        Box(
            Modifier.fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(RoundedCornerShape(12.dp))
                .clickable(onClickLabel = stringResource(R.string.media_view_details), onClick = onClick),
        ) {
            ArtImage(part.poster, Modifier.matchParentSize().graphicsLayer { alpha = .4f })
            CatalogCorner(part.availability, part.name, onRequest, Modifier.align(Alignment.TopEnd).padding(6.dp))
        }
        Spacer(Modifier.height(6.dp))
        val note = when (part.availability.state) {
            "none" -> stringResource(R.string.media_not_in_library)
            "unavailable" -> stringResource(R.string.media_not_available)
            else -> null
        }
        PosterCaption(
            part.name,
            listOfNotNull(part.year?.toString(), note).joinToString(" · "),
            hasMeta = true,
            nameColor = MaterialTheme.colorScheme.onSurfaceVariant,
            nameLines = 3,
        )
    }
}
