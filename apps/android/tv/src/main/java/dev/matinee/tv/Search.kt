package dev.matinee.tv

import androidx.activity.compose.BackHandler
import androidx.annotation.StringRes
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.clearText
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.FilterChip
import androidx.tv.material3.FilterChipDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.IconButton
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import dev.matinee.core.Api
import dev.matinee.core.Cache
import dev.matinee.core.CatalogPick
import dev.matinee.core.ExploreAvailability
import dev.matinee.core.ExploreSummary
import dev.matinee.core.MatineePalette
import dev.matinee.core.TitleSummary
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.exploreRails
import dev.matinee.core.exploreSearch
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlin.math.roundToInt
import dev.matinee.core.R as CoreR

/** Where a search looks: your library, the catalog, or both. */
private enum class SearchScopeOption(@StringRes val label: Int) {
    All(R.string.tv_search_scope_all),
    Library(R.string.tv_search_scope_library),
    Catalog(R.string.tv_search_scope_catalog),
}

/** How long an answer to the same words is shown again without asking. */
private const val SEARCH_FRESH_MS = 10 * 60_000L

/** How long typing pauses before a search goes out. */
private const val SEARCH_DEBOUNCE_MS = 300L

/**
 * The Search tab: your library, the catalog, or both, with recent searches
 * from [TvPrefs]. Results come as rows, library first, then what the catalog
 * has that the library doesn't, so nobody has to guess which search knows a title.
 */
@Composable
fun SearchScreen(onOpenTitle: (String) -> Unit, onOpenCatalog: (CatalogPick) -> Unit) {
    val query = rememberTextFieldState()
    var scope by rememberSaveable { mutableStateOf(SearchScopeOption.All) }
    var retry by remember { mutableIntStateOf(0) }

    // The catalog is there when the server has Discover on for you.
    val rails by cached("discover:rails") { exploreRails() }
    val catalogOn = rails?.getOrNull()?.enabled == true
    val shownScope = if (catalogOn) scope else SearchScopeOption.Library

    // What the field said when these answers were asked for, so a stale answer
    // never shows under a newer query. Null while a part is on its way.
    var asked by remember { mutableStateOf("") }
    var library by remember { mutableStateOf<Result<List<TitleSummary>>?>(null) }
    var catalog by remember { mutableStateOf<Result<List<ExploreSummary>>?>(null) }

    LaunchedEffect(catalogOn, retry) {
        snapshotFlow { query.text.toString().trim() }.collectLatest { text ->
            asked = text
            if (text.isEmpty()) {
                library = null
                catalog = null
                return@collectLatest
            }
            val libraryKey = "search:" + text.lowercase()
            val catalogKey = "catalog-search:" + text.lowercase()
            // Answers already here show at once; the rest show as loading right
            // away, so there's never a false "no matches" while typing.
            library = if (Cache.fresh(libraryKey, SEARCH_FRESH_MS)) Result.success(Cache.peek(libraryKey)) else null
            catalog = when {
                !catalogOn -> Result.success(emptyList())
                Cache.fresh(catalogKey, SEARCH_FRESH_MS) -> Result.success(Cache.peek(catalogKey))
                else -> null
            }
            if (library != null && catalog != null) return@collectLatest
            delay(SEARCH_DEBOUNCE_MS)
            coroutineScope {
                if (library == null) {
                    launch { library = attempt { Api.searchLibrary(text) }.onSuccess { Cache.put(libraryKey, it) } }
                }
                if (catalog == null) {
                    launch { catalog = attempt { exploreSearch(text) }.onSuccess { Cache.put(catalogKey, it) } }
                }
            }
        }
    }

    Column(Modifier.fillMaxSize().padding(top = TvVerticalPadding)) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = TvHorizontalPadding),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                stringResource(R.string.tv_search_title),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Spacer(Modifier.width(24.dp))
            SearchInputBar(
                state = query,
                placeholder = stringResource(
                    when (shownScope) {
                        SearchScopeOption.All -> R.string.tv_search_placeholder_all
                        SearchScopeOption.Library -> R.string.tv_search_placeholder_library
                        SearchScopeOption.Catalog -> R.string.tv_search_placeholder_catalog
                    },
                ),
                onSubmit = { TvPrefs.rememberSearch(query.text.toString()) },
                modifier = Modifier.weight(1f),
            )
        }
        if (catalogOn) {
            Row(
                Modifier.fillMaxWidth().padding(start = TvHorizontalPadding, end = TvHorizontalPadding, top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                SearchScopeOption.entries.forEach { entry ->
                    SearchChip(stringResource(entry.label), selected = shownScope == entry, onClick = { scope = entry })
                }
            }
        }
        Spacer(Modifier.height(4.dp))

        val text = asked
        when {
            text.isEmpty() -> SearchIdle(onPick = { query.setTextAndPlaceCursorAtEnd(it) })
            else -> SearchResults(
                text = text,
                scope = shownScope,
                catalogOn = catalogOn,
                libraryHits = library,
                catalogHits = catalog,
                onRetry = { retry++ },
                onSearchCatalog = { scope = SearchScopeOption.Catalog },
                onOpenTitle = onOpenTitle,
                onOpenCatalog = onOpenCatalog,
                modifier = Modifier.fillMaxWidth().weight(1f),
            )
        }
    }
}

/** The answers for [text]: a row from the library and one from the catalog, or a line saying nothing matched. */
@Composable
private fun SearchResults(
    text: String,
    scope: SearchScopeOption,
    catalogOn: Boolean,
    libraryHits: Result<List<TitleSummary>>?,
    catalogHits: Result<List<ExploreSummary>>?,
    onRetry: () -> Unit,
    onSearchCatalog: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
    modifier: Modifier = Modifier,
) {
    val shownScope = scope
    val showLibrary = shownScope != SearchScopeOption.Catalog
    val showCatalog = shownScope != SearchScopeOption.Library && catalogOn
    val libraryShown = libraryHits?.getOrNull().orEmpty()
    val libraryIds = libraryShown.mapTo(HashSet()) { it.id }
    // In All, a catalog title the library row already shows isn't shown twice.
    val catalogShown = catalogHits?.getOrNull().orEmpty().filter {
        shownScope == SearchScopeOption.Catalog || it.availability.libraryTitleId !in libraryIds
    }
    val settled = (!showLibrary || libraryHits != null) && (!showCatalog || catalogHits != null)
    val nothing = settled &&
        (!showLibrary || (libraryHits?.isSuccess == true && libraryShown.isEmpty())) &&
        (!showCatalog || (catalogHits?.isSuccess == true && catalogShown.isEmpty()))

    if (nothing) {
        SearchNoMatches(
            text = text,
            offerCatalog = catalogOn && shownScope == SearchScopeOption.Library,
            onSearchCatalog = onSearchCatalog,
            modifier = modifier,
        )
        return
    }

    val open: () -> Unit = { TvPrefs.rememberSearch(text) }
    val movie = stringResource(CoreR.string.common_movie)
    val series = stringResource(CoreR.string.common_series)
    LazyColumn(
        modifier = modifier,
        contentPadding = PaddingValues(top = 4.dp, bottom = TvVerticalPadding + 16.dp),
        verticalArrangement = Arrangement.spacedBy(TvSectionSpacing),
    ) {
        // With both rows asked for, a row with nothing in it only says "no", so it goes.
        if (showLibrary && !(showCatalog && libraryHits?.isSuccess == true && libraryShown.isEmpty())) {
            item(key = "library") {
                SearchSection(
                    heading = stringResource(R.string.tv_search_heading_library),
                    result = libraryHits,
                    shown = libraryShown,
                    failure = stringResource(R.string.tv_search_library_failed),
                    onRetry = onRetry,
                    key = { it.id },
                ) { title, cardModifier ->
                    TvPosterCard(
                        modifier = cardModifier,
                        title = title.name,
                        subtitle = listOfNotNull(if (title.isShow) series else movie, title.year?.toString()).joinToString(" · "),
                        artwork = title.images.poster,
                        watched = title.watched,
                        onClick = {
                            open()
                            onOpenTitle(title.id)
                        },
                    )
                }
            }
        }
        if (showCatalog && !(showLibrary && catalogHits?.isSuccess == true && catalogShown.isEmpty())) {
            item(key = "catalog") {
                SearchSection(
                    heading = stringResource(R.string.tv_search_heading_catalog),
                    result = catalogHits,
                    shown = catalogShown,
                    failure = stringResource(R.string.tv_search_catalog_failed),
                    onRetry = onRetry,
                    key = { "${it.ref.provider}:${it.ref.providerId}" },
                ) { found, cardModifier ->
                    val availability = found.availability
                    val here = availability.libraryTitleId
                    TvPosterCard(
                        modifier = cardModifier,
                        title = found.name,
                        subtitle = listOfNotNull(if (found.ref.kind == "show") series else movie, found.year?.toString()).joinToString(" · "),
                        artwork = found.poster,
                        badge = searchAvailabilityWord(availability),
                        badgeStrong = here != null || availability.state == "here",
                        onClick = {
                            open()
                            if (here != null) onOpenTitle(here) else onOpenCatalog(CatalogPick(found.ref, found.name, found.year, found.poster))
                        },
                    )
                }
            }
        }
    }
}

/** Where a catalog title stands, in a word for its poster's corner; null when it's free to request. */
@Composable
private fun searchAvailabilityWord(availability: ExploreAvailability): String? = when {
    availability.libraryTitleId != null || availability.state == "here" -> stringResource(R.string.tv_search_in_library)
    availability.state == "asked" -> stringResource(R.string.tv_explore_requested)
    availability.state == "coming" -> availability.progress?.let { stringResource(R.string.tv_explore_processing_percent, (it * 100).roundToInt()) }
        ?: stringResource(R.string.tv_explore_processing)
    availability.state == "release" -> stringResource(R.string.tv_explore_soon)
    availability.state == "unavailable" -> stringResource(R.string.tv_explore_not_available)
    else -> null
}

/**
 * The search box: a pill that focus lands on like any button, so moving past
 * it never pops the keyboard. Pressing it puts the cursor in and opens the
 * keyboard; Search on the keyboard, Back, or moving away puts it away again.
 */
@Composable
private fun SearchInputBar(
    state: TextFieldState,
    placeholder: String,
    onSubmit: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var editing by remember { mutableStateOf(false) }
    val field = remember { FocusRequester() }
    val box = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val active = LocalTvPageActive.current
    val interaction = remember { MutableInteractionSource() }

    fun stopEditing() {
        keyboard?.hide()
        editing = false
        runCatching { box.requestFocus() }
    }

    LaunchedEffect(editing) {
        if (!editing) return@LaunchedEffect
        awaitFrame()
        runCatching { field.requestFocus() }
        keyboard?.show()
    }
    BackHandler(enabled = active && editing) { stopEditing() }

    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        Surface(
            onClick = { editing = true },
            modifier = Modifier.weight(1f).height(44.dp).focusRequester(box).tvFocusMemory(),
            shape = ClickableSurfaceDefaults.shape(TvPillShape),
            colors = ClickableSurfaceDefaults.colors(
                containerColor = MatineePalette.SurfaceContainerHigh,
                contentColor = MaterialTheme.colorScheme.onSurface,
                focusedContainerColor = MatineePalette.SurfaceContainerHighest,
                focusedContentColor = MaterialTheme.colorScheme.onSurface,
            ),
            scale = TvSurfaceScale(1.02f),
            border = TvSurfaceBorder(shape = TvPillShape),
            interactionSource = interaction,
        ) {
            Row(
                Modifier.fillMaxSize().padding(horizontal = 18.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    Icons.Outlined.Search,
                    contentDescription = null,
                    tint = if (editing) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.size(22.dp),
                )
                Spacer(Modifier.width(12.dp))
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (state.text.isEmpty()) {
                        Text(
                            placeholder,
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    BasicTextField(
                        state = state,
                        modifier = Modifier.fillMaxWidth()
                            .focusRequester(field)
                            .focusProperties { canFocus = editing }
                            .onFocusChanged { if (!it.isFocused && editing) editing = false },
                        textStyle = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onSurface),
                        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                        lineLimits = TextFieldLineLimits.SingleLine,
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        onKeyboardAction = {
                            onSubmit()
                            stopEditing()
                        },
                    )
                }
            }
        }
        if (state.text.isNotEmpty()) {
            Spacer(Modifier.width(10.dp))
            IconButton(
                onClick = {
                    state.clearText()
                    editing = true
                },
                modifier = Modifier.tvFocusMemory(),
            ) {
                Icon(Icons.Filled.Close, contentDescription = stringResource(CoreR.string.common_close))
            }
        }
    }
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
private fun SearchChip(label: String, selected: Boolean, onClick: () -> Unit, onLongClick: (() -> Unit)? = null, history: Boolean = false) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        onLongClick = onLongClick,
        modifier = Modifier.tvFocusMemory(),
        leadingIcon = if (history) {
            { Icon(Icons.Outlined.History, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
        } else {
            null
        },
        border = TvChipBorder(),
        colors = TvChipColors(),
    ) {
        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/**
 * With nothing typed: what was searched on this TV before, to pick again
 * (hold OK on one to forget it), or a quiet search icon when there's none.
 */
@Composable
private fun SearchIdle(onPick: (String) -> Unit) {
    val recent = TvPrefs.recentSearches
    Column(Modifier.fillMaxSize()) {
        if (recent.isNotEmpty()) {
            Row(
                Modifier.fillMaxWidth().padding(start = TvHorizontalPadding, end = TvHorizontalPadding, top = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    stringResource(R.string.tv_search_recent),
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f),
                )
                OutlinedButton(onClick = { TvPrefs.clearSearches() }, modifier = Modifier.tvFocusMemory()) {
                    Text(stringResource(R.string.tv_search_clear_recent))
                }
            }
            LazyRow(
                modifier = Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(recent, key = { it }) { text ->
                    SearchChip(
                        label = text,
                        selected = false,
                        history = true,
                        onClick = { onPick(text) },
                        onLongClick = { TvPrefs.forgetSearch(text) },
                    )
                }
            }
        } else {
            Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                Icon(
                    Icons.Outlined.Search,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = .5f),
                    modifier = Modifier.size(44.dp),
                )
            }
        }
    }
}

/**
 * One row of results under its heading and count: the posters, a spinner
 * while they come, or why they didn't and a way to try again. Nothing here
 * takes focus by itself, so the keyboard stays up while results arrive.
 */
@Composable
private fun <T> SearchSection(
    heading: String,
    result: Result<List<T>>?,
    shown: List<T>,
    failure: String,
    onRetry: () -> Unit,
    key: (T) -> Any,
    card: @Composable (T, Modifier) -> Unit,
) {
    Column(Modifier.fillMaxWidth()) {
        TvSectionHeader(if (result?.isSuccess == true) "$heading · ${shown.size}" else heading)
        when {
            result == null -> Box(Modifier.fillMaxWidth().height(240.dp)) { TvLoading() }
            result.isFailure -> Row(
                Modifier.fillMaxWidth().padding(horizontal = TvHorizontalPadding, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Text(
                    peopleMessage(result.exceptionOrNull(), failure),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Button(onClick = onRetry, modifier = Modifier.tvFocusMemory()) { Text(stringResource(CoreR.string.common_try_again)) }
            }
            else -> {
                val first = remember { FocusRequester() }
                LazyRow(
                    modifier = Modifier.fillMaxWidth().tvRowFocusEntry(first),
                    contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                ) {
                    itemsIndexed(shown, key = { _, it -> key(it) }) { i, it -> card(it, if (i == 0) Modifier.focusRequester(first) else Modifier) }
                }
            }
        }
    }
}

/** Nothing matched: say so, and offer the catalog when only the library was searched. */
@Composable
private fun SearchNoMatches(text: String, offerCatalog: Boolean, onSearchCatalog: () -> Unit, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxSize().padding(horizontal = TvHorizontalPadding, vertical = TvVerticalPadding), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 560.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(
                Icons.Outlined.SearchOff,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(44.dp),
            )
            Text(
                stringResource(R.string.tv_search_no_matches, text),
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 16.dp),
            )
            if (offerCatalog) {
                // Not focused on its own: the keyboard may still be up.
                Button(onClick = onSearchCatalog, modifier = Modifier.padding(top = 24.dp).tvFocusMemory()) {
                    Text(stringResource(R.string.tv_search_placeholder_catalog))
                }
            }
        }
    }
}
