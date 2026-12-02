package dev.matinee.proto

import android.net.Uri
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
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Downloading
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExpandedFullScreenSearchBar
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearWavyProgressIndicator
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SearchBarDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.rememberSearchBarState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

/*
 * Explore: the catalog past the library. What's popular, what's coming,
 * what the server thinks you'd like, and what you've asked it to get.
 * The server decides every state and every action; this screen only shows
 * them, and sends the one action the server offers.
 */

// ---- What /discover, /requests and /catalog answer. Only what this screen uses. ----

@Serializable
private data class ExploreRails(
    val enabled: Boolean = false,
    val requests: String? = null,
    val rails: List<ExploreRail> = emptyList(),
)

@Serializable
private data class ExploreRail(
    val id: String,
    val seed: ExploreSeed? = null,
)

@Serializable
private data class ExploreSeed(val ref: ExploreRef, val name: String)

@Serializable
private data class ExploreRef(val kind: String, val provider: String, val providerId: String)

@Serializable
private data class ExploreRow(val items: List<ExploreTitle> = emptyList(), val stale: Boolean = false)

@Serializable
private data class ExploreTitle(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val title: TitleSummary? = null,
    val score: Double? = null,
    val releaseDate: String? = null,
)

@Serializable
private data class ExploreAvailability(
    val state: String = "none",
    val action: String? = null,
    val progress: Double? = null,
    val etaSeconds: Long? = null,
    val releaseDate: String? = null,
    val stillLooking: Boolean = false,
    val reason: ExploreReason? = null,
    val askedBySelf: Boolean = false,
    val requestId: String? = null,
    val limit: ExploreLimit? = null,
    val libraryTitleId: String? = null,
    val disabledReason: String? = null,
)

@Serializable
private data class ExploreReason(val kind: String = "declined", val note: String? = null)

@Serializable
private data class ExploreLimit(val left: Int = 0, val resetsAt: String? = null)

@Serializable
private data class ExploreRequestPage(val items: List<ExploreRequest> = emptyList())

@Serializable
private data class ExploreRequest(
    val id: String,
    val title: ExploreSummary,
    val backdrop: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val scope: ExploreScope? = null,
    val season: ExploreSeason? = null,
    val state: String = "waiting",
)

@Serializable
private data class ExploreScope(val seasons: List<Int> = emptyList())

@Serializable
private data class ExploreSeason(
    val number: Int = 0,
    val episodesHere: Int = 0,
    val episodesAired: Int = 0,
)

@Serializable
private data class ExploreSummary(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
)

@Serializable
private data class ExplorePage(val items: List<ExploreSummary> = emptyList(), val nextPage: Int? = null)

@Serializable
private data class ExploreDetail(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val overview: String? = null,
    val tagline: String? = null,
    val originalName: String? = null,
    val releaseDate: String? = null,
    val runtimeMinutes: Int? = null,
    val genres: List<String> = emptyList(),
    val rating: Double? = null,
    val contentRating: String? = null,
    val stale: Boolean = false,
)

// ---- Calls. The server's words for errors are for people, so they're shown as they are. ----

private suspend fun exploreRequests(): ExploreRequestPage =
    Server.post("/requests/mine", buildJsonObject { put("limit", 20) })

private suspend fun exploreRow(rail: ExploreRail): List<ExploreTitle> =
    Server.post<ExploreRow>(
        "/discover/row",
        buildJsonObject {
            put("id", rail.id)
            rail.seed?.let { put("seed", Server.json.encodeToJsonElement(it)) }
        },
    ).items

private suspend fun exploreDetail(ref: ExploreRef): ExploreDetail =
    Server.post(
        "/catalog/details",
        buildJsonObject { put("ref", Server.json.encodeToJsonElement(ref)) },
    )

private suspend fun exploreSearch(text: String): List<ExploreSummary> =
    Server.get("/catalog/search?query=" + Uri.encode(text))

private suspend fun exploreAsk(ref: ExploreRef) {
    Server.call(
        "/requests/ask",
        buildJsonObject { put("ref", Server.json.encodeToJsonElement(ref)) }.toString(),
    )
}

private suspend fun exploreCancel(requestId: String) {
    Server.call("/requests/cancel", buildJsonObject { put("id", requestId) }.toString())
}

// ---- The screen ----

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun ExploreScreen(contentPadding: PaddingValues, onOpenTitle: (String) -> Unit) {
    var attempt by remember { mutableIntStateOf(0) }
    var refresh by remember { mutableIntStateOf(0) }
    var sheet by remember { mutableStateOf<ExploreRef?>(null) }

    val rails by load(attempt) { Server.get<ExploreRails>("/discover/rails") }
    val catalogue = rails?.getOrNull()

    // The requests have their own fetch, so they still show when a row is slow.
    val requests by produceState<Result<ExploreRequestPage>?>(null, catalogue?.requests, attempt, refresh) {
        value = if (catalogue?.requests == null) {
            Result.success(ExploreRequestPage())
        } else {
            runCatching { exploreRequests() }
        }
    }

    val searchState = rememberSearchBarState()
    val query = rememberTextFieldState()
    val scope = rememberCoroutineScope()
    val inputField =
        @Composable {
            SearchBarDefaults.InputField(
                textFieldState = query,
                searchBarState = searchState,
                onSearch = {},
                placeholder = { Text("Search the whole catalog") },
            )
        }
    val openSearch: () -> Unit = { scope.launch { searchState.animateToExpanded() } }

    Box(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxSize()) {
            ExploreHeader(onSearch = openSearch)
            Box(Modifier.fillMaxWidth().weight(1f)) {
                when {
                    rails == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        LoadingIndicator()
                    }
                    catalogue == null -> ExploreProblem(
                        message = rails?.exceptionOrNull()?.message,
                        onRetry = { attempt++ },
                    )
                    !catalogue.enabled -> ExploreOff(onSearch = openSearch)
                    else -> ExploreFeed(
                        catalogue = catalogue,
                        requests = requests,
                        contentPadding = contentPadding,
                        refresh = refresh,
                        onRetry = { refresh++ },
                        onOpenTitle = onOpenTitle,
                        onOpenCatalog = { sheet = it },
                    )
                }
            }
        }

        ExpandedFullScreenSearchBar(state = searchState, inputField = inputField) {
            ExploreSearchResults(
                query = { query.text.toString() },
                onPick = { found ->
                    scope.launch { searchState.animateToCollapsed() }
                    val library = found.availability.libraryTitleId
                    if (library != null) onOpenTitle(library) else sheet = found.ref
                },
            )
        }
    }

    sheet?.let { ref ->
        ExploreDetailSheet(
            ref = ref,
            onDismiss = { sheet = null },
            onOpenTitle = { id ->
                sheet = null
                onOpenTitle(id)
            },
            onChanged = { refresh++ },
        )
    }
}

/** "Explore", the catalog search pill, and a line saying what this tab is for. */
@Composable
private fun ExploreHeader(onSearch: () -> Unit) {
    Column(Modifier.fillMaxWidth().statusBarsPadding()) {
        Row(
            Modifier.fillMaxWidth().height(56.dp).padding(start = 16.dp, end = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Explore", style = MaterialTheme.typography.headlineLarge, modifier = Modifier.weight(1f))
            AccountAvatar()
        }
        Surface(
            onClick = onSearch,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp).height(56.dp),
            shape = CircleShape,
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
        ) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    Icons.Filled.Search,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.width(12.dp))
                Text(
                    "Find something to request",
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Text(
            "Films and shows beyond your library.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 20.dp, top = 10.dp, bottom = 4.dp),
        )
    }
}

/** The requests row, then every rail the server sent, in its order. */
@Composable
private fun ExploreFeed(
    catalogue: ExploreRails,
    requests: Result<ExploreRequestPage>?,
    contentPadding: PaddingValues,
    refresh: Int,
    onRetry: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (ExploreRef) -> Unit,
) {
    val requestItems = requests?.getOrNull()?.items.orEmpty()
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = 4.dp, bottom = contentPadding.calculateBottomPadding() + 24.dp),
    ) {
        if (requests?.isFailure == true || requestItems.isNotEmpty()) {
            item(key = "requests-header") { SectionHeader("Your requests", onMore = null) }
            item(key = "requests-row") {
                when {
                    requests == null -> ExploreRailLoading()
                    requests.isFailure -> ExploreInlineError(
                        message = requests.exceptionOrNull()?.message ?: "Couldn't load your requests.",
                        onRetry = onRetry,
                    )
                    else -> LazyRow(
                        contentPadding = PaddingValues(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(requestItems, key = { it.id }) { request ->
                            ExploreRequestCard(
                                request,
                                onClick = {
                                    val library = request.availability.libraryTitleId
                                        ?: request.title.availability.libraryTitleId
                                    if (library != null) onOpenTitle(library) else onOpenCatalog(request.title.ref)
                                },
                            )
                        }
                    }
                }
            }
        }

        catalogue.rails.forEach { rail ->
            item(key = "rail:" + exploreRailKey(rail)) {
                ExploreRailSection(
                    rail = rail,
                    refresh = refresh,
                    onOpenTitle = onOpenTitle,
                    onOpenCatalog = onOpenCatalog,
                )
            }
        }

        if (catalogue.rails.isEmpty()) {
            item(key = "empty") {
                Text(
                    "Nothing to suggest right now. Search finds the rest.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 40.dp),
                )
            }
        }
    }
}

/** One rail: its heading, then its posters, a fresh fetch, or its own error. */
@Composable
private fun ExploreRailSection(
    rail: ExploreRail,
    refresh: Int,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (ExploreRef) -> Unit,
) {
    var attempt by remember { mutableIntStateOf(0) }
    val row by load(exploreRailKey(rail) to (refresh to attempt)) { exploreRow(rail) }
    val titles = row?.getOrNull()
    // A row whose titles are all in the library has nothing left to show.
    if (row != null && titles.isNullOrEmpty()) return

    Column(Modifier.fillMaxWidth()) {
        Spacer(Modifier.height(8.dp))
        SectionHeader(exploreRailHeading(rail), onMore = null)
        when {
            row == null -> ExploreRailLoading()
            titles == null -> ExploreInlineError(
                message = row?.exceptionOrNull()?.message ?: "This row didn't load.",
                onRetry = { attempt++ },
            )
            else -> LazyRow(
                contentPadding = PaddingValues(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(titles, key = { it.ref.provider + ":" + it.ref.providerId }) { title ->
                    ExplorePoster(
                        title = title,
                        comingSoon = rail.id == "comingSoon",
                        onClick = {
                            val library = title.title?.id
                            if (library != null) onOpenTitle(library) else onOpenCatalog(title.ref)
                        },
                    )
                }
            }
        }
    }
}

/** A 2:3 poster, with its state in the corner, or a plus while it can be asked for. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExplorePoster(title: ExploreTitle, comingSoon: Boolean, onClick: () -> Unit) {
    val mark = exploreMark(title, comingSoon)
    Column(Modifier.width(132.dp)) {
        Box(
            Modifier.size(132.dp, 198.dp)
                .clip(RoundedCornerShape(12.dp))
                .clickable(
                    onClickLabel = if (title.title != null) "Open in library" else "View details",
                    onClick = onClick,
                ),
        ) {
            ArtImage(title.poster, Modifier.matchParentSize())
            when {
                mark != null -> ExploreBadge(mark, Modifier.align(Alignment.TopEnd).padding(6.dp))
                title.availability.action == "ask" || title.availability.action == "add" -> Surface(
                    onClick = onClick,
                    modifier = Modifier.align(Alignment.TopEnd).padding(6.dp).size(30.dp),
                    shape = CircleShape,
                    color = Color(0xCC121318),
                    contentColor = Color.White,
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            Icons.Filled.Add,
                            contentDescription = "Request ${title.name}",
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(
            title.name,
            style = MaterialTheme.typography.titleSmall,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        val line = explorePosterLine(title)
        if (line.isNotEmpty()) {
            Text(
                line,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** A request: its poster, what it is, where it is, and its wavy progress while it's moving. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExploreRequestCard(request: ExploreRequest, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val progress = request.availability.progress?.toFloat()
    val moving = request.availability.state == "coming"
    val line = exploreRequestLine(request)
    val lineColor = when {
        line.second -> scheme.error
        moving -> scheme.tertiary
        else -> scheme.onSurfaceVariant
    }

    Column(
        Modifier.width(272.dp)
            .clip(RoundedCornerShape(20.dp))
            .background(scheme.surfaceContainerHigh)
            .clickable(onClickLabel = "View request", onClick = onClick)
            .padding(12.dp),
    ) {
        Row {
            ArtImage(
                request.title.poster ?: request.backdrop,
                Modifier.size(56.dp, 84.dp).clip(RoundedCornerShape(10.dp)),
                size = "thumb",
            )
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    request.title.name,
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    exploreRequestSubtitle(request),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    line.first,
                    style = MaterialTheme.typography.labelMedium,
                    color = lineColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (moving) {
            Spacer(Modifier.height(10.dp))
            if (progress != null) {
                LinearWavyProgressIndicator(
                    progress = { progress },
                    modifier = Modifier.fillMaxWidth(),
                    color = scheme.tertiary,
                    trackColor = scheme.surfaceContainerHighest,
                )
            } else {
                LinearWavyProgressIndicator(
                    modifier = Modifier.fillMaxWidth(),
                    color = scheme.tertiary,
                    trackColor = scheme.surfaceContainerHighest,
                )
            }
            exploreEta(request.availability.etaSeconds)?.let {
                Spacer(Modifier.height(4.dp))
                Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            }
        }
    }
}

/** The state bit on a poster, or, while the coming-soon rail has no state yet, its day. */
@Composable
private fun ExploreBadge(mark: ExploreMark, modifier: Modifier = Modifier) {
    val container = if (mark.strong) MaterialTheme.colorScheme.primary else Color(0xCC121318)
    val content = if (mark.strong) MaterialTheme.colorScheme.onPrimary else Color.White
    Row(
        modifier.height(24.dp).clip(CircleShape).background(container).padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        mark.icon?.let {
            Icon(it, contentDescription = null, modifier = Modifier.size(14.dp), tint = content)
            Spacer(Modifier.width(4.dp))
        }
        Text(
            mark.text,
            style = MaterialTheme.typography.labelSmall,
            color = content,
            maxLines = 1,
        )
    }
}

/** The search drawer: the catalog's own results, filtered by kind as they arrive. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExploreSearchResults(query: () -> String, onPick: (ExploreSummary) -> Unit) {
    var results by remember { mutableStateOf<List<ExploreSummary>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    var kind by rememberSaveable { mutableStateOf(ExploreKind.All) }

    LaunchedEffect(retry) {
        snapshotFlow { query() }.collectLatest { raw ->
            val text = raw.trim()
            failure = null
            if (text.isEmpty()) {
                results = emptyList()
                loading = false
                return@collectLatest
            }
            // Typing shouldn't search every keystroke.
            delay(300)
            loading = true
            try {
                results = exploreSearch(text)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failed: Exception) {
                failure = failed.message ?: "Couldn't search the catalog."
            } finally {
                loading = false
            }
        }
    }

    Column(Modifier.fillMaxSize()) {
        ExploreKindGroup(kind, onSelect = { kind = it })
        val shown = results.filter { kind.covers(it.ref.kind) }
        when {
            failure != null -> ExploreInlineError(failure!!, onRetry = { retry++ })
            loading -> Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
            query().isBlank() -> ExploreSearchHint(
                title = "Search the whole catalog",
                body = "Everything you can ask for, whether or not it's in a library here.",
            )
            shown.isEmpty() -> ExploreSearchHint(
                title = "Nothing found",
                body = "Try another name, or a year.",
            )
            else -> LazyColumn(Modifier.fillMaxSize()) {
                items(shown, key = { it.ref.provider + ":" + it.ref.providerId }) { found ->
                    ExploreSearchRow(found, onPick = onPick)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExploreKindGroup(kind: ExploreKind, onSelect: (ExploreKind) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween),
    ) {
        ExploreKind.entries.forEachIndexed { index, entry ->
            ToggleButton(
                checked = kind == entry,
                onCheckedChange = { if (it) onSelect(entry) },
                shapes = when (index) {
                    0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                    ExploreKind.entries.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                },
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                modifier = Modifier.weight(1f).semantics { role = Role.RadioButton },
            ) {
                Text(entry.label, maxLines = 1, softWrap = false)
            }
        }
    }
}

@Composable
private fun ExploreSearchRow(found: ExploreSummary, onPick: (ExploreSummary) -> Unit) {
    val library = found.availability.libraryTitleId
    Row(
        Modifier.fillMaxWidth().clickable { onPick(found) }.padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ArtImage(
            found.poster,
            Modifier.size(44.dp, 66.dp).clip(RoundedCornerShape(8.dp)),
            size = "thumb",
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                found.name,
                style = MaterialTheme.typography.titleSmall,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                listOfNotNull(
                    found.year?.toString(),
                    if (found.ref.kind == "show") "Series" else "Movie",
                    exploreStateWord(found.availability),
                ).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (library != null) {
            Spacer(Modifier.width(8.dp))
            Text(
                "Here",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
            )
        } else if (found.availability.action == "ask" || found.availability.action == "add") {
            Spacer(Modifier.width(8.dp))
            Icon(
                Icons.Filled.Add,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else if (found.availability.action == "cancel") {
            Spacer(Modifier.width(8.dp))
            Icon(
                Icons.Outlined.Schedule,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.tertiary,
            )
        }
    }
}

/** The catalog details in a sheet, with the one action the server offers for them. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExploreDetailSheet(
    ref: ExploreRef,
    onDismiss: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onChanged: () -> Unit,
) {
    var attempt by remember(ref) { mutableIntStateOf(0) }
    var busy by remember(ref) { mutableStateOf(false) }
    var failure by remember(ref) { mutableStateOf<String?>(null) }
    val detail by load(ref to attempt) { exploreDetail(ref) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        val loaded = detail
        when {
            loaded == null -> Box(Modifier.fillMaxWidth().height(360.dp), contentAlignment = Alignment.Center) {
                LoadingIndicator()
            }
            loaded.isFailure -> ExploreSheetProblem(
                message = loaded.exceptionOrNull()?.message ?: "Couldn't load this title.",
                onRetry = { attempt++ },
            )
            else -> loaded.getOrNull()?.let { found ->
                ExploreDetailBody(
                    detail = found,
                    busy = busy,
                    failure = failure,
                    onAsk = {
                        busy = true
                        failure = null
                        scope.launch {
                            try {
                                exploreAsk(found.ref)
                                attempt++
                                onChanged()
                            } catch (cancelled: CancellationException) {
                                throw cancelled
                            } catch (failed: Exception) {
                                failure = failed.message ?: "Couldn't send the request."
                            } finally {
                                busy = false
                            }
                        }
                    },
                    onCancel = {
                        val id = found.availability.requestId
                        if (id != null) {
                            busy = true
                            failure = null
                            scope.launch {
                                try {
                                    exploreCancel(id)
                                    attempt++
                                    onChanged()
                                } catch (cancelled: CancellationException) {
                                    throw cancelled
                                } catch (failed: Exception) {
                                    failure = failed.message ?: "Couldn't cancel the request."
                                } finally {
                                    busy = false
                                }
                            }
                        }
                    },
                    onOpenTitle = onOpenTitle,
                )
            }
        }
    }
}

@Composable
private fun ExploreDetailBody(
    detail: ExploreDetail,
    busy: Boolean,
    failure: String?,
    onAsk: () -> Unit,
    onCancel: () -> Unit,
    onOpenTitle: (String) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val availability = detail.availability
    val meta = listOfNotNull(
        detail.year?.toString(),
        if (detail.ref.kind == "show") "Series" else "Movie",
        detail.runtimeMinutes?.let(::exploreRuntime),
        detail.genres.takeIf { it.isNotEmpty() }?.joinToString(", "),
    ).joinToString(" · ")
    val library = availability.libraryTitleId

    Column(
        Modifier.fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp)
            .navigationBarsPadding()
            .padding(bottom = 24.dp),
    ) {
        Row {
            ArtImage(
                detail.poster,
                Modifier.size(88.dp, 132.dp).clip(RoundedCornerShape(14.dp)),
                size = "medium",
            )
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    detail.name,
                    style = MaterialTheme.typography.headlineSmall,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
                detail.originalName?.takeIf { it != detail.name }?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
                Spacer(Modifier.height(8.dp))
                Text(meta, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
                detail.rating?.let { rating ->
                    Spacer(Modifier.height(6.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            Icons.Filled.Star,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = Brand.Sun,
                        )
                        Spacer(Modifier.width(4.dp))
                        Text(
                            String.format(Locale.US, "%.1f", rating),
                            style = MaterialTheme.typography.labelLarge,
                            color = Brand.Sun,
                        )
                        detail.contentRating?.let {
                            Spacer(Modifier.width(10.dp))
                            Text(it, style = MaterialTheme.typography.labelMedium, color = scheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }

        detail.tagline?.takeIf { it.isNotBlank() }?.let {
            Spacer(Modifier.height(14.dp))
            Text(it, style = MaterialTheme.typography.titleSmall, color = scheme.onSurfaceVariant)
        }

        Spacer(Modifier.height(20.dp))
        when (availability.action) {
            "ask", "add" -> Button(
                onClick = onAsk,
                enabled = !busy && availability.disabledReason == null,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Filled.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(if (busy) "Sending…" else "Request")
            }
            "cancel" -> FilledTonalButton(
                onClick = onCancel,
                enabled = !busy && availability.requestId != null,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Outlined.Schedule, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(if (busy) "Cancelling…" else "Cancel request")
            }
        }

        exploreStateLine(availability)?.let {
            Spacer(Modifier.height(10.dp))
            Text(
                it,
                style = MaterialTheme.typography.bodyMedium,
                color = if (availability.state == "unavailable") scheme.error else scheme.onSurfaceVariant,
            )
        }
        exploreDisabledWhy(availability)?.let {
            Spacer(Modifier.height(6.dp))
            Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }

        val progress = availability.progress?.toFloat()
        if (availability.state == "coming" || availability.state == "asked") {
            Spacer(Modifier.height(12.dp))
            if (progress != null) {
                LinearWavyProgressIndicator(
                    progress = { progress },
                    modifier = Modifier.fillMaxWidth(),
                    color = scheme.tertiary,
                    trackColor = scheme.surfaceContainerHighest,
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    listOfNotNull(
                        "${(progress * 100).roundToInt()}%",
                        exploreEta(availability.etaSeconds),
                    ).joinToString(" · "),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            } else if (availability.state == "coming") {
                LinearWavyProgressIndicator(
                    modifier = Modifier.fillMaxWidth(),
                    color = scheme.tertiary,
                    trackColor = scheme.surfaceContainerHighest,
                )
            }
        }

        availability.reason?.note?.takeIf { it.isNotBlank() }?.let {
            Spacer(Modifier.height(6.dp))
            Text("“$it”", style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }

        if (library != null) {
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = { onOpenTitle(library) }) { Text("Open in library") }
        }

        failure?.let {
            Spacer(Modifier.height(10.dp))
            Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.error)
        }

        detail.overview?.takeIf { it.isNotBlank() }?.let {
            Spacer(Modifier.height(18.dp))
            Text(it, style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
        }
    }
}

/** Discover has nothing to offer: say so calmly, and point at search. */
@Composable
private fun ExploreOff(onSearch: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            Icons.Outlined.Explore,
            contentDescription = null,
            modifier = Modifier.size(48.dp),
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(16.dp))
        Text(
            "Discover isn't set up here",
            style = MaterialTheme.typography.titleLarge,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            "Search still finds every title in the libraries you can open.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(20.dp))
        Button(onClick = onSearch) {
            Icon(Icons.Filled.Search, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Search the catalog")
        }
    }
}

@Composable
private fun ExploreSearchHint(title: String, body: String) {
    Column(
        Modifier.fillMaxSize().padding(horizontal = 32.dp, vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Text(
            body,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExploreRailLoading() {
    Box(Modifier.fillMaxWidth().height(198.dp), contentAlignment = Alignment.Center) {
        LoadingIndicator()
    }
}

@Composable
private fun ExploreInlineError(message: String, onRetry: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            message,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.error,
            modifier = Modifier.weight(1f),
        )
        TextButton(onClick = onRetry) { Text("Try again") }
    }
}

@Composable
private fun ExploreProblem(message: String?, onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            message ?: "Couldn't reach the server.",
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(16.dp))
        Button(onClick = onRetry) { Text("Try again") }
    }
}

@Composable
private fun ExploreSheetProblem(message: String, onRetry: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 48.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(12.dp))
        Button(onClick = onRetry) { Text("Try again") }
    }
}

// ---- Words and small pieces of arithmetic. The server's state is the truth; these only name it. ----

private enum class ExploreKind(val label: String) {
    All("All"),
    Movies("Movies"),
    Shows("Shows"),
    ;

    fun covers(kind: String): Boolean = when (this) {
        All -> true
        Movies -> kind == "movie"
        Shows -> kind == "show"
    }
}

private data class ExploreMark(val text: String, val icon: ImageVector?, val strong: Boolean = false)

private fun exploreRailKey(rail: ExploreRail): String =
    rail.id + ":" + rail.seed?.ref?.providerId.orEmpty()

private fun exploreRailHeading(rail: ExploreRail): String = when (rail.id) {
    "forYou" -> "For you"
    "becauseWatched" -> rail.seed?.let { "Because you watched ${it.name}" } ?: "Because you watched"
    "popularFilms" -> "Popular films"
    "popularShows" -> "Popular shows"
    "comingSoon" -> "Coming soon"
    else -> rail.id
}

private fun exploreMark(title: ExploreTitle, comingSoon: Boolean): ExploreMark? {
    if (title.title != null) return ExploreMark("Here", Icons.Filled.Check, strong = true)
    val availability = title.availability
    return when (availability.state) {
        "asked" -> ExploreMark("Requested", Icons.Outlined.Schedule)
        "coming" -> ExploreMark(
            availability.progress?.let { "${(it * 100).roundToInt()}%" } ?: "Processing",
            Icons.Outlined.Downloading,
        )
        "release" -> ExploreMark(exploreShortDay(availability.releaseDate) ?: "Soon", null)
        "unavailable", "here" -> null
        else -> if (comingSoon) {
            title.releaseDate?.let { ExploreMark(exploreShortDay(it) ?: "Soon", null) }
        } else {
            null
        }
    }
}

private fun explorePosterLine(title: ExploreTitle): String = listOfNotNull(
    title.year?.toString(),
    title.score?.let { String.format(Locale.US, "%.1f", it) },
).joinToString(" · ")

/** The state's word, or null when it has none of its own. */
private fun exploreStateWord(availability: ExploreAvailability): String? = when (availability.state) {
    "asked" -> "Requested"
    "coming" -> availability.progress?.let { "Processing ${(it * 100).roundToInt()}%" } ?: "Processing"
    "release" -> exploreReleaseWord(availability.releaseDate)
    "unavailable" -> "Not available"
    "here" -> "Here now"
    else -> null
}

/** The sentence under the sheet's button, in place of the state's two words. */
private fun exploreStateLine(availability: ExploreAvailability): String? = when (availability.state) {
    "asked" -> if (availability.askedBySelf) {
        "You asked for this. You'll see it here when it arrives."
    } else {
        "Someone here asked for this."
    }
    "coming" -> if (availability.progress != null) null else "Processing"
    "release" -> exploreReleaseWord(availability.releaseDate)
    "unavailable" -> when (availability.reason?.kind) {
        "notFound" -> "No copy of this could be found."
        "declined" -> "An admin declined this title."
        else -> "Not available."
    }
    "here" -> "In a library here now."
    else -> null
}

private fun exploreDisabledWhy(availability: ExploreAvailability): String? = when (availability.disabledReason) {
    "off" -> "Your account can't request titles."
    "noDestination" -> "No library here takes this."
    "limit" -> availability.limit?.left?.let { left ->
        if (left == 0) "No requests left for now." else "$left request${if (left == 1) "" else "s"} left."
    } ?: "No requests left for now."
    "declined" -> "An admin declined this title, so it can't be requested."
    else -> null
}

private fun exploreRequestSubtitle(request: ExploreRequest): String {
    val seasons = request.scope?.seasons.orEmpty()
    val number = request.season?.number
    return when {
        request.title.ref.kind != "show" -> "Movie"
        number != null -> "Season $number"
        seasons.size == 1 -> "Season ${seasons.first()}"
        seasons.size > 1 -> "Seasons ${seasons.min()}–${seasons.max()}"
        else -> "Series"
    }
}

/** A request's one line, and whether it reads as a problem. */
private fun exploreRequestLine(request: ExploreRequest): Pair<String, Boolean> {
    val availability = request.availability
    return when (availability.state) {
        "coming" -> "Processing" to false
        "asked" -> "Requested" to false
        "release" -> exploreReleaseWord(availability.releaseDate) to false
        "unavailable" -> when (availability.reason?.kind) {
            "notFound" -> "No copy found" to true
            "declined" -> "Declined" to true
            else -> "Not available" to true
        }
        "here" -> "Available" to false
        else -> when (request.state) {
            "waiting" -> "Pending" to false
            "needsAttention" -> "Needs attention" to true
            "onTheWay" -> "Processing" to false
            "upcoming" -> "Upcoming" to false
            "here" -> "Available" to false
            "declined" -> "Declined" to true
            else -> request.state to false
        }
    }
}

private fun exploreRuntime(minutes: Int): String {
    val hours = minutes / 60
    val rest = minutes % 60
    return when {
        hours == 0 -> "$rest min"
        rest == 0 -> "$hours h"
        else -> "$hours h $rest min"
    }
}

private fun exploreDayFormatter(): DateTimeFormatter = DateTimeFormatter.ofPattern("d MMM", Locale.getDefault())

private fun exploreShortDay(day: String?): String? =
    day?.let { runCatching { LocalDate.parse(it).format(exploreDayFormatter()) }.getOrNull() }

/** "Out 12 Mar" while the day is ahead, else "Not out yet". */
private fun exploreReleaseWord(day: String?): String {
    val date = day?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return "Not out yet"
    return if (date.isAfter(LocalDate.now())) {
        "Out " + date.format(exploreDayFormatter())
    } else {
        "Not out yet"
    }
}

private fun exploreEta(seconds: Long?): String? {
    val secs = seconds ?: return null
    if (secs <= 0) return null
    val minutes = ((secs + 59) / 60).toInt()
    return when {
        minutes <= 1 -> "About a minute left"
        minutes < 60 -> "About $minutes min left"
        else -> "About ${minutes / 60} h left"
    }
}
