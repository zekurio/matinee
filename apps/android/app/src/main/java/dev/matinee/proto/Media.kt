package dev.matinee.proto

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
import androidx.compose.material.icons.filled.Check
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
import androidx.compose.material3.FloatingActionButton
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

private enum class MediaType(val label: String) {
    All("All"),
    Movies("Movies"),
    Shows("Shows"),
    Collections("Collections"),
}

/** The server's sort keys, in the order the menu shows them. */
private enum class MediaSort(val label: String, val value: String, val icon: ImageVector) {
    Recent("Recently added", "recent", Icons.AutoMirrored.Filled.Sort),
    Name("Name", "name", Icons.Filled.SortByAlpha),
    Year("Year", "year", Icons.Filled.CalendarMonth),
    Rating("Rating", "score", Icons.Filled.Star),
}

/** The server's watched filter, with null for every title. */
private enum class MediaWatched(val label: String, val value: String?, val icon: ImageVector) {
    Any("All titles", null, Icons.Outlined.VideoLibrary),
    Unwatched("Unwatched", "unwatched", Icons.Outlined.VisibilityOff),
    InProgress("In progress", "inProgress", Icons.Outlined.Timelapse),
    Watched("Watched", "watched", Icons.Outlined.CheckCircle),
}

private const val PAGE = 60

/**
 * Pages of titles from the server, kept while the grid scrolls: 60 at a time,
 * until [total] is reached.
 */
private class TitlePager(val kind: String?, val sort: String, val watched: String?) {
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
            val page = Api.browse(kind = kind, sort = sort, watched = watched, limit = PAGE, offset = titles.size)
            // A title added or removed while paging can shift the offset, so skip a repeat.
            titles.addAll(page.items.filter { next -> titles.none { it.id == next.id } })
            total = page.total
            exhausted = page.items.isEmpty() || titles.size >= page.total
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            error = failure.message ?: "Could not load titles"
        } finally {
            loading = false
            loadedOnce = true
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun MediaScreen(contentPadding: PaddingValues, onOpenTitle: (String) -> Unit) {
    var type by rememberSaveable { mutableStateOf(MediaType.All) }
    var watched by rememberSaveable { mutableStateOf(MediaWatched.Any) }
    var sort by rememberSaveable { mutableStateOf(MediaSort.Recent) }
    var collectionsAttempt by remember { mutableIntStateOf(0) }
    var collectionsState by remember { mutableStateOf<Result<List<CollectionSummary>>?>(null) }

    val collections = type == MediaType.Collections
    val kind = when (type) {
        MediaType.Movies -> "movie"
        MediaType.Shows -> "show"
        else -> null
    }
    val pager = remember(kind, sort, watched) { TitlePager(kind, sort.value, watched.value) }

    LaunchedEffect(collections, collectionsAttempt) {
        if (!collections) return@LaunchedEffect
        collectionsState = null
        collectionsState = runCatching { Api.collections() }
    }

    val motion = MaterialTheme.motionScheme
    val effects = motion.defaultEffectsSpec<Float>()
    val fastEffects = motion.fastEffectsSpec<Float>()
    val spatial = motion.defaultSpatialSpec<Float>()
    val fastSpatial = motion.fastSpatialSpec<Float>()

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().height(56.dp).padding(start = 16.dp, end = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "Media",
                    style = MaterialTheme.typography.headlineLarge,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = {}) { Icon(Icons.Filled.Search, contentDescription = "Search Media") }
                AccountAvatar()
            }

            // The type group, and at its end the one button for sort and filters.
            Row(
                Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TypeGroup(type, onSelect = { type = it }, modifier = Modifier.weight(1f))
                AnimatedVisibility(
                    visible = !collections,
                    enter = fadeIn(effects) + scaleIn(spatial, initialScale = .6f),
                    exit = fadeOut(fastEffects) + scaleOut(fastSpatial, targetScale = .6f),
                ) {
                    FilterMenu(
                        sort = sort,
                        watched = watched,
                        total = pager.total,
                        onSort = { sort = it },
                        onWatched = { watched = it },
                    )
                }
            }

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
                            message = state.exceptionOrNull()?.message ?: "Could not load collections",
                            onRetry = { collectionsAttempt++ },
                        )
                        state.getOrNull().isNullOrEmpty() -> MessageBox("No collections yet")
                        else -> CollectionGrid(state.getOrNull().orEmpty(), contentPadding)
                    }
                } else {
                    // A different filter or sort is a different list, so it starts at the top.
                    key(pager) {
                        TitleBrowser(
                            pager = pager,
                            contentPadding = contentPadding,
                            onOpenTitle = onOpenTitle,
                        )
                    }
                }
            }
        }

        AnimatedVisibility(
            visible = !collections,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 16.dp, bottom = contentPadding.calculateBottomPadding() + 16.dp),
            enter = fadeIn(effects) + scaleIn(spatial, initialScale = .6f),
            exit = fadeOut(fastEffects) + scaleOut(fastSpatial, targetScale = .6f),
        ) {
            FloatingActionButton(
                onClick = { pager.titles.randomOrNull()?.let { onOpenTitle(it.id) } },
                containerColor = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            ) {
                Icon(Icons.Filled.Shuffle, contentDescription = "Shuffle")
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
                Text(entry.label, maxLines = 1, softWrap = false)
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
                Icon(Icons.Filled.FilterList, contentDescription = "Sort and filter, changed")
            }
        } else {
            IconButton(onClick = { open = true }) {
                Icon(Icons.Filled.FilterList, contentDescription = "Sort and filter")
            }
        }
        // It stays open on a pick, so sort and filter can both change in one visit.
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            MenuHeading("Sort by")
            MediaSort.entries.forEach { option ->
                MenuChoice(option.label, option.icon, selected = option == sort) { onSort(option) }
            }
            HorizontalDivider(Modifier.padding(vertical = 4.dp))
            MenuHeading("Show")
            MediaWatched.entries.forEach { option ->
                MenuChoice(option.label, option.icon, selected = option == watched) { onWatched(option) }
            }
            if (total > 0) {
                HorizontalDivider(Modifier.padding(vertical = 4.dp))
                Text(
                    if (total == 1) "1 title" else "$total titles",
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
            { Icon(Icons.Filled.Check, contentDescription = "Selected") }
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
) {
    val gridState = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val nearEnd by remember(pager) {
        derivedStateOf {
            val last = gridState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: return@derivedStateOf false
            pager.titles.isNotEmpty() && last >= pager.titles.size - 10
        }
    }

    LaunchedEffect(pager) { pager.loadMore() }
    LaunchedEffect(nearEnd, pager.titles.size) { if (nearEnd) pager.loadMore() }

    val retry: () -> Unit = { scope.launch { pager.loadMore() } }

    when {
        pager.titles.isEmpty() && pager.error != null ->
            ErrorBox(message = pager.error ?: "Could not load titles", onRetry = retry)
        pager.titles.isEmpty() && (!pager.loadedOnce || pager.loading) -> LoadingBox()
        pager.titles.isEmpty() -> MessageBox("No titles here yet")
        else -> LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            state = gridState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(
                start = 16.dp,
                end = 16.dp,
                top = 4.dp,
                bottom = contentPadding.calculateBottomPadding() + 88.dp,
            ),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            items(pager.titles, key = { it.id }) { title ->
                TitleCell(title, onOpenTitle = { onOpenTitle(title.id) })
            }
            when {
                pager.loading -> item(span = { GridItemSpan(maxLineSpan) }) { FooterLoading() }
                pager.error != null -> item(span = { GridItemSpan(maxLineSpan) }) {
                    FooterError(message = pager.error ?: "Could not load more titles", onRetry = retry)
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
                        contentDescription = "Watched",
                        modifier = Modifier.size(15.dp),
                        tint = MaterialTheme.colorScheme.onPrimary,
                    )
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            title.name,
            style = MaterialTheme.typography.labelLarge,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        title.year?.let {
            Text(
                it.toString(),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun CollectionGrid(
    collections: List<CollectionSummary>,
    contentPadding: PaddingValues,
) {
    LazyVerticalGrid(
        columns = GridCells.Fixed(2),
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
            Column {
                CollectionArt(
                    collection,
                    Modifier.fillMaxWidth().aspectRatio(2f / 3f).clip(RoundedCornerShape(16.dp)),
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    collection.name,
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    "${collection.itemCount} titles",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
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
        Button(onClick = onRetry) { Text("Retry") }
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
        TextButton(onClick = onRetry) { Text("Retry") }
    }
}
