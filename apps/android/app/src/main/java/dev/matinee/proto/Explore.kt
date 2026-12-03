package dev.matinee.proto

import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.heightIn
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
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
import androidx.compose.material3.Checkbox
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
import androidx.compose.material.icons.outlined.ReportProblem
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.text.font.FontWeight
import java.time.OffsetDateTime
import java.time.ZoneId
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
data class ExploreRef(val kind: String, val provider: String, val providerId: String)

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
    /** A season's only: how many of its episodes have aired. */
    val episodesAired: Int = 0,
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
    val createdAt: String? = null,
    val arrivedAt: String? = null,
)

@Serializable
private data class ExploreScope(val seasons: List<Int> = emptyList())

@Serializable
private data class ExploreSeason(
    val number: Int = 0,
    val episodesHere: Int = 0,
    val episodesAired: Int = 0,
    val progress: Double? = null,
    val etaSeconds: Long? = null,
    val releaseDate: String? = null,
    val stillLooking: Boolean = false,
    val reason: ExploreReason? = null,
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
data class CatalogPick(val ref: ExploreRef, val name: String, val year: Int?, val poster: Artwork?)

@Serializable
internal data class ExplorePage(val items: List<ExploreSummary> = emptyList(), val nextPage: Int? = null)

@Serializable
internal data class ExploreDetail(
    val ref: ExploreRef,
    val name: String,
    val year: Int? = null,
    val poster: Artwork? = null,
    val backdrop: Artwork? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    val overview: String? = null,
    val runtimeMinutes: Int? = null,
    val rating: Double? = null,
    val contentRating: String? = null,
    val credits: List<Credit> = emptyList(),
    val seasons: List<ExploreDetailSeason> = emptyList(),
)

@Serializable
internal data class ExploreDetailSeason(
    val number: Int,
    val episodeCount: Int? = null,
    val airDate: String? = null,
    val availability: ExploreAvailability = ExploreAvailability(),
    /** The server's pick for a new request. */
    val selected: Boolean = false,
)

@Serializable
private data class ExploreAsked(val id: String)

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

internal fun catalogDetailKey(ref: ExploreRef): String = "catalog:${ref.provider}:${ref.providerId}"

/**
 * After a request changes: every answer that shows where a catalog title
 * stands is out of date. They're expired rather than dropped, so a screen
 * keeps showing them until the new ones come.
 */
internal fun catalogChanged() {
    Cache.expire("catalog:")
    Cache.expire("catalog-search:")
    Cache.expire("requests:")
    Cache.expire("discover:row:")
    Cache.expire("collection:")
}

internal suspend fun exploreDetail(ref: ExploreRef): ExploreDetail =
    Server.post(
        "/catalog/details",
        buildJsonObject { put("ref", Server.json.encodeToJsonElement(ref)) },
    )

internal suspend fun exploreSearch(text: String): List<ExploreSummary> =
    Server.get<ExplorePage>("/catalog/search?query=" + Uri.encode(text)).items

/** Asks for [ref], and a show's [seasons] of it, into the library the server picks; the new request's id. */
private suspend fun exploreAsk(ref: ExploreRef, seasons: List<Int>?): String =
    Server.post<ExploreAsked>(
        "/requests/ask",
        buildJsonObject {
            put("ref", Server.json.encodeToJsonElement(ref))
            seasons?.let { numbers ->
                put("scope", buildJsonObject { put("seasons", JsonArray(numbers.map { JsonPrimitive(it) })) })
            }
        },
    ).id

internal suspend fun exploreCancel(requestId: String) {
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
fun ExploreScreen(
    contentPadding: PaddingValues,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
    onSearch: () -> Unit,
) {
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
            onOpenCatalog = onOpenCatalog,
            onRequest = { sheet = it },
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
        RequestSheet(
            pick = pick,
            onDismiss = { sheet = null },
            onOpenTitle = { id ->
                sheet = null
                onOpenTitle(id)
            },
            // A request changes the requests row and the marks on every rail.
            onChanged = { refresh++ },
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
    onRequest: (CatalogPick) -> Unit,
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
                    onRequest = onRequest,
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
    onRequest: (CatalogPick) -> Unit,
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
                    val pick = CatalogPick(title.ref, title.name, title.year, title.poster)
                    ExplorePoster(
                        title = title,
                        comingSoon = rail.id == "comingSoon",
                        onClick = {
                            val library = title.title?.id
                            if (library != null) onOpenTitle(library) else onOpenCatalog(pick)
                        },
                        onRequest = { onRequest(pick) },
                    )
                }
            }
        }
    }
}

/** A 2:3 poster, with its state in the corner, or a plus while it can be asked for. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExplorePoster(title: ExploreTitle, comingSoon: Boolean, onClick: () -> Unit, onRequest: () -> Unit) {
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
                    onRequest,
                    Modifier.align(Alignment.TopEnd).padding(6.dp),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        PosterCaption(title.name, explorePosterLine(title), hasMeta = true)
    }
}

/** The web's state colours, so a request reads the same on every client. */
private object RequestTone {
    val Waiting = Color(0xFFF1BD00)
    val Upcoming = Color(0xFF00B4F0)
    val Here = Color(0xFF43C251)
    val Problem = Color(0xFFFF6367)
}

/**
 * Where a request stands, as the server says, in one filled pill: the
 * state's mark and word, and how far along while it's on its way.
 * [progress] is null for a ring that spins because nothing reports one.
 */
private class RequestBadge(
    val label: String,
    val color: Color,
    val icon: ImageVector? = null,
    val ring: Boolean = false,
    val progress: Float? = null,
)

/**
 * The card's bottom line: a plain line, or, while it's on its way, a line
 * over a wavy bar. A null [fraction] is a bar in motion with no number.
 */
private sealed interface RequestFoot {
    data class Line(val text: String) : RequestFoot

    data class Bar(val text: String?, val detail: String?, val fraction: Float?) : RequestFoot
}

/** The season asked for when it's still coming, else the title, for its progress and dates. */
private fun ExploreRequest.progress(): Double? = season?.progress ?: availability.progress

private fun ExploreRequest.releaseDate(): String? = season?.releaseDate ?: availability.releaseDate

@Composable
private fun requestBadge(request: ExploreRequest): RequestBadge {
    val primary = MaterialTheme.colorScheme.primary
    return when (request.state) {
        "needsAttention" -> RequestBadge(stringResource(R.string.explore_needs_attention), RequestTone.Problem, Icons.Outlined.ReportProblem)
        "onTheWay" -> {
            val progress = request.progress()
            RequestBadge(
                progress?.let { stringResource(R.string.explore_processing_percent, (it * 100).roundToInt()) }
                    ?: stringResource(R.string.explore_processing),
                primary,
                ring = true,
                progress = progress?.toFloat(),
            )
        }
        "upcoming" -> RequestBadge(exploreReleaseBadge(request.releaseDate()), RequestTone.Upcoming, Icons.Outlined.Event)
        "here" -> RequestBadge(stringResource(R.string.explore_available), RequestTone.Here, Icons.Filled.Check)
        "declined" -> RequestBadge(stringResource(R.string.explore_declined), RequestTone.Problem, Icons.Outlined.Block)
        else -> RequestBadge(stringResource(R.string.explore_pending), RequestTone.Waiting, Icons.Outlined.Schedule)
    }
}

/** "Out Dec 25" while the day is ahead, else just "Upcoming". */
private fun exploreReleaseBadge(day: String?): String {
    val date = day?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    return if (date != null && date.isAfter(LocalDate.now())) {
        AppText.get(R.string.explore_out_on, date.format(exploreDayFormatter()))
    } else {
        AppText.get(R.string.explore_upcoming)
    }
}

/**
 * What the card says under its badge: how far it got while it's on its
 * way, why it was declined when the admin said, when it arrived, and
 * otherwise when it was asked for.
 */
private fun requestFoot(request: ExploreRequest): RequestFoot? {
    val asked = exploreInstantDay(request.createdAt)?.let { AppText.get(R.string.explore_requested_on, it) }
    val season = request.season
    return when (request.state) {
        "onTheWay" -> {
            val progress = request.progress()
            when {
                progress != null -> RequestFoot.Bar(AppText.get(R.string.explore_downloading), exploreEta(season?.etaSeconds ?: request.availability.etaSeconds), progress.toFloat())
                season != null && season.episodesHere > 0 && season.episodesAired > 0 -> RequestFoot.Bar(
                    AppText.plural(R.plurals.explore_episodes_of, season.episodesAired, season.episodesHere, season.episodesAired),
                    null,
                    season.episodesHere.toFloat() / season.episodesAired,
                )
                season?.stillLooking == true || request.availability.stillLooking -> RequestFoot.Bar(AppText.get(R.string.explore_still_looking), null, null)
                else -> RequestFoot.Bar(asked, null, null)
            }
        }
        "here" -> (exploreInstantDay(request.arrivedAt)?.let { AppText.get(R.string.explore_arrived_on, it) } ?: asked)?.let { RequestFoot.Line(it) }
        "declined", "needsAttention" -> {
            val note = (season?.reason ?: request.availability.reason)?.note?.takeIf { it.isNotBlank() }
            (note?.let { AppText.get(R.string.explore_quoted_note, it) } ?: asked)?.let { RequestFoot.Line(it) }
        }
        else -> asked?.let { RequestFoot.Line(it) }
    }
}

/** A day from one of the server's timestamps, in the app's language: "Dec 3", "3. Dez.". */
private fun exploreInstantDay(timestamp: String?): String? = timestamp?.let {
    runCatching { OffsetDateTime.parse(it).atZoneSameInstant(ZoneId.systemDefault()).toLocalDate().format(exploreDayFormatter()) }.getOrNull()
}

/**
 * A request, laid out as the web's card: the year and what was asked for,
 * the name, and where it stands, with the poster on the right, all over
 * the title's backdrop. The backdrop fades into the card from its top left
 * corner, so the words always sit on the card's own colour. Every card in
 * the row is the same size, and the whole card opens the title.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ExploreRequestCard(request: ExploreRequest, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val card = scheme.surfaceContainerHigh
    val badge = requestBadge(request)
    val foot = requestFoot(request)
    val subtitle = exploreRequestSubtitle(request)
    val facts = listOfNotNull(request.title.year?.let { "$it · $subtitle" }, subtitle)
    val soft = if (request.backdrop != null) scheme.onSurface.copy(alpha = .85f) else scheme.onSurfaceVariant

    Box(
        Modifier.width(328.dp)
            .clip(RoundedCornerShape(24.dp))
            .background(card)
            .clickable(
                onClickLabel = stringResource(if (request.state == "here") R.string.explore_open_in_library else R.string.explore_view_request),
                onClick = onClick,
            ),
    ) {
        if (request.backdrop != null) {
            ArtImage(request.backdrop, Modifier.matchParentSize(), size = "medium")
            Box(
                Modifier.matchParentSize().background(
                    Brush.linearGradient(0f to card.copy(alpha = .5f), .75f to card, start = Offset.Zero, end = Offset.Infinite),
                ),
            )
        }
        Row(Modifier.padding(14.dp)) {
            Column(Modifier.weight(1f).height(156.dp), verticalArrangement = Arrangement.SpaceBetween) {
                Column {
                    FittingText(facts, MaterialTheme.typography.labelMedium, soft)
                    Spacer(Modifier.height(2.dp))
                    Text(
                        request.title.name,
                        style = MaterialTheme.typography.titleMedium.forNames(),
                        fontWeight = FontWeight.Bold,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(8.dp))
                    RequestBadgePill(badge)
                }
                when (foot) {
                    null -> Unit
                    is RequestFoot.Line -> Text(foot.text, style = MaterialTheme.typography.bodySmall, color = soft, maxLines = 2)
                    is RequestFoot.Bar -> Column {
                        if (foot.text != null || foot.detail != null) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(foot.text.orEmpty(), style = MaterialTheme.typography.bodySmall, color = soft, modifier = Modifier.weight(1f))
                                if (foot.detail != null) {
                                    Text(foot.detail, style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"), color = soft)
                                }
                            }
                            Spacer(Modifier.height(4.dp))
                        }
                        val fraction = foot.fraction
                        if (fraction != null) {
                            LinearWavyProgressIndicator(
                                progress = { fraction.coerceIn(0f, 1f) },
                                modifier = Modifier.fillMaxWidth(),
                                color = badge.color,
                                trackColor = scheme.surfaceContainerHighest,
                            )
                        } else {
                            LinearWavyProgressIndicator(
                                modifier = Modifier.fillMaxWidth(),
                                color = badge.color,
                                trackColor = scheme.surfaceContainerHighest,
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.width(14.dp))
            ArtImage(
                request.title.poster,
                Modifier.size(104.dp, 156.dp).shadow(6.dp, RoundedCornerShape(12.dp)).clip(RoundedCornerShape(12.dp)),
                size = "small",
            )
        }
    }
}

/** A [RequestBadge] drawn: the state's colour filled, its mark and word in near-black. */
@Composable
private fun RequestBadgePill(badge: RequestBadge) {
    val ink = Color(0xFF0E0E10)
    Row(
        Modifier.height(26.dp).clip(CircleShape).background(badge.color).padding(start = 8.dp, end = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        when {
            badge.ring && badge.progress != null -> CircularProgressIndicator(
                progress = { badge.progress.coerceIn(0f, 1f) },
                modifier = Modifier.size(14.dp),
                color = ink,
                trackColor = ink.copy(alpha = .25f),
                strokeWidth = 2.dp,
                gapSize = 0.dp,
            )
            badge.ring -> CircularProgressIndicator(modifier = Modifier.size(14.dp), color = ink, trackColor = ink.copy(alpha = .25f), strokeWidth = 2.dp)
            badge.icon != null -> Icon(badge.icon, contentDescription = null, tint = ink, modifier = Modifier.size(16.dp))
        }
        Spacer(Modifier.width(5.dp))
        Text(badge.label, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = ink, maxLines = 1)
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

/**
 * Asking for a catalog title, in a sheet: what it is, which seasons for a
 * show, and the one action the server offers. The title's page or its
 * poster said what it is, so the sheet doesn't describe it again. A
 * request that goes in closes the sheet, with an undo in the snackbar.
 * [onChanged] runs after a request changes, once [catalogChanged] has
 * expired what it changed.
 */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun RequestSheet(
    pick: CatalogPick,
    onDismiss: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onChanged: () -> Unit,
) {
    val ref = pick.ref
    var attempt by remember(ref) { mutableIntStateOf(0) }
    var busy by remember(ref) { mutableStateOf(false) }
    var failure by remember(ref) { mutableStateOf<String?>(null) }
    val detail by cached(catalogDetailKey(ref), refresh = attempt) { exploreDetail(ref) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val snackbar = LocalAppSnackbar.current
    val sendFailed = stringResource(R.string.explore_send_failed)
    val cancelFailed = stringResource(R.string.explore_cancel_failed)
    val kind = stringResource(if (ref.kind == "show") R.string.common_series else R.string.common_movie)

    val changed = {
        catalogChanged()
        onChanged()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow,
    ) {
        Column(
            Modifier.fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp)
                .navigationBarsPadding()
                .padding(bottom = 20.dp),
        ) {
            RequestSheetHeader(pick.name, pick.poster, listOfNotNull(pick.year?.toString(), kind).joinToString(" · "))
            Spacer(Modifier.height(20.dp))
            val loaded = detail
            when {
                // The title shows at once; the action fills in under it.
                loaded == null -> Box(Modifier.fillMaxWidth().height(56.dp), contentAlignment = Alignment.Center) { LoadingIndicator() }
                loaded.isFailure -> ExploreSheetProblem(
                    message = peopleMessage(loaded.exceptionOrNull(), stringResource(R.string.explore_title_failed)),
                    onRetry = { attempt++ },
                )
                else -> loaded.getOrNull()?.let { found ->
                    RequestSheetBody(
                        detail = found,
                        busy = busy,
                        failure = failure,
                        onAsk = { seasons ->
                            busy = true
                            failure = null
                            scope.launch {
                                try {
                                    val id = exploreAsk(found.ref, seasons)
                                    changed()
                                    snackbar.show(
                                        AppText.get(R.string.explore_asked_named, found.name),
                                        action = AppText.get(R.string.explore_undo),
                                    ) {
                                        runCatching { exploreCancel(id) }.onSuccess { changed() }
                                    }
                                    sheetState.hide()
                                    onDismiss()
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
                                        changed()
                                        attempt++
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
}

/**
 * Where a request stands, when it stands anywhere: asked, on its way with
 * how far, out later, or not to be had, and the note that came with a
 * no. Each part ends with its own space under it.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun RequestState(availability: ExploreAvailability) {
    val scheme = MaterialTheme.colorScheme
    exploreStateLine(availability)?.takeIf { availability.state != "here" || availability.libraryTitleId == null }?.let {
        Text(
            it,
            style = MaterialTheme.typography.bodyMedium,
            color = if (availability.state == "unavailable") scheme.error else scheme.onSurfaceVariant,
        )
        Spacer(Modifier.height(12.dp))
    }
    val progress = availability.progress?.toFloat()
    if (availability.state == "coming") {
        if (progress != null) {
            LinearWavyProgressIndicator(
                progress = { progress },
                modifier = Modifier.fillMaxWidth(),
                color = scheme.tertiary,
                trackColor = scheme.surfaceContainerHighest,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                listOfNotNull("${(progress * 100).roundToInt()}%", exploreEta(availability.etaSeconds)).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        } else {
            LinearWavyProgressIndicator(Modifier.fillMaxWidth(), color = scheme.tertiary, trackColor = scheme.surfaceContainerHighest)
        }
        Spacer(Modifier.height(12.dp))
    }
    availability.reason?.note?.takeIf { it.isNotBlank() }?.let {
        Text(stringResource(R.string.explore_quoted_note, it), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        Spacer(Modifier.height(12.dp))
    }
}

/** The title, small: its poster, its name, and its year and kind. */
@Composable
private fun RequestSheetHeader(name: String, poster: Artwork?, line: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        ArtImage(poster, Modifier.size(56.dp, 84.dp).clip(RoundedCornerShape(10.dp)))
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f)) {
            Text(
                name,
                // Whole words: a name broken at a syllable read badly at this size.
                style = MaterialTheme.typography.titleLarge.copy(
                    lineBreak = androidx.compose.ui.text.style.LineBreak.Heading,
                    hyphens = androidx.compose.ui.text.style.Hyphens.None,
                ),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(2.dp))
            Text(line, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun RequestSheetBody(
    detail: ExploreDetail,
    busy: Boolean,
    failure: String?,
    onAsk: (seasons: List<Int>?) -> Unit,
    onCancel: () -> Unit,
    onOpenTitle: (String) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val availability = detail.availability
    val show = detail.ref.kind == "show"
    val library = availability.libraryTitleId
    // The server's pick as the sheet opens; a later change to a season's state doesn't undo a tick.
    var picked by remember(detail.ref) {
        mutableStateOf(detail.seasons.filter { it.selected && it.availability.askable }.map { it.number }.toSet())
    }

    RequestState(availability)

    // A show's seasons, ticked as the server suggests. One already here or asked for says so instead.
    if (show && availability.askable && detail.seasons.isNotEmpty()) {
        Text(stringResource(R.string.explore_seasons_label), style = MaterialTheme.typography.labelLarge, color = scheme.onSurfaceVariant)
        Spacer(Modifier.height(4.dp))
        detail.seasons.forEach { season ->
            val open = season.availability.askable
            val on = season.number in picked
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .then(
                        if (open) {
                            Modifier.toggleable(value = on, role = androidx.compose.ui.semantics.Role.Checkbox) { checked ->
                                picked = if (checked) picked + season.number else picked - season.number
                            }
                        } else {
                            Modifier
                        },
                    ),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (open) {
                    Checkbox(checked = on, onCheckedChange = null, modifier = Modifier.padding(horizontal = 12.dp))
                } else {
                    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) {
                        Icon(Icons.Filled.Check, contentDescription = null, tint = scheme.onSurfaceVariant, modifier = Modifier.size(18.dp))
                    }
                }
                Text(
                    seasonLabel(season.number),
                    style = MaterialTheme.typography.bodyLarge,
                    color = if (open) scheme.onSurface else scheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    if (open) seasonDetail(season) else exploreStateWord(season.availability) ?: stringResource(R.string.explore_not_offered),
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                    modifier = Modifier.padding(end = 4.dp),
                )
            }
        }
        Spacer(Modifier.height(12.dp))
    }

    exploreDisabledWhy(availability)?.let {
        Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        Spacer(Modifier.height(12.dp))
    }

    when {
        availability.askable -> Button(
            onClick = {
                onAsk(if (show) detail.seasons.map { it.number }.filter { it in picked } else null)
            },
            enabled = !busy && availability.disabledReason == null && (!show || picked.isNotEmpty()),
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
        ) {
            Text(
                when {
                    busy -> stringResource(R.string.explore_sending)
                    show -> askSeasonsLabel(detail.seasons.map { it.number }.filter { it in picked })
                    else -> stringResource(R.string.explore_request)
                },
                style = MaterialTheme.typography.titleMedium,
            )
        }
        availability.action == "cancel" -> FilledTonalButton(
            onClick = onCancel,
            enabled = !busy && availability.requestId != null,
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
        ) {
            Text(
                stringResource(if (busy) R.string.explore_cancelling else R.string.explore_cancel_request),
                style = MaterialTheme.typography.titleMedium,
            )
        }
    }

    // Already in a library, wholly or in part: the way there.
    if (library != null) {
        if (availability.askable || availability.action == "cancel") {
            TextButton(onClick = { onOpenTitle(library) }, modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
                Text(stringResource(R.string.explore_open_in_library))
            }
        } else {
            FilledTonalButton(onClick = { onOpenTitle(library) }, modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp)) {
                Text(stringResource(R.string.explore_open_in_library), style = MaterialTheme.typography.titleMedium)
            }
        }
    }

    failure?.let {
        Spacer(Modifier.height(10.dp))
        Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.error)
    }
}

internal fun seasonLabel(number: Int): String =
    if (number == 0) AppText.get(R.string.title_specials) else AppText.get(R.string.explore_season, number)

/** "12 episodes", "Airing · 3 of 12", or when it comes out, as the web's season rows say. */
internal fun seasonDetail(season: ExploreDetailSeason): String {
    val aired = season.availability.episodesAired
    val count = season.episodeCount ?: 0
    return when {
        aired == 0 && count > 0 -> exploreReleaseWord(season.airDate)
        count > aired && aired > 0 -> AppText.get(R.string.explore_season_airing, aired, count)
        else -> AppText.plural(R.plurals.title_episode_count, count, count)
    }
}

/** "Request season 2", "Request 3 seasons", or "Pick a season" while none is ticked. */
private fun askSeasonsLabel(numbers: List<Int>): String = when {
    numbers.isEmpty() -> AppText.get(R.string.explore_pick_season)
    numbers.size == 1 && numbers.first() == 0 -> AppText.get(R.string.explore_ask_specials)
    numbers.size == 1 -> AppText.get(R.string.explore_ask_season, numbers.first())
    else -> AppText.plural(R.plurals.explore_ask_seasons, numbers.size, numbers.size)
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

private fun explorePosterLine(title: ExploreTitle): String = title.year?.toString().orEmpty()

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

/** The sentence for where a request stands, in place of the state's two words. */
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

internal fun exploreDisabledWhy(availability: ExploreAvailability): String? = when (availability.disabledReason) {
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
