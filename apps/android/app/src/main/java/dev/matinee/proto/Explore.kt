package dev.matinee.proto

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.Downloading
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Event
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
import androidx.compose.ui.res.stringResource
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
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.foundation.layout.fillMaxHeight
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
import kotlin.math.roundToInt

/*
 * Explore: the catalog past the library. What's popular, what's coming,
 * what the server thinks you'd like, and what you've asked it to get.
 * The server decides every state and every action; this screen only shows
 * them, and sends the one action the server offers.
 */

// ---- What /discover, /requests and /catalog answer. Only what this screen uses. ----

@Serializable
internal data class ExploreRails(
    val enabled: Boolean = false,
    val requests: String? = null,
    val rails: List<ExploreRail> = emptyList(),
)

@Serializable
internal data class ExploreRail(
    val id: String,
    val seed: ExploreSeed? = null,
)

@Serializable
internal data class ExploreSeed(val ref: ExploreRef, val name: String)

@Serializable
internal data class ExploreRef(val kind: String, val provider: String, val providerId: String)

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
internal data class ExploreAvailability(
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
) {
    /** Whether the server lets this viewer ask for it, or add it straight away. */
    val askable: Boolean get() = action == "ask" || action == "add"
}

@Serializable
internal data class ExploreReason(val kind: String = "declined", val note: String? = null)

@Serializable
internal data class ExploreLimit(val left: Int = 0, val resetsAt: String? = null)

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
internal data class ExploreSummary(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
)

/** A catalog title picked from a row, with what the row already knew, so its sheet opens with it. */
internal data class CatalogPick(val ref: ExploreRef, val name: String, val year: Int?, val poster: Artwork?)

@Serializable
internal data class ExplorePage(val items: List<ExploreSummary> = emptyList(), val nextPage: Int? = null)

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

internal suspend fun exploreSearch(text: String): List<ExploreSummary> =
    Server.get<ExplorePage>("/catalog/search?query=" + Uri.encode(text)).items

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

/** Whether the server has Discover on for you, from the same answer the Explore tab uses. */
@Composable
fun catalogEnabled(): Boolean {
    val rails by cached("discover:rails") { Server.get<ExploreRails>("/discover/rails") }
    return rails?.getOrNull()?.enabled == true
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
fun ExploreScreen(contentPadding: PaddingValues, onOpenTitle: (String) -> Unit, onSearch: () -> Unit) {
    var attempt by remember { mutableIntStateOf(0) }
    var refresh by remember { mutableIntStateOf(0) }
    var sheet by remember { mutableStateOf<CatalogPick?>(null) }

    val rails by cached("discover:rails", refresh = attempt) { Server.get<ExploreRails>("/discover/rails") }
    val catalogue = rails?.getOrNull()

    // The requests have their own fetch, so they still show when a row is slow.
    val asks = catalogue?.requests != null
    val requests by cached(if (asks) "requests:mine" else "requests:off", refresh = attempt to refresh) {
        if (asks) exploreRequests() else ExploreRequestPage()
    }

    val header = @Composable { ExploreHeader(onSearch = onSearch) }
    when {
        catalogue != null && catalogue.enabled -> ExploreFeed(
            catalogue = catalogue,
            requests = requests,
            contentPadding = contentPadding,
            refresh = refresh,
            header = header,
            onRetry = { refresh++ },
            onOpenTitle = onOpenTitle,
            onOpenCatalog = { sheet = it },
        )
        else -> Column(Modifier.fillMaxSize()) {
            header()
            Box(Modifier.fillMaxWidth().weight(1f)) {
                when {
                    rails == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        LoadingIndicator()
                    }
                    catalogue == null -> ExploreProblem(
                        message = peopleMessage(rails?.exceptionOrNull(), stringResource(R.string.explore_unreachable)),
                        onRetry = { attempt++ },
                    )
                    else -> ExploreOff(onSearch = onSearch)
                }
            }
        }
    }

    sheet?.let { pick ->
        ExploreDetailSheet(
            pick = pick,
            onDismiss = { sheet = null },
            onOpenTitle = { id ->
                sheet = null
                onOpenTitle(id)
            },
            onChanged = {
                // A request changes the requests row and the marks on every rail.
                Cache.drop("requests:")
                Cache.drop("discover:row:")
                Cache.drop("catalog-search:")
                refresh++
            },
        )
    }
}

/** "Explore" and the search pill. It scrolls away with the feed. */
@Composable
private fun ExploreHeader(onSearch: () -> Unit) {
    Column(Modifier.fillMaxWidth().statusBarsPadding().padding(bottom = 8.dp)) {
        Row(
            Modifier.fillMaxWidth().height(64.dp).padding(start = 16.dp, end = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.explore_title), style = MaterialTheme.typography.headlineLarge, modifier = Modifier.weight(1f))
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
                    stringResource(R.string.explore_search_pill),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}

/** The requests row, then every rail the server sent, in its order. */
@Composable
private fun ExploreFeed(
    catalogue: ExploreRails,
    requests: Result<ExploreRequestPage>?,
    contentPadding: PaddingValues,
    refresh: Int,
    header: @Composable () -> Unit,
    onRetry: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    val requestItems = requests?.getOrNull()?.items.orEmpty()
    val list = rememberLazyListState()
    Box(Modifier.fillMaxSize()) {
    LazyColumn(
        state = list,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = contentPadding.calculateBottomPadding() + 24.dp),
    ) {
        item(key = "header") { header() }
        if (requests?.isFailure == true || requestItems.isNotEmpty()) {
            item(key = "requests-header") { SectionHeader(stringResource(R.string.explore_your_requests), onMore = null) }
            item(key = "requests-row") {
                when {
                    requests == null -> ExploreRailLoading()
                    requests.isFailure -> ExploreInlineError(
                        message = peopleMessage(requests.exceptionOrNull(), stringResource(R.string.explore_requests_failed)),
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
                                    if (library != null) onOpenTitle(library) else onOpenCatalog(CatalogPick(request.title.ref, request.title.name, request.title.year, request.title.poster))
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
                    stringResource(R.string.explore_nothing_to_suggest),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 40.dp),
                )
            }
        }
    }
    StatusBarScrim(list)
    }
}

/** One rail: its heading, then its posters, a fresh fetch, or its own error. */
@Composable
private fun ExploreRailSection(
    rail: ExploreRail,
    refresh: Int,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    var attempt by remember { mutableIntStateOf(0) }
    val row by cached("discover:row:" + exploreRailKey(rail), refresh = refresh to attempt) { exploreRow(rail) }
    val titles = row?.getOrNull()
    // A row whose titles are all in the library has nothing left to show.
    if (row != null && titles.isNullOrEmpty()) return

    Column(Modifier.fillMaxWidth()) {
        Spacer(Modifier.height(8.dp))
        val seed = rail.seed
        if (rail.id == "becauseWatched" && seed != null) {
            SectionHeader(seed.name, overline = stringResource(R.string.explore_because_watched_overline))
        } else {
            SectionHeader(exploreRailHeading(rail))
        }
        when {
            row == null -> ExploreRailLoading()
            titles == null -> ExploreInlineError(
                message = peopleMessage(row?.exceptionOrNull(), stringResource(R.string.explore_row_failed)),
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
                            if (library != null) onOpenTitle(library) else onOpenCatalog(CatalogPick(title.ref, title.name, title.year, title.poster))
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
                    onClickLabel = stringResource(if (title.title != null) R.string.explore_open_in_library else R.string.explore_view_details),
                    onClick = onClick,
                ),
        ) {
            ArtImage(title.poster, Modifier.matchParentSize())
            when {
                mark != null -> ExploreBadge(mark, Modifier.align(Alignment.TopEnd).padding(6.dp))
                title.availability.askable -> CatalogPlus(
                    title.name,
                    onClick,
                    Modifier.align(Alignment.TopEnd).padding(6.dp),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        PosterCaption(title.name, explorePosterLine(title), hasMeta = true)
    }
}

/**
 * Where a request is on its way: asked, being fetched, here. The card's
 * bottom slot always shows one of these, so no state leaves it empty.
 */
private sealed interface RequestSlot {
    /** A stage bar: [done] of three steps finished, and whether the next one is under way. */
    data class Stage(val label: String, val detail: String?, val done: Int, val moving: Boolean, val quiet: Boolean = false) : RequestSlot

    /** A real number: a download's percent, or a season's episodes so far. */
    data class Progress(val label: String, val detail: String?, val fraction: Float) : RequestSlot

    data object Ready : RequestSlot

    data class Problem(val label: String, val note: String) : RequestSlot
}

private fun exploreRequestSlot(request: ExploreRequest): RequestSlot {
    val availability = request.availability
    val (label, problem) = exploreRequestLine(request)
    val season = request.season
    val progress = availability.progress
    // The requested season's own state comes first: a show can be in the
    // library while the season asked for is still on its way.
    val state = availability.state.takeIf { it != "none" } ?: when (request.state) {
        "here" -> "here"
        "onTheWay" -> "coming"
        "upcoming" -> "release"
        else -> "asked"
    }
    return when {
        problem -> RequestSlot.Problem(
            label,
            availability.reason?.note?.takeIf { it.isNotBlank() }?.let { AppText.get(R.string.explore_quoted_note, it) } ?: AppText.get(R.string.explore_tap_for_details),
        )
        state == "here" -> RequestSlot.Ready
        state == "coming" && progress != null -> RequestSlot.Progress(
            AppText.get(R.string.explore_downloading),
            listOfNotNull("${(progress * 100).roundToInt()}%", exploreEta(availability.etaSeconds)).joinToString(" · "),
            progress.toFloat(),
        )
        state == "coming" && season != null && season.episodesHere > 0 && season.episodesAired > 0 -> RequestSlot.Progress(
            AppText.get(R.string.explore_processing),
            AppText.plural(R.plurals.explore_episodes_of, season.episodesAired, season.episodesHere, season.episodesAired),
            season.episodesHere.toFloat() / season.episodesAired,
        )
        state == "coming" -> RequestSlot.Stage(
            AppText.get(R.string.explore_processing),
            when {
                availability.stillLooking -> AppText.get(R.string.explore_still_looking)
                season != null && season.episodesAired > 0 -> AppText.plural(R.plurals.explore_episodes, season.episodesAired, season.episodesAired)
                else -> null
            },
            done = 1,
            moving = true,
        )
        state == "release" ->
            RequestSlot.Stage(AppText.get(R.string.explore_upcoming), exploreShortDay(availability.releaseDate)?.let { AppText.get(R.string.explore_out_on, it) }, done = 1, moving = false, quiet = true)
        else -> RequestSlot.Stage(AppText.get(R.string.explore_requested), null, done = 1, moving = false)
    }
}

/**
 * A request, always the same size: poster, name, what was asked for, and a
 * bottom slot that shows where it is. Every card in the row lines up at the
 * same top and bottom.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExploreRequestCard(request: ExploreRequest, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val slot = exploreRequestSlot(request)

    Row(
        Modifier.width(288.dp)
            .height(116.dp)
            .clip(RoundedCornerShape(20.dp))
            .background(scheme.surfaceContainerHigh)
            .clickable(onClickLabel = stringResource(if (slot == RequestSlot.Ready) R.string.explore_open_in_library else R.string.explore_view_request), onClick = onClick)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ArtImage(
            request.title.poster ?: request.backdrop,
            Modifier.size(60.dp, 92.dp).clip(RoundedCornerShape(10.dp)),
            size = "thumb",
        )
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f).height(92.dp), verticalArrangement = Arrangement.SpaceBetween) {
            Column {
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
            }
            when (slot) {
                RequestSlot.Ready -> Row(
                    Modifier.height(32.dp).clip(CircleShape).background(scheme.primaryContainer).padding(start = 10.dp, end = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = scheme.onPrimaryContainer, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.explore_watch_now), style = MaterialTheme.typography.labelLarge, color = scheme.onPrimaryContainer)
                }
                is RequestSlot.Problem -> Column {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.size(8.dp).clip(CircleShape).background(scheme.error))
                        Spacer(Modifier.width(6.dp))
                        Text(slot.label, style = MaterialTheme.typography.labelLarge, color = scheme.error, maxLines = 1)
                    }
                    Text(
                        slot.note,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                is RequestSlot.Progress -> Column {
                    SlotLine(slot.label, slot.detail, scheme.tertiary)
                    Spacer(Modifier.height(6.dp))
                    LinearWavyProgressIndicator(
                        progress = { slot.fraction.coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth(),
                        color = scheme.tertiary,
                        trackColor = scheme.surfaceContainerHighest,
                    )
                }
                is RequestSlot.Stage -> Column {
                    val tone = when {
                        slot.quiet -> scheme.onSurfaceVariant
                        slot.moving -> scheme.tertiary
                        else -> scheme.secondary
                    }
                    SlotLine(slot.label, slot.detail, tone)
                    Spacer(Modifier.height(8.dp))
                    StageBar(done = slot.done, moving = slot.moving, color = tone)
                }
            }
        }
    }
}

@Composable
private fun SlotLine(label: String, detail: String?, tone: Color) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = tone, maxLines = 1, modifier = Modifier.weight(1f))
        if (detail != null) {
            Text(
                detail,
                style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
    }
}

/** Three steps, requested, processing, here: finished ones filled, the one under way sweeping. */
@Composable
private fun StageBar(done: Int, moving: Boolean, color: Color) {
    val track = MaterialTheme.colorScheme.surfaceContainerHighest
    // A band of light moving back and forth inside the step, over a tint that
    // stays, so the step under way never looks empty on any frame.
    val sweep by rememberInfiniteTransition(label = "stage").animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1100), androidx.compose.animation.core.RepeatMode.Reverse),
        label = "sweep",
    )
    Row(Modifier.fillMaxWidth().height(6.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        repeat(3) { index ->
            val step = Modifier.weight(1f).fillMaxHeight().clip(CircleShape)
            when {
                index < done -> Box(step.background(color))
                index == done && moving -> Box(
                    step.drawBehind {
                        drawRect(track)
                        drawRect(color.copy(alpha = .28f))
                        val band = size.width * .7f
                        val start = (size.width - band) * sweep
                        drawRect(
                            Brush.horizontalGradient(
                                listOf(Color.Transparent, color.copy(alpha = .9f), Color.Transparent),
                                startX = start,
                                endX = start + band,
                            ),
                        )
                    },
                )
                else -> Box(step.background(track))
            }
        }
    }
}

/** A catalog poster's corner: its state, or a plus while it can be asked for. */
@Composable
internal fun CatalogCorner(
    availability: ExploreAvailability,
    name: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val mark = availabilityMark(availability)
    when {
        mark != null -> ExploreBadge(mark, modifier)
        availability.askable -> CatalogPlus(name, onClick, modifier)
    }
}

@Composable
private fun CatalogPlus(name: String, onClick: () -> Unit, modifier: Modifier = Modifier) {
    Surface(
        onClick = onClick,
        modifier = modifier.size(30.dp),
        shape = CircleShape,
        color = Color(0xCC0E0E10),
        contentColor = Color.White,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(Icons.Filled.Add, contentDescription = stringResource(R.string.explore_request_named, name), modifier = Modifier.size(18.dp))
        }
    }
}

/** The state bit on a poster, or, while the coming-soon rail has no state yet, its day. */
@Composable
private fun ExploreBadge(mark: ExploreMark, modifier: Modifier = Modifier) {
    val container = if (mark.strong) MaterialTheme.colorScheme.primary else Color(0xCC0E0E10)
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

/** The catalog details in a sheet, with the one action the server offers for them. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun ExploreDetailSheet(
    pick: CatalogPick,
    onDismiss: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onChanged: () -> Unit,
) {
    val ref = pick.ref
    var attempt by remember(ref) { mutableIntStateOf(0) }
    var busy by remember(ref) { mutableStateOf(false) }
    var failure by remember(ref) { mutableStateOf<String?>(null) }
    val detailKey = "catalog:${ref.provider}:${ref.providerId}"
    val detail by cached(detailKey, refresh = attempt) { exploreDetail(ref) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val sendFailed = stringResource(R.string.explore_send_failed)
    val cancelFailed = stringResource(R.string.explore_cancel_failed)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        val loaded = detail
        when {
            // What the row knew shows at once; the rest fills in under it.
            loaded == null -> Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
                Row {
                    ArtImage(pick.poster, Modifier.size(88.dp, 132.dp).clip(RoundedCornerShape(14.dp)), size = "medium")
                    Spacer(Modifier.width(16.dp))
                    Column(Modifier.weight(1f)) {
                        Text(pick.name, style = MaterialTheme.typography.headlineSmall.forNames(), maxLines = 3, overflow = TextOverflow.Ellipsis)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            listOfNotNull(pick.year?.toString(), stringResource(if (ref.kind == "show") R.string.common_series else R.string.common_movie)).joinToString(" · "),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                Box(Modifier.fillMaxWidth().height(160.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
            }
            loaded.isFailure -> ExploreSheetProblem(
                message = peopleMessage(loaded.exceptionOrNull(), stringResource(R.string.explore_title_failed)),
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
                                Cache.drop(detailKey)
                                attempt++
                                onChanged()
                            } catch (cancelled: CancellationException) {
                                throw cancelled
                            } catch (failed: Exception) {
                                failure = peopleMessage(failed, sendFailed)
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
                                    Cache.drop(detailKey)
                                    attempt++
                                    onChanged()
                                } catch (cancelled: CancellationException) {
                                    throw cancelled
                                } catch (failed: Exception) {
                                    failure = peopleMessage(failed, cancelFailed)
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
        stringResource(if (detail.ref.kind == "show") R.string.common_series else R.string.common_movie),
        detail.runtimeMinutes?.let(::formatMinutes),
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
                    style = MaterialTheme.typography.headlineSmall.forNames(),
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
                            oneDecimal(rating),
                            style = MaterialTheme.typography.labelLarge,
                            color = Brand.Sun,
                        )
                        detail.contentRating?.let {
                            Spacer(Modifier.width(10.dp))
                            Text(
                                it,
                                style = MaterialTheme.typography.labelMedium,
                                color = scheme.onSurfaceVariant,
                                modifier = Modifier
                                    .border(1.dp, scheme.outline, RoundedCornerShape(4.dp))
                                    .padding(horizontal = 5.dp, vertical = 1.dp),
                            )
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
                Text(stringResource(if (busy) R.string.explore_sending else R.string.explore_request))
            }
            "cancel" -> FilledTonalButton(
                onClick = onCancel,
                enabled = !busy && availability.requestId != null,
                modifier = Modifier.fillMaxWidth().height(56.dp),
            ) {
                Icon(Icons.Outlined.Schedule, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(stringResource(if (busy) R.string.explore_cancelling else R.string.explore_cancel_request))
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
            Text(stringResource(R.string.explore_quoted_note, it), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }

        if (library != null) {
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = { onOpenTitle(library) }) { Text(stringResource(R.string.explore_open_in_library)) }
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
            stringResource(R.string.explore_off_title),
            style = MaterialTheme.typography.titleLarge,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(8.dp))
        Text(
            stringResource(R.string.explore_off_hint),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(20.dp))
        Button(onClick = onSearch) {
            Icon(Icons.Filled.Search, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text(stringResource(R.string.explore_search_library))
        }
    }
}

/** A row's shape in grey, breathing, while its posters are on their way. */
@Composable
private fun ExploreRailLoading() {
    val alpha by rememberInfiniteTransition(label = "rail").animateFloat(
        initialValue = .45f,
        targetValue = .9f,
        animationSpec = infiniteRepeatable(tween(700), androidx.compose.animation.core.RepeatMode.Reverse),
        label = "alpha",
    )
    val tone = MaterialTheme.colorScheme.surfaceContainerHigh
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp).graphicsLayer { this.alpha = alpha },
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        repeat(3) {
            Column(Modifier.width(132.dp)) {
                Box(Modifier.size(132.dp, 198.dp).clip(RoundedCornerShape(12.dp)).background(tone))
                Spacer(Modifier.height(8.dp))
                Box(Modifier.width(96.dp).height(12.dp).clip(CircleShape).background(tone))
                Spacer(Modifier.height(6.dp))
                Box(Modifier.width(56.dp).height(10.dp).clip(CircleShape).background(tone))
            }
        }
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
        TextButton(onClick = onRetry) { Text(stringResource(R.string.common_try_again)) }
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
            message ?: stringResource(R.string.explore_unreachable),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(16.dp))
        Button(onClick = onRetry) { Text(stringResource(R.string.common_try_again)) }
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
        Button(onClick = onRetry) { Text(stringResource(R.string.common_try_again)) }
    }
}

// ---- Words and small pieces of arithmetic. The server's state is the truth; these only name it. ----

private data class ExploreMark(val text: String, val icon: ImageVector?, val strong: Boolean = false)

private fun exploreRailKey(rail: ExploreRail): String =
    rail.id + ":" + rail.seed?.ref?.providerId.orEmpty()

private fun exploreRailHeading(rail: ExploreRail): String = when (rail.id) {
    "forYou" -> AppText.get(R.string.explore_rail_for_you)
    "becauseWatched" -> rail.seed?.let { AppText.get(R.string.explore_because_watched_named, it.name) } ?: AppText.get(R.string.explore_because_watched)
    "popularFilms" -> AppText.get(R.string.explore_rail_popular_movies)
    "popularShows" -> AppText.get(R.string.explore_rail_popular_shows)
    "comingSoon" -> AppText.get(R.string.explore_rail_coming_soon)
    else -> rail.id
}

private fun exploreMark(title: ExploreTitle, comingSoon: Boolean): ExploreMark? {
    if (title.title != null) return ExploreMark(AppText.get(R.string.explore_in_library), Icons.Filled.Check, strong = true)
    availabilityMark(title.availability)?.let { return it }
    val waiting = title.availability.state != "unavailable" && title.availability.state != "here"
    return if (comingSoon && waiting) title.releaseDate?.let { ExploreMark(exploreShortDay(it) ?: AppText.get(R.string.explore_soon), null) } else null
}

/** The mark for where a catalog title stands, when it stands anywhere yet. */
private fun availabilityMark(availability: ExploreAvailability): ExploreMark? = when (availability.state) {
    "asked" -> ExploreMark(AppText.get(R.string.explore_requested), Icons.Outlined.Schedule)
    "coming" -> ExploreMark(
        availability.progress?.let { "${(it * 100).roundToInt()}%" } ?: AppText.get(R.string.explore_processing),
        Icons.Outlined.Downloading,
    )
    "release" -> ExploreMark(exploreShortDay(availability.releaseDate) ?: AppText.get(R.string.explore_soon), null)
    else -> null
}

private fun explorePosterLine(title: ExploreTitle): String = listOfNotNull(
    title.year?.toString(),
    title.score?.let { oneDecimal(it) },
).joinToString(" · ")

/** The state's word, or null when it has none of its own. */
internal fun exploreStateWord(availability: ExploreAvailability): String? = when (availability.state) {
    "asked" -> AppText.get(R.string.explore_requested)
    "coming" -> availability.progress?.let { AppText.get(R.string.explore_processing_percent, (it * 100).roundToInt()) }
        ?: AppText.get(R.string.explore_processing)
    "release" -> exploreReleaseWord(availability.releaseDate)
    "unavailable" -> AppText.get(R.string.explore_not_available)
    "here" -> AppText.get(R.string.explore_in_library)
    else -> null
}

/** The sentence under the sheet's button, in place of the state's two words. */
private fun exploreStateLine(availability: ExploreAvailability): String? = when (availability.state) {
    "asked" -> if (availability.askedBySelf) {
        AppText.get(R.string.explore_line_requested_self)
    } else {
        AppText.get(R.string.explore_line_requested_other)
    }
    "coming" -> if (availability.progress != null) null else AppText.get(R.string.explore_processing)
    "release" -> exploreReleaseWord(availability.releaseDate)
    "unavailable" -> when (availability.reason?.kind) {
        "notFound" -> AppText.get(R.string.explore_line_not_found)
        "declined" -> AppText.get(R.string.explore_line_declined)
        else -> AppText.get(R.string.explore_line_not_available)
    }
    "here" -> AppText.get(R.string.explore_line_in_library)
    else -> null
}

private fun exploreDisabledWhy(availability: ExploreAvailability): String? = when (availability.disabledReason) {
    "off" -> AppText.get(R.string.explore_why_off)
    "noDestination" -> AppText.get(R.string.explore_why_no_destination)
    "limit" -> availability.limit?.left?.let { left ->
        if (left == 0) AppText.get(R.string.explore_why_no_requests_left) else AppText.plural(R.plurals.explore_why_requests_left, left, left)
    } ?: AppText.get(R.string.explore_why_no_requests_left)
    "declined" -> AppText.get(R.string.explore_why_declined)
    else -> null
}

private fun exploreRequestSubtitle(request: ExploreRequest): String {
    val seasons = request.scope?.seasons.orEmpty()
    val number = request.season?.number
    return when {
        request.title.ref.kind != "show" -> AppText.get(R.string.common_movie)
        number != null -> AppText.get(R.string.explore_season, number)
        seasons.size == 1 -> AppText.get(R.string.explore_season, seasons.first())
        seasons.size > 1 -> AppText.get(R.string.explore_seasons_range, seasons.min(), seasons.max())
        else -> AppText.get(R.string.common_series)
    }
}

/** A request's one line, and whether it reads as a problem. */
private fun exploreRequestLine(request: ExploreRequest): Pair<String, Boolean> {
    val availability = request.availability
    return when (availability.state) {
        "coming" -> AppText.get(R.string.explore_processing) to false
        "asked" -> AppText.get(R.string.explore_requested) to false
        "release" -> exploreReleaseWord(availability.releaseDate) to false
        "unavailable" -> when (availability.reason?.kind) {
            "notFound" -> AppText.get(R.string.explore_no_copy_found) to true
            "declined" -> AppText.get(R.string.explore_declined) to true
            else -> AppText.get(R.string.explore_not_available) to true
        }
        "here" -> AppText.get(R.string.explore_available) to false
        else -> when (request.state) {
            "waiting" -> AppText.get(R.string.explore_pending) to false
            "needsAttention" -> AppText.get(R.string.explore_needs_attention) to true
            "onTheWay" -> AppText.get(R.string.explore_processing) to false
            "upcoming" -> AppText.get(R.string.explore_upcoming) to false
            "here" -> AppText.get(R.string.explore_available) to false
            "declined" -> AppText.get(R.string.explore_declined) to true
            else -> request.state to false
        }
    }
}

/** A short day in the app's language: "Mar 12", "12. März". */
internal fun exploreDayFormatter(): DateTimeFormatter =
    DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(AppLocale, "MMMd"), AppLocale)

private fun exploreShortDay(day: String?): String? =
    day?.let { runCatching { LocalDate.parse(it).format(exploreDayFormatter()) }.getOrNull() }

/** "Out Mar 12" while the day is ahead, else "Not out yet". */
internal fun exploreReleaseWord(day: String?): String {
    val date = day?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return AppText.get(R.string.explore_not_out_yet)
    return if (date.isAfter(LocalDate.now())) {
        AppText.get(R.string.explore_out_on, date.format(exploreDayFormatter()))
    } else {
        AppText.get(R.string.explore_not_out_yet)
    }
}

private fun exploreEta(seconds: Long?): String? {
    val secs = seconds ?: return null
    if (secs <= 0) return null
    val minutes = ((secs + 59) / 60).toInt()
    return when {
        minutes <= 1 -> timeLeft(1)
        else -> timeLeft(minutes)
    }
}
