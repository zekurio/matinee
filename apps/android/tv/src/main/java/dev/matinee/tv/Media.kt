package dev.matinee.tv

import androidx.annotation.StringRes
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridScope
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Sort
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.FilterList
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material.icons.outlined.CollectionsBookmark
import androidx.compose.material.icons.outlined.VideoLibrary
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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.FilterChip
import androidx.tv.material3.FilterChipDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.IconButton
import androidx.tv.material3.ListItem
import androidx.tv.material3.ListItemDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.CatalogPick
import dev.matinee.core.CollectionDetail
import dev.matinee.core.CollectionSummary
import dev.matinee.core.ExploreSummary
import dev.matinee.core.LibraryInfo
import dev.matinee.core.MatineePalette
import dev.matinee.core.Shelves
import dev.matinee.core.TitleSummary
import dev.matinee.core.cached
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.launch
import dev.matinee.core.R as CoreR

// ---- What a grid lists ----

/** The Media tab's categories: every title, one kind, or the collections. */
private enum class MediaCategory(@StringRes val label: Int, val kind: String?) {
    All(R.string.tv_media_all, null),
    Movies(R.string.tv_media_movies, "movie"),
    Shows(R.string.tv_media_shows, "show"),
    Collections(R.string.tv_media_collections, null),
}

/** The server's sort keys, in the order the dialog lists them. */
private enum class MediaSortKey(@StringRes val label: Int, val value: String) {
    Recent(R.string.tv_media_sort_recent, "recent"),
    Name(R.string.tv_media_sort_name, "name"),
    Year(R.string.tv_media_sort_year, "year"),
    Rating(R.string.tv_media_sort_rating, "score"),
}

/** The server's watched filter, with null for every title. */
private enum class MediaWatchedKey(@StringRes val label: Int, val value: String?) {
    Any(R.string.tv_media_watched_any, null),
    Unwatched(R.string.tv_media_watched_unwatched, "unwatched"),
    InProgress(R.string.tv_media_watched_in_progress, "inProgress"),
    Watched(R.string.tv_media_watched_watched, "watched"),
}

private const val MEDIA_PAGE = 60

/** How close to the end of what's loaded focus gets before the next page is asked for. */
private const val MEDIA_PREFETCH = 18

/** Which titles a grid lists, for whom: one library's, or every library's with [libraryId] null. */
private data class MediaListKey(
    val account: String?,
    val libraryId: String?,
    val kind: String?,
    val sort: String,
    val watched: String?,
)

/** Every list a grid has shown, so a filter you come back to keeps its pages and its place. */
private val mediaPagers = mutableMapOf<MediaListKey, MediaPager>()
private var mediaPagersAccount: String? = null

private fun mediaPagerFor(kind: String?, sort: String, watched: String?, libraryId: String? = null): MediaPager {
    val account = Accounts.activeId
    // Another server's titles are no use on this one.
    if (account != mediaPagersAccount) {
        mediaPagers.clear()
        mediaPagersAccount = account
    }
    val key = MediaListKey(account, libraryId, kind, sort, watched)
    return mediaPagers.getOrPut(key) { MediaPager(key) }
}

/** Pages of titles from the server, kept while the grid scrolls: 60 at a time, until [total] is reached. */
private class MediaPager(val key: MediaListKey) {
    val titles = mutableStateListOf<TitleSummary>()

    var total by mutableIntStateOf(0)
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
                limit = MEDIA_PAGE,
                offset = titles.size,
                libraryId = key.libraryId,
            )
            // A title added or removed while paging can shift the offset, so skip a repeat.
            val seen = titles.mapTo(HashSet()) { it.id }
            titles.addAll(page.items.filter { it.id !in seen })
            total = page.total
            exhausted = page.items.isEmpty() || titles.size >= page.total
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            error = peopleMessage(failure, AppText.get(R.string.tv_media_load_failed))
        } finally {
            loading = false
            loadedOnce = true
        }
    }
}

/**
 * The pager on screen for [pager]: a new filter's first page loads under the
 * old grid, dimmed, so the screen never blanks to a spinner between two lists.
 */
@Composable
private fun rememberSettledPager(pager: MediaPager): MediaPager {
    var settled by remember { mutableStateOf(pager) }
    LaunchedEffect(pager) {
        if (pager.titles.isEmpty()) pager.loadMore()
        settled = pager
    }
    return settled
}

// ---- The Media tab ----

/** The Media tab: movies, shows, collections, and libraries, with sort, filter, and shuffle. */
@Composable
fun MediaScreen(
    onOpenTitle: (String) -> Unit,
    onOpenCollection: (CollectionSummary) -> Unit,
    onOpenLibrary: (LibraryInfo) -> Unit,
) {
    var category by rememberSaveable { mutableStateOf(MediaCategory.All) }
    var sort by rememberSaveable { mutableStateOf(MediaSortKey.Recent) }
    var watched by rememberSaveable { mutableStateOf(MediaWatchedKey.Any) }
    var collectionsAttempt by remember { mutableIntStateOf(0) }
    val collections = category == MediaCategory.Collections

    val pager = remember(category.kind, sort, watched, Accounts.activeId) { mediaPagerFor(category.kind, sort.value, watched.value) }
    val settled = rememberSettledPager(pager)
    val switching = settled !== pager

    val libraries by cached("libraries") { Shelves.libraries() }
    val collectionsState by cached(if (collections) "collections" else "collections:idle", refresh = collectionsAttempt) {
        if (collections) Api.collections() else emptyList()
    }

    Column(Modifier.fillMaxSize()) {
        // The heading with sort, filter, and shuffle at its end, as on a library's page;
        // the pills get the whole row under it, so a long label never runs into them.
        Row(
            Modifier.fillMaxWidth().padding(start = TvHorizontalPadding, end = TvHorizontalPadding, top = TvVerticalPadding - 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MediaHeading(
                title = stringResource(R.string.tv_media_heading),
                count = if (collections) null else mediaCount(settled),
                modifier = Modifier.weight(1f),
            )
            if (!collections) {
                MediaActions(
                    sort = sort,
                    watched = watched,
                    onSort = { sort = it },
                    onWatched = { watched = it },
                    onShuffle = if (settled.titles.isNotEmpty()) {
                        { settled.titles.randomOrNull()?.let { onOpenTitle(it.id) } }
                    } else {
                        null
                    },
                    modifier = Modifier.padding(start = 16.dp),
                )
            }
        }
        LazyRow(
            modifier = Modifier.fillMaxWidth(),
            contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            items(MediaCategory.entries, key = { "category:${it.name}" }) { entry ->
                MediaPill(
                    label = stringResource(entry.label),
                    selected = category == entry,
                    onClick = { category = entry },
                )
            }
            val libs = libraries?.getOrNull().orEmpty()
            if (libs.isNotEmpty()) {
                item(key = "libraries-divider") {
                    Box(Modifier.padding(horizontal = 6.dp).width(1.dp).height(24.dp).background(MatineePalette.OutlineVariant))
                }
                items(libs, key = { "library:${it.id}" }) { library ->
                    MediaPill(
                        label = library.name,
                        selected = false,
                        icon = Icons.Outlined.VideoLibrary,
                        onClick = { onOpenLibrary(library) },
                    )
                }
            }
        }

        Crossfade(targetState = collections, animationSpec = tween(220), modifier = Modifier.fillMaxWidth().weight(1f), label = "media-body") { isCollections ->
            if (isCollections) {
                val state = collectionsState
                val list = state?.getOrNull()
                when {
                    state == null -> TvLoading()
                    list == null -> TvErrorState(
                        message = peopleMessage(state.exceptionOrNull(), stringResource(R.string.tv_media_collections_failed)),
                        onRetry = { collectionsAttempt++ },
                    )
                    list.isEmpty() -> TvEmptyState(icon = Icons.Outlined.CollectionsBookmark, title = stringResource(R.string.tv_media_no_collections))
                    else -> MediaCollectionGrid(list, onOpenCollection)
                }
            } else {
                Box(Modifier.fillMaxSize()) {
                    // A different filter or sort is a different list, so it starts at the top.
                    key(settled) {
                        MediaTitleGrid(
                            pager = settled,
                            onOpenTitle = onOpenTitle,
                            modifier = Modifier.graphicsLayer { alpha = if (switching) .5f else 1f },
                        )
                    }
                    if (switching) TvLoading(Modifier.align(Alignment.Center))
                }
            }
        }
    }
}

/** The count once there is one to trust; a failed first page has none. */
private fun mediaCount(pager: MediaPager): Int? =
    pager.total.takeIf { pager.titles.isNotEmpty() || (pager.loadedOnce && pager.error == null) }

// ---- A library ----

/**
 * One library's titles, opened from its shelf on Home or its pill on Media:
 * the same grid with sort, the watched filter, and shuffle. A library holds
 * one kind, so there are no categories.
 */
@Composable
fun LibraryScreen(id: String, name: String, onBack: () -> Unit, onOpenTitle: (String) -> Unit) {
    var sort by rememberSaveable { mutableStateOf(MediaSortKey.Recent) }
    var watched by rememberSaveable { mutableStateOf(MediaWatchedKey.Any) }
    val pager = remember(id, sort, watched, Accounts.activeId) { mediaPagerFor(kind = null, sort.value, watched.value, libraryId = id) }
    val settled = rememberSettledPager(pager)
    val switching = settled !== pager

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(start = TvHorizontalPadding - 8.dp, end = TvHorizontalPadding, top = TvVerticalPadding - 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Not remembered as the page's place, so focus starts on the first title once they're in.
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(CoreR.string.common_back))
            }
            Spacer(Modifier.width(10.dp))
            MediaHeading(title = name, count = mediaCount(settled), modifier = Modifier.weight(1f))
            MediaActions(
                sort = sort,
                watched = watched,
                onSort = { sort = it },
                onWatched = { watched = it },
                onShuffle = if (settled.titles.isNotEmpty()) {
                    { settled.titles.randomOrNull()?.let { onOpenTitle(it.id) } }
                } else {
                    null
                },
            )
        }
        Box(Modifier.fillMaxWidth().weight(1f)) {
            key(settled) {
                MediaTitleGrid(
                    pager = settled,
                    onOpenTitle = onOpenTitle,
                    focusFirst = true,
                    modifier = Modifier.graphicsLayer { alpha = if (switching) .5f else 1f },
                )
            }
            if (switching) TvLoading(Modifier.align(Alignment.Center))
        }
    }
}

// ---- The top bar, its pills, and its dialogs ----

/** A grid's heading, and how many titles it has beside it, on one line to leave the grid more room. */
@Composable
private fun MediaHeading(title: String, count: Int?, modifier: Modifier = Modifier) {
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            title,
            style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f, fill = false).alignByBaseline(),
        )
        if (count != null) {
            Text(
                pluralStringResource(R.plurals.tv_media_title_count, count, count),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                modifier = Modifier.alignByBaseline(),
            )
        }
    }
}

/**
 * The sort, the watched filter, and shuffle, each left out when null. A pill
 * that's off its default fills, so a filtered grid never passes for the whole library.
 */
@Composable
private fun MediaActions(
    sort: MediaSortKey?,
    watched: MediaWatchedKey?,
    onSort: (MediaSortKey) -> Unit,
    onWatched: (MediaWatchedKey) -> Unit,
    onShuffle: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    var dialog by remember { mutableStateOf<String?>(null) }
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        if (sort != null) {
            MediaPill(
                label = stringResource(sort.label),
                selected = sort != MediaSortKey.Recent,
                icon = Icons.AutoMirrored.Filled.Sort,
                onClick = { dialog = "sort" },
            )
        }
        if (watched != null) {
            MediaPill(
                label = stringResource(watched.label),
                selected = watched != MediaWatchedKey.Any,
                icon = Icons.Filled.FilterList,
                onClick = { dialog = "watched" },
            )
        }
        if (onShuffle != null) {
            IconButton(onClick = onShuffle, modifier = Modifier.tvFocusMemory()) {
                Icon(Icons.Filled.Shuffle, contentDescription = stringResource(R.string.tv_media_shuffle_hint))
            }
        }
    }

    when (dialog) {
        "sort" -> if (sort != null) {
            MediaChoiceDialog(
                title = stringResource(R.string.tv_media_sort_by),
                options = MediaSortKey.entries,
                selected = sort,
                label = { it.label },
                onPick = {
                    onSort(it)
                    dialog = null
                },
                onDismiss = { dialog = null },
            )
        }
        "watched" -> if (watched != null) {
            MediaChoiceDialog(
                title = stringResource(R.string.tv_media_filter),
                options = MediaWatchedKey.entries,
                selected = watched,
                label = { it.label },
                onPick = {
                    onWatched(it)
                    dialog = null
                },
                onDismiss = { dialog = null },
            )
        }
    }
}

/** A pill to press: a category, a library, or a sort or filter that shows what it's set to. */
@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
private fun MediaPill(label: String, selected: Boolean, onClick: () -> Unit, icon: ImageVector? = null) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        modifier = Modifier.tvFocusMemory(),
        leadingIcon = if (icon != null) {
            { Icon(icon, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
        } else {
            null
        },
        border = TvChipBorder(),
        colors = TvChipColors(),
    ) {
        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** A short list to pick one from; the current pick is ticked and takes focus first. */
@Composable
private fun <T> MediaChoiceDialog(
    title: String,
    options: List<T>,
    selected: T,
    label: (T) -> Int,
    onPick: (T) -> Unit,
    onDismiss: () -> Unit,
) {
    val current = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        awaitFrame()
        awaitFrame()
        runCatching { current.requestFocus() }
    }
    TvModalDialog(onDismiss = onDismiss, title = title, maxWidth = 480.dp) {
        options.forEach { option ->
            val isSelected = option == selected
            ListItem(
                selected = isSelected,
                onClick = { onPick(option) },
                headlineContent = { Text(stringResource(label(option))) },
                trailingContent = if (isSelected) {
                    { Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(ListItemDefaults.IconSize)) }
                } else {
                    null
                },
                modifier = if (isSelected) Modifier.focusRequester(current) else Modifier,
            )
        }
    }
}

// ---- The title grid ----

/** A grid column's least width: six posters across a TV, the same on every grid here. */
private val MediaPosterMin = 118.dp

/** Between a grid's rows, the same as between its columns. */
private val MediaGridRowSpacing = TvRowSpacing

@Composable
private fun MediaTitleGrid(
    pager: MediaPager,
    onOpenTitle: (String) -> Unit,
    modifier: Modifier = Modifier,
    focusFirst: Boolean = false,
) {
    val gridState = rememberLazyGridState()
    val scope = rememberCoroutineScope()
    val nearEnd by remember(pager) {
        derivedStateOf {
            val last = gridState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: return@derivedStateOf false
            pager.titles.isNotEmpty() && last >= pager.titles.size - MEDIA_PREFETCH
        }
    }
    LaunchedEffect(pager) { if (pager.titles.isEmpty()) pager.loadMore() }
    LaunchedEffect(nearEnd, pager.titles.size) { if (nearEnd) pager.loadMore() }
    val retry: () -> Unit = { scope.launch { pager.loadMore() } }
    val error = pager.error

    // On a page, focus starts on the first title rather than Back, unless the page remembers its place.
    val first = remember { FocusRequester() }
    val memory = LocalTvFocusMemory.current
    val hasTitles = pager.titles.isNotEmpty()
    LaunchedEffect(hasTitles) {
        if (!focusFirst || !hasTitles) return@LaunchedEffect
        awaitFrame()
        if (memory?.restore() != true) runCatching { first.requestFocus() }
    }
    val firstId = pager.titles.firstOrNull()?.id

    when {
        pager.titles.isEmpty() && error != null -> TvErrorState(message = error, onRetry = retry)
        pager.titles.isEmpty() && (!pager.loadedOnce || pager.loading) -> TvLoading()
        pager.titles.isEmpty() -> TvEmptyState(icon = Icons.Outlined.VideoLibrary, title = stringResource(R.string.tv_media_no_titles))
        else -> LazyVerticalGrid(
            columns = GridCells.Adaptive(MediaPosterMin),
            state = gridState,
            modifier = modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = TvHorizontalPadding, end = TvHorizontalPadding, top = 6.dp, bottom = TvVerticalPadding + 16.dp),
            horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
            verticalArrangement = Arrangement.spacedBy(MediaGridRowSpacing),
        ) {
            items(pager.titles, key = { it.id }) { title ->
                TvPosterCard(
                    title = title.name,
                    subtitle = title.year?.toString(),
                    artwork = title.images.poster,
                    watched = title.watched,
                    width = Dp.Unspecified,
                    modifier = if (title.id == firstId) Modifier.fillMaxWidth().focusRequester(first) else Modifier.fillMaxWidth(),
                    onClick = { onOpenTitle(title.id) },
                )
            }
            mediaFooter(loading = pager.loading, error = error, onRetry = retry)
        }
    }
}

/** Under the last row: a spinner while the next page comes, or why it didn't and a way to try again. */
private fun LazyGridScope.mediaFooter(loading: Boolean, error: String?, onRetry: () -> Unit) {
    when {
        loading -> item(key = "footer:loading", span = { GridItemSpan(maxLineSpan) }) {
            Box(Modifier.fillMaxWidth().height(80.dp)) { TvLoading() }
        }
        error != null -> item(key = "footer:error", span = { GridItemSpan(maxLineSpan) }) {
            Row(
                Modifier.fillMaxWidth().padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(error, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                Button(onClick = onRetry, modifier = Modifier.tvFocusMemory()) { Text(stringResource(CoreR.string.common_try_again)) }
            }
        }
    }
}

// ---- Collections ----

@Composable
private fun MediaCollectionGrid(collections: List<CollectionSummary>, onOpen: (CollectionSummary) -> Unit) {
    // The same columns as the title grid, so switching category never resizes the posters.
    LazyVerticalGrid(
        columns = GridCells.Adaptive(MediaPosterMin),
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = TvHorizontalPadding, end = TvHorizontalPadding, top = 6.dp, bottom = TvVerticalPadding + 16.dp),
        horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
        verticalArrangement = Arrangement.spacedBy(MediaGridRowSpacing),
    ) {
        items(collections, key = { it.id }) { collection ->
            MediaCollectionCard(collection, onClick = { onOpen(collection) })
        }
    }
}

@Composable
private fun MediaCollectionCard(collection: CollectionSummary, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    Column(Modifier.fillMaxWidth()) {
        Card(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth().aspectRatio(2f / 3f).tvFocusMemory(),
            shape = CardDefaults.shape(TvCardShape),
            colors = CardDefaults.colors(containerColor = MatineePalette.SurfaceContainerHigh),
            scale = TvCardScale(),
            border = TvCardBorder(),
            interactionSource = interaction,
        ) {
            MediaCollectionArt(collection, Modifier.fillMaxSize())
        }
        Text(
            collection.name,
            style = MaterialTheme.typography.titleSmall,
            color = if (focused) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurface.copy(alpha = .86f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
        )
        Text(
            pluralStringResource(R.plurals.tv_media_title_count, collection.itemCount, collection.itemCount),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            modifier = Modifier.fillMaxWidth().padding(top = 1.dp),
        )
    }
}

/** One poster when the collection has one, a 2×2 collage of its first four when it doesn't. */
@Composable
private fun MediaCollectionArt(collection: CollectionSummary, modifier: Modifier = Modifier) {
    val poster = collection.poster
    if (poster != null) {
        ArtImage(poster, modifier, size = "small", contentDescription = collection.name)
        return
    }
    Column(modifier.background(MatineePalette.SurfaceContainerHigh), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        repeat(2) { row ->
            Row(Modifier.fillMaxWidth().weight(1f), horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                repeat(2) { column ->
                    Box(Modifier.weight(1f).fillMaxHeight()) {
                        ArtImage(collection.previewPosters.getOrNull(row * 2 + column), Modifier.matchParentSize(), size = "small")
                    }
                }
            }
        }
    }
}

// ---- A collection ----

/**
 * "2001–2003 · 3 titles · 9h 18m" once it's all here, or "2009–2031 · 1 title ·
 * 4 titles aren't in your library": a length is only the series' length when
 * nothing's missing.
 */
private fun mediaCollectionFacts(detail: CollectionDetail): String {
    val items = detail.items
    val missing = detail.missing
    val years = items.mapNotNull { it.title.year } + missing.mapNotNull { it.year }
    val span = years.takeIf { it.isNotEmpty() }?.let { if (it.min() == it.max()) "${it.min()}" else "${it.min()}–${it.max()}" }
    val count = AppText.plural(R.plurals.tv_media_title_count, items.size, items.size)
    val absent = missing.takeIf { it.isNotEmpty() }?.let { AppText.plural(R.plurals.tv_media_missing_count, it.size, it.size) }
    val runtimes = items.mapNotNull { entry -> entry.title.runtimeMinutes?.takeIf { entry.title.kind == "movie" && it > 0 } }
    val runtime = if (missing.isEmpty() && items.isNotEmpty() && runtimes.size == items.size) formatMinutes(runtimes.sum()) else null
    return listOfNotNull(span, count, runtime, absent).joinToString(" · ")
}

/**
 * One collection: its backdrop and what the series is, then every part in
 * order. Parts in the library open their page; the ones that aren't are
 * dimmed, say so, and open as a catalog title to request.
 */
@Composable
fun CollectionScreen(
    id: String,
    name: String,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    var reload by remember { mutableIntStateOf(0) }
    val detail by cached("collection:$id", refresh = reload) { Api.collection(id) }
    val loaded = detail?.getOrNull()
    val firstCard = remember { FocusRequester() }
    val memory = LocalTvFocusMemory.current

    // Once the parts are there, focus starts on the first rather than Back,
    // unless the page already remembers where it was.
    val hasParts = loaded?.shown?.isNotEmpty() == true
    LaunchedEffect(hasParts) {
        if (!hasParts) return@LaunchedEffect
        awaitFrame()
        if (memory?.restore() != true) runCatching { firstCard.requestFocus() }
    }

    Box(Modifier.fillMaxSize()) {
        when {
            detail == null -> Column(Modifier.fillMaxSize()) {
                MediaCollectionHeader(name = name, facts = null, overview = null, detail = null, onBack = onBack)
                TvLoading(Modifier.weight(1f))
            }
            loaded == null -> Column(Modifier.fillMaxSize()) {
                MediaCollectionHeader(name = name, facts = null, overview = null, detail = null, onBack = onBack)
                TvErrorState(
                    message = peopleMessage(detail?.exceptionOrNull(), stringResource(R.string.tv_media_collection_failed)),
                    onRetry = { reload++ },
                    modifier = Modifier.weight(1f),
                )
            }
            else -> LazyVerticalGrid(
                columns = GridCells.Adaptive(MediaPosterMin),
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = TvHorizontalPadding, end = TvHorizontalPadding, bottom = TvVerticalPadding + 16.dp),
                horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                verticalArrangement = Arrangement.spacedBy(MediaGridRowSpacing),
            ) {
                item(key = "header", span = { GridItemSpan(maxLineSpan) }) {
                    // The header spans the page, past the grid's side margins.
                    MediaCollectionHeader(
                        name = loaded.name,
                        facts = mediaCollectionFacts(loaded),
                        overview = loaded.overview,
                        detail = loaded,
                        onBack = onBack,
                        bleed = TvHorizontalPadding,
                    )
                }
                val shown = loaded.shown
                if (shown.isEmpty()) {
                    item(key = "empty", span = { GridItemSpan(maxLineSpan) }) {
                        Text(
                            stringResource(R.string.tv_media_collection_empty),
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(vertical = 16.dp),
                        )
                    }
                }
                items(
                    shown.size,
                    key = { i ->
                        val entry = shown[i]
                        entry.item?.title?.id ?: entry.missing?.ref?.let { "missing:${it.provider}:${it.providerId}" } ?: "entry:$i"
                    },
                ) { i ->
                    val entry = shown[i]
                    val focus = if (i == 0) Modifier.focusRequester(firstCard) else Modifier
                    val title = entry.item?.title
                    val part = entry.missing
                    when {
                        title != null -> TvPosterCard(
                            title = title.name,
                            subtitle = title.year?.toString(),
                            artwork = title.images.poster,
                            watched = title.watched,
                            width = Dp.Unspecified,
                            modifier = Modifier.fillMaxWidth().then(focus),
                            onClick = { onOpenTitle(title.id) },
                        )
                        part != null -> MediaMissingCard(
                            part = part,
                            modifier = Modifier.fillMaxWidth().then(focus),
                            onClick = { onOpenCatalog(CatalogPick(part.ref, part.name, part.year, part.poster)) },
                        )
                    }
                }
            }
        }
    }
}

/** A part of the series that isn't in the library: dimmed until focus lands on it, with a badge saying so. */
@Composable
private fun MediaMissingCard(part: ExploreSummary, modifier: Modifier, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val availability = part.availability
    val note = when (availability.state) {
        "asked" -> stringResource(R.string.tv_explore_requested)
        "coming" -> stringResource(R.string.tv_explore_processing)
        "unavailable" -> stringResource(R.string.tv_explore_not_available)
        else -> null
    }
    TvPosterCard(
        title = part.name,
        subtitle = listOfNotNull(part.year?.toString(), note).joinToString(" · ").ifEmpty { null },
        artwork = part.poster,
        width = Dp.Unspecified,
        badge = stringResource(R.string.tv_media_collection_missing),
        modifier = modifier
            .onFocusChanged { focused = it.hasFocus }
            .graphicsLayer { alpha = if (focused) 1f else .55f },
        onClick = onClick,
    )
}

/**
 * The top of a collection's page: its backdrop, or a wash of its posters'
 * colour, under Back, its name, what the series is, and its overview.
 * [bleed] pushes the art out past the grid's margins to the screen's edges.
 */
@Composable
private fun MediaCollectionHeader(
    name: String,
    facts: String?,
    overview: String?,
    detail: CollectionDetail?,
    onBack: () -> Unit,
    bleed: Dp = 0.dp,
) {
    val surface = MaterialTheme.colorScheme.surface
    val hero = detail?.hero
    val tint = detail?.tint
    Box(
        Modifier.fillMaxWidth()
            .layoutBleed(bleed)
            // Short enough that the first row of parts fits whole under it.
            .height(if (detail != null) 224.dp else 110.dp),
    ) {
        if (hero != null) {
            ArtImage(hero, Modifier.matchParentSize(), size = "large", fallback = MatineePalette.SurfaceContainerLow)
            Box(
                Modifier.matchParentSize().background(
                    Brush.horizontalGradient(0f to surface.copy(alpha = .9f), .55f to surface.copy(alpha = .35f), 1f to Color.Transparent),
                ),
            )
            Box(
                Modifier.matchParentSize().background(
                    Brush.verticalGradient(0f to Color.Black.copy(alpha = .4f), .3f to Color.Transparent, .75f to surface.copy(alpha = .7f), 1f to surface),
                ),
            )
        } else if (tint != null) {
            Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(tint.copy(alpha = .3f), Color.Transparent))))
        }
        // Not remembered as the page's place, so focus starts on the first part once they're in.
        IconButton(
            onClick = onBack,
            modifier = Modifier.align(Alignment.TopStart).padding(start = TvHorizontalPadding - 8.dp, top = 10.dp),
        ) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(CoreR.string.common_back))
        }
        Column(
            Modifier.align(Alignment.BottomStart)
                .padding(start = TvHorizontalPadding, end = TvHorizontalPadding, bottom = 4.dp)
                .widthIn(max = 600.dp),
        ) {
            Text(
                name,
                style = MaterialTheme.typography.displaySmall,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (!facts.isNullOrBlank()) {
                Text(
                    facts,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
            if (!overview.isNullOrBlank()) {
                Text(
                    overview,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurface.copy(alpha = .82f),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 6.dp),
                )
            }
        }
    }
}

/** Widens the element by [bleed] on each side past its parent's padding, centred where it was. */
private fun Modifier.layoutBleed(bleed: Dp): Modifier =
    if (bleed == 0.dp) {
        this
    } else {
        layout { measurable, constraints ->
            val extra = bleed.roundToPx() * 2
            val width = if (constraints.hasBoundedWidth) constraints.maxWidth + extra else constraints.maxWidth
            val placeable = measurable.measure(constraints.copy(minWidth = width, maxWidth = width))
            layout(constraints.maxWidth, placeable.height) { placeable.place(-bleed.roundToPx(), 0) }
        }
    }
