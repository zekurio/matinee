package dev.matinee.proto

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.clearText
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilledTonalIconButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.matinee.core.Api
import dev.matinee.core.Artwork
import dev.matinee.core.Cache
import dev.matinee.core.CatalogPick
import dev.matinee.core.ExploreSummary
import dev.matinee.core.R as CoreR
import dev.matinee.core.TitleSummary
import dev.matinee.core.attempt
import dev.matinee.core.exploreSearch
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch

/*
 * One search for the whole app. Home, Media, and Explore all open this
 * screen; they only pick which scope it starts on. Your library comes first,
 * then what the catalog has that the library doesn't, so nobody has to guess
 * which search box knows about a title.
 */

enum class SearchScope(@androidx.annotation.StringRes val label: Int) {
    All(R.string.search_scope_all),
    Library(R.string.search_scope_library),
    Catalog(R.string.search_scope_catalog),
}

private const val SEARCH_FRESH_MS = 10 * 60_000L

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun SearchScreen(
    initialScope: SearchScope,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    val query = rememberTextFieldState()
    var scope by rememberSaveable { mutableStateOf(initialScope) }
    var sheet by remember { mutableStateOf<CatalogPick?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    val focusRequester = remember { FocusRequester() }

    // The catalog is there when the server has Discover on for you.
    val catalogOn = catalogEnabled()
    val shownScope = if (catalogOn) scope else SearchScope.Library

    // What the field said when these answers were asked for, so a stale
    // answer never shows under a newer query. Null while a part is on its way.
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
            // Answers already here show at once; the rest show as loading
            // right away, so there's never a false "no matches" while typing.
            library = if (Cache.fresh(libraryKey, SEARCH_FRESH_MS)) Result.success(Cache.peek(libraryKey)) else null
            catalog = when {
                !catalogOn -> Result.success(emptyList())
                Cache.fresh(catalogKey, SEARCH_FRESH_MS) -> Result.success(Cache.peek(catalogKey))
                else -> null
            }
            if (library != null && catalog != null) return@collectLatest
            delay(250)
            coroutineScope {
                if (library == null) launch {
                    library = attempt { Api.searchLibrary(text) }.onSuccess { Cache.put(libraryKey, it) }
                }
                if (catalog == null) launch {
                    catalog = attempt { exploreSearch(text) }.onSuccess { Cache.put(catalogKey, it) }
                }
            }
        }
    }

    LaunchedEffect(Unit) {
        if (query.text.isEmpty()) focusRequester.requestFocus()
    }

    val listState = rememberLazyListState()
    // Scrolling the results puts the keyboard away; the results stay.
    val hideOnScroll = remember {
        object : NestedScrollConnection {
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (source == NestedScrollSource.UserInput && available.y != 0f) {
                    keyboard?.hide()
                    focus.clearFocus()
                }
                return Offset.Zero
            }
        }
    }

    fun open(text: String) {
        DevicePrefs.rememberSearch(text)
        keyboard?.hide()
    }

    Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.surface) {
        Column(Modifier.fillMaxSize().statusBarsPadding().imePadding()) {
            SearchField(
                state = query,
                placeholder = when {
                    !catalogOn -> stringResource(R.string.search_placeholder_library)
                    shownScope == SearchScope.Library -> stringResource(R.string.search_placeholder_library)
                    shownScope == SearchScope.Catalog -> stringResource(R.string.search_placeholder_catalog)
                    else -> stringResource(R.string.search_placeholder_all)
                },
                focusRequester = focusRequester,
                onBack = onBack,
                onSearch = {
                    DevicePrefs.rememberSearch(query.text.toString())
                    focus.clearFocus()
                },
            )
            if (catalogOn) {
                ScopeGroup(shownScope, onSelect = { scope = it })
            }

            val text = asked
            val libraryHits = library
            val catalogHits = catalog
            when {
                text.isEmpty() -> RecentSearches(
                    hint = when (shownScope) {
                        SearchScope.All -> stringResource(R.string.search_hint_all)
                        SearchScope.Library -> stringResource(R.string.search_hint_library)
                        SearchScope.Catalog -> stringResource(R.string.search_hint_catalog)
                    },
                    onPick = { query.setTextAndPlaceCursorAtEnd(it) },
                )
                else -> {
                    val showLibrary = shownScope != SearchScope.Catalog
                    val showCatalog = shownScope != SearchScope.Library && catalogOn
                    val libraryIds = libraryHits?.getOrNull().orEmpty().mapTo(HashSet()) { it.id }
                    // In "All", a catalog title the library section already shows isn't shown twice.
                    val catalogShown = catalogHits?.getOrNull().orEmpty().filter {
                        shownScope == SearchScope.Catalog || it.availability.libraryTitleId !in libraryIds
                    }
                    val libraryShown = libraryHits?.getOrNull().orEmpty()
                    val settled = (!showLibrary || libraryHits != null) && (!showCatalog || catalogHits != null)
                    val nothing = settled &&
                        (!showLibrary || (libraryHits?.isSuccess == true && libraryShown.isEmpty())) &&
                        (!showCatalog || (catalogHits?.isSuccess == true && catalogShown.isEmpty()))

                    if (nothing) {
                        NoMatches(
                            text = text,
                            offerCatalog = catalogOn && shownScope == SearchScope.Library,
                            onSearchCatalog = { scope = SearchScope.Catalog },
                        )
                    } else {
                        val libraryHeading = stringResource(R.string.search_heading_library)
                        val catalogHeading = stringResource(R.string.search_heading_catalog)
                        val libraryFailed = stringResource(R.string.search_library_failed)
                        val catalogFailed = stringResource(R.string.search_catalog_failed)
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxSize().nestedScroll(hideOnScroll),
                            contentPadding = PaddingValues(top = 8.dp, bottom = 24.dp),
                        ) {
                            if (showLibrary) {
                                section(
                                    key = "library",
                                    first = true,
                                    heading = if (showCatalog) libraryHeading else null,
                                    result = libraryHits,
                                    shown = libraryShown,
                                    failure = libraryFailed,
                                    // A heading with nothing under it only says "no", so it goes.
                                    hideWhenEmpty = showCatalog,
                                    onRetry = { retry++ },
                                ) { title ->
                                    LibraryRow(title, onClick = {
                                        open(text)
                                        onOpenTitle(title.id)
                                    })
                                }
                            }
                            if (showCatalog) {
                                section(
                                    key = "catalog",
                                    first = !showLibrary,
                                    heading = if (showLibrary) catalogHeading else null,
                                    result = catalogHits,
                                    shown = catalogShown,
                                    failure = catalogFailed,
                                    hideWhenEmpty = showLibrary,
                                    onRetry = { retry++ },
                                ) { found ->
                                    val pick = CatalogPick(found.ref, found.name, found.year, found.poster)
                                    CatalogRow(
                                        found,
                                        onClick = {
                                            open(text)
                                            val here = found.availability.libraryTitleId
                                            if (here != null) onOpenTitle(here) else onOpenCatalog(pick)
                                        },
                                        onRequest = {
                                            open(text)
                                            sheet = pick
                                        },
                                    )
                                }
                            }
                            item(key = "nav") { Spacer(Modifier.navigationBarsPadding()) }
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
            onOpenTitle = { id ->
                sheet = null
                onOpenTitle(id)
            },
            // The marks on these rows change with it.
            onChanged = { retry++ },
        )
    }
}

/** A heading, then the rows, a few placeholder rows while they come, or one line saying it failed. */
private fun <T> LazyListScope.section(
    key: String,
    first: Boolean,
    heading: String?,
    result: Result<List<T>>?,
    shown: List<T>,
    failure: String,
    hideWhenEmpty: Boolean,
    onRetry: () -> Unit,
    row: @Composable (T) -> Unit,
) {
    if (result?.isSuccess == true && shown.isEmpty() && hideWhenEmpty) return
    if (heading != null) {
        item(key = "$key:heading") {
            SectionHeader(
                if (result?.isSuccess == true) stringResource(R.string.search_heading_count, heading, shown.size) else heading,
                modifier = Modifier.padding(top = if (first) 0.dp else 12.dp),
            )
        }
    }
    when {
        result == null -> items(3, key = { "$key:loading:$it" }) { PlaceholderRow(it) }
        result.isFailure -> item(key = "$key:failure") {
            InlineFailure(peopleMessage(result.exceptionOrNull(), failure), onRetry)
        }
        else -> items(shown.size, key = { "$key:$it" }) { row(shown[it]) }
    }
}

@Composable
private fun SearchField(
    state: androidx.compose.foundation.text.input.TextFieldState,
    placeholder: String,
    focusRequester: FocusRequester,
    onBack: () -> Unit,
    onSearch: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).height(56.dp),
        shape = CircleShape,
        color = scheme.surfaceContainerHigh,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack, modifier = Modifier.padding(start = 4.dp)) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(CoreR.string.common_back))
            }
            Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                if (state.text.isEmpty()) {
                    // "Mediathek und Katalog durchsuchen" doesn't fit in a large font; plain "Suchen" does.
                    FittingText(
                        listOf(placeholder, stringResource(R.string.search_placeholder_short)),
                        MaterialTheme.typography.bodyLarge,
                        scheme.onSurfaceVariant,
                    )
                }
                BasicTextField(
                    state = state,
                    modifier = Modifier.fillMaxWidth().focusRequester(focusRequester),
                    textStyle = MaterialTheme.typography.bodyLarge.copy(color = scheme.onSurface),
                    cursorBrush = SolidColor(scheme.primary),
                    lineLimits = TextFieldLineLimits.SingleLine,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    onKeyboardAction = { onSearch() },
                )
            }
            if (state.text.isNotEmpty()) {
                IconButton(onClick = {
                    state.clearText()
                    focusRequester.requestFocus()
                }) {
                    Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.search_clear))
                }
            } else {
                Spacer(Modifier.width(12.dp))
            }
            Spacer(Modifier.width(4.dp))
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ScopeGroup(scope: SearchScope, onSelect: (SearchScope) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        SearchScope.entries.forEachIndexed { index, entry ->
            ToggleButton(
                checked = scope == entry,
                onCheckedChange = { if (it) onSelect(entry) },
                shapes = when (index) {
                    0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                    SearchScope.entries.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                },
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.weight(1f).semantics { role = Role.RadioButton },
            ) {
                Text(stringResource(entry.label), maxLines = 1, softWrap = false)
            }
        }
    }
}

/** With nothing typed: what you looked for before, or [hint], a line on what this scope finds. */
@Composable
private fun RecentSearches(hint: String, onPick: (String) -> Unit) {
    val recent = DevicePrefs.recentSearches
    if (recent.isEmpty()) {
        Column(
            Modifier.fillMaxSize().padding(horizontal = 40.dp, vertical = 56.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(
                Icons.Outlined.Search,
                contentDescription = null,
                modifier = Modifier.size(40.dp),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(12.dp))
            Text(
                hint,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
        }
        return
    }
    LazyColumn(Modifier.fillMaxSize()) {
        item(key = "heading") {
            Row(
                Modifier.fillMaxWidth().height(48.dp).padding(start = 16.dp, end = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(stringResource(R.string.search_recent), style = MaterialTheme.typography.titleSmall, modifier = Modifier.weight(1f))
                TextButton(onClick = { DevicePrefs.clearSearches() }) { Text(stringResource(R.string.search_clear)) }
            }
        }
        items(recent, key = { it }) { text ->
            Row(
                Modifier.fillMaxWidth().height(56.dp).clickable { onPick(text) }.padding(start = 16.dp, end = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Icons.Outlined.History, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Spacer(Modifier.width(16.dp))
                Text(
                    text,
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = { DevicePrefs.forgetSearch(text) }) {
                    Icon(
                        Icons.Filled.Close,
                        contentDescription = stringResource(R.string.search_remove_recent, text),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.size(20.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun LibraryRow(title: TitleSummary, onClick: () -> Unit) {
    ResultRow(
        poster = title.images.poster,
        name = title.name,
        meta = listOfNotNull(
            stringResource(if (title.isShow) CoreR.string.common_series else CoreR.string.common_movie),
            title.year?.toString(),
            title.runtimeMinutes?.takeIf { !title.isShow }?.let(::formatMinutes),
        ).joinToString(" · "),
        onClick = onClick,
    )
}

@Composable
private fun CatalogRow(found: ExploreSummary, onClick: () -> Unit, onRequest: () -> Unit) {
    val availability = found.availability
    ResultRow(
        poster = found.poster,
        name = found.name,
        meta = listOfNotNull(stringResource(if (found.ref.kind == "show") CoreR.string.common_series else CoreR.string.common_movie), found.year?.toString()).joinToString(" · "),
        onClick = onClick,
    ) {
        when {
            availability.libraryTitleId != null || availability.state == "here" -> StatePill(stringResource(R.string.search_in_library), strong = true)
            availability.askable -> FilledTonalIconButton(
                onClick = onRequest,
                modifier = Modifier.size(40.dp),
            ) {
                Icon(Icons.Filled.Add, contentDescription = stringResource(R.string.search_request_named, found.name))
            }
            else -> exploreStateWord(availability)?.let { StatePill(it, strong = false) }
        }
    }
}

@Composable
private fun ResultRow(
    poster: Artwork?,
    name: String,
    meta: String,
    onClick: () -> Unit,
    trailing: @Composable () -> Unit = {},
) {
    Row(
        Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ArtImage(poster, Modifier.size(44.dp, 66.dp).clip(RoundedCornerShape(8.dp)), size = "thumb")
        Spacer(Modifier.width(16.dp))
        // The name keeps to one line; the meta line under it is the app's words and wraps.
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (meta.isNotEmpty()) {
                Text(
                    meta,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Spacer(Modifier.width(12.dp))
        trailing()
    }
}

@Composable
private fun StatePill(text: String, strong: Boolean) {
    val scheme = MaterialTheme.colorScheme
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = if (strong) scheme.onPrimaryContainer else scheme.onSurfaceVariant,
        maxLines = 1,
        modifier = Modifier.clip(RoundedCornerShape(8.dp))
            .background(if (strong) scheme.primaryContainer else scheme.surfaceContainerHighest)
            .padding(horizontal = 10.dp, vertical = 6.dp),
    )
}

/** A grey row in a result's shape, breathing while the answer is on its way. */
@Composable
private fun PlaceholderRow(index: Int) {
    val pulse = rememberInfiniteTransition(label = "placeholder")
    val alpha by pulse.animateFloat(
        initialValue = .45f,
        targetValue = .9f,
        animationSpec = infiniteRepeatable(tween(700, delayMillis = index * 90), RepeatMode.Reverse),
        label = "alpha",
    )
    val tone = MaterialTheme.colorScheme.surfaceContainerHighest
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).graphicsLayer { this.alpha = alpha },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(44.dp, 66.dp).clip(RoundedCornerShape(8.dp)).background(tone))
        Spacer(Modifier.width(16.dp))
        Column {
            Box(Modifier.width(listOf(180, 140, 200)[index % 3].dp).height(14.dp).clip(CircleShape).background(tone))
            Spacer(Modifier.height(8.dp))
            Box(Modifier.width(96.dp).height(10.dp).clip(CircleShape).background(tone))
        }
    }
}

@Composable
private fun InlineFailure(message: String, onRetry: () -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
    ) {
        Row(Modifier.padding(start = 16.dp, end = 8.dp, top = 4.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(message, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            TextButton(onClick = onRetry) { Text(stringResource(CoreR.string.common_try_again)) }
        }
    }
}

@Composable
private fun NoMatches(text: String, offerCatalog: Boolean, onSearchCatalog: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(horizontal = 40.dp, vertical = 56.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            Icons.Outlined.SearchOff,
            contentDescription = null,
            modifier = Modifier.size(40.dp),
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(12.dp))
        Text(stringResource(R.string.search_no_matches, text), style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text(
            stringResource(R.string.search_no_matches_hint),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        if (offerCatalog) {
            Spacer(Modifier.height(20.dp))
            FilledTonalButton(onClick = onSearchCatalog) { Text(stringResource(R.string.search_catalog)) }
        }
    }
}
