package dev.matinee.tv

import androidx.compose.foundation.background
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Card
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Text
import dev.matinee.core.AppLocale
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.CatalogPick
import dev.matinee.core.ExploreAvailability
import dev.matinee.core.ExploreRail
import dev.matinee.core.ExploreRails
import dev.matinee.core.ExploreRequest
import dev.matinee.core.ExploreRequestPage
import dev.matinee.core.ExploreTitle
import dev.matinee.core.MatineePalette
import dev.matinee.core.cached
import dev.matinee.core.exploreRails
import dev.matinee.core.exploreRequests
import dev.matinee.core.exploreRow
import dev.matinee.core.peopleMessage
import dev.matinee.core.timeLeft
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import kotlin.math.roundToInt
import dev.matinee.core.R as CoreR

/** The Explore tab: your requests and the Discover rails. */
@Composable
fun ExploreScreen(onOpenTitle: (String) -> Unit, onOpenCatalog: (CatalogPick) -> Unit, onOpenSearch: (() -> Unit)? = null) {
    var reload by remember { mutableIntStateOf(0) }
    var refresh by remember { mutableIntStateOf(0) }

    val rails by cached("discover:rails", refresh = reload) { exploreRails() }
    val catalogue = rails?.getOrNull()

    // The requests have their own fetch, so they still show when a rail is slow.
    val asks = catalogue?.requests != null
    val requests by cached(if (asks) "requests:mine" else "requests:off", refresh = reload to refresh) {
        if (asks) exploreRequests() else ExploreRequestPage()
    }

    // Back from a title page, a request may have changed: what it made out of date loads again
    // behind what shows.
    val active = LocalTvPageActive.current
    var wasCovered by remember { mutableStateOf(false) }
    LaunchedEffect(active) {
        if (!active) {
            wasCovered = true
        } else if (wasCovered) {
            wasCovered = false
            refresh++
        }
    }

    val loaded = rails
    when {
        loaded == null -> TvLoading()
        catalogue == null -> TvErrorState(
            message = peopleMessage(loaded.exceptionOrNull(), stringResource(R.string.tv_explore_unreachable)),
            onRetry = { reload++ },
        )
        !catalogue.enabled -> TvEmptyState(
            icon = Icons.Outlined.Explore,
            title = stringResource(R.string.tv_explore_off_title),
            // Something to press, so focus has somewhere to land on this tab.
            actionLabel = if (onOpenSearch != null) stringResource(R.string.tv_explore_open_search) else null,
            onAction = onOpenSearch,
        )
        else -> ExploreFeed(
            catalogue = catalogue,
            requests = requests,
            refresh = refresh,
            onRetryRequests = { refresh++ },
            onOpenTitle = onOpenTitle,
            onOpenCatalog = onOpenCatalog,
        )
    }
}

@Composable
private fun ExploreFeed(
    catalogue: ExploreRails,
    requests: Result<ExploreRequestPage>?,
    refresh: Int,
    onRetryRequests: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    val requestItems = requests?.getOrNull()?.items.orEmpty()
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(top = TvVerticalPadding, bottom = TvVerticalPadding + 24.dp),
    ) {
        item(key = "header") {
            Text(
                stringResource(R.string.tv_explore_title),
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(start = TvHorizontalPadding, end = TvHorizontalPadding, bottom = 10.dp),
            )
        }

        if (requests?.isFailure == true || requestItems.isNotEmpty()) {
            item(key = "requests") {
                Column(Modifier.fillMaxWidth().padding(bottom = TvSectionSpacing - 8.dp)) {
                    TvSectionHeader(stringResource(R.string.tv_explore_your_requests))
                    if (requests?.isFailure == true) {
                        DetailInlineError(
                            message = peopleMessage(requests.exceptionOrNull(), stringResource(R.string.tv_explore_unreachable)),
                            onRetry = onRetryRequests,
                        )
                    } else {
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                        ) {
                            items(requestItems, key = { it.id }) { request ->
                                RequestCard(
                                    request,
                                    onClick = {
                                        val library = request.availability.libraryTitleId ?: request.title.availability.libraryTitleId
                                        if (library != null) {
                                            onOpenTitle(library)
                                        } else {
                                            onOpenCatalog(CatalogPick(request.title.ref, request.title.name, request.title.year, request.title.poster))
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }

        catalogue.rails.forEach { rail ->
            item(key = "rail:" + railKey(rail)) {
                RailSection(rail, refresh, onOpenTitle, onOpenCatalog)
            }
        }

        if (catalogue.rails.isEmpty()) {
            item(key = "empty") {
                Text(
                    stringResource(R.string.tv_explore_nothing_to_suggest),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = TvHorizontalPadding, vertical = 28.dp),
                )
            }
        }
    }
}

// ---- Rails ----

private fun railKey(rail: ExploreRail): String = rail.id + ":" + rail.seed?.ref?.providerId.orEmpty()

private fun railHeading(rail: ExploreRail): String = when (rail.id) {
    "forYou" -> AppText.get(R.string.tv_explore_rail_for_you)
    "becauseWatched" -> rail.seed?.let { AppText.get(R.string.tv_explore_because_watched_named, it.name) }
        ?: AppText.get(R.string.tv_explore_because_watched_overline)
    "popularFilms" -> AppText.get(R.string.tv_explore_rail_popular_movies)
    "popularShows" -> AppText.get(R.string.tv_explore_rail_popular_shows)
    "comingSoon" -> AppText.get(R.string.tv_explore_rail_coming_soon)
    else -> rail.id
}

/** One rail: its heading, then its posters, a row that breathes while they load, or its own retry. */
@Composable
private fun RailSection(
    rail: ExploreRail,
    refresh: Int,
    onOpenTitle: (String) -> Unit,
    onOpenCatalog: (CatalogPick) -> Unit,
) {
    var retry by remember { mutableIntStateOf(0) }
    val loaded by cached("discover:row:" + railKey(rail), refresh = refresh to retry) { exploreRow(rail) }
    val row = loaded
    val titles = row?.getOrNull()
    // A rail whose titles are all in the library already has nothing left to show.
    if (titles != null && titles.isEmpty()) return

    Column(Modifier.fillMaxWidth().padding(bottom = TvSectionSpacing - 8.dp)) {
        val seed = rail.seed
        if (rail.id == "becauseWatched" && seed != null) {
            TvSectionHeader(seed.name, overline = stringResource(R.string.tv_explore_because_watched_overline))
        } else {
            TvSectionHeader(railHeading(rail))
        }
        when {
            row == null -> DetailRowLoading(cardWidth = 118.dp, aspectRatio = 2f / 3f, count = 7)
            titles == null -> DetailInlineError(
                message = peopleMessage(row.exceptionOrNull(), stringResource(R.string.tv_explore_row_failed)),
                onRetry = { retry++ },
            )
            else -> LazyRow(
                contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
            ) {
                items(titles, key = { it.ref.provider + ":" + it.ref.providerId }) { title ->
                    val library = title.title?.id
                    TvPosterCard(
                        title = title.name,
                        subtitle = title.year?.toString(),
                        artwork = title.poster,
                        onClick = {
                            if (library != null) onOpenTitle(library) else onOpenCatalog(CatalogPick(title.ref, title.name, title.year, title.poster))
                        },
                        watched = title.title?.watched == true,
                        badge = posterBadge(title, comingSoon = rail.id == "comingSoon"),
                        badgeStrong = library != null,
                    )
                }
            }
        }
    }
}

/** "In library", "Requested", "42%", or the day it comes out on Coming soon. */
private fun posterBadge(title: ExploreTitle, comingSoon: Boolean): String? {
    if (title.title != null) return AppText.get(R.string.tv_explore_in_library)
    exploreAvailabilityBadge(title.availability)?.let { return it }
    val waiting = title.availability.state != "unavailable" && title.availability.state != "here"
    return if (comingSoon && waiting) title.releaseDate?.let { exploreShortDay(it) ?: AppText.get(R.string.tv_explore_soon) } else null
}

// ---- Requests ----

/** Where a request stands, in the web's colours, and what goes under it. */
private class ExploreRequestStatus(val label: String, val tone: Color, val progress: Float? = null, val foot: String? = null, val note: Boolean = false)

private fun ExploreRequest.progressFraction(): Double? = season?.progress ?: availability.progress

private fun requestStatus(request: ExploreRequest): ExploreRequestStatus {
    val season = request.season
    return when (request.state) {
        "onTheWay" -> {
            val progress = request.progressFraction()
            val eta = exploreEtaText(season?.etaSeconds ?: request.availability.etaSeconds)
            when {
                progress != null -> ExploreRequestStatus(
                    AppText.get(R.string.tv_explore_processing_percent, (progress * 100).roundToInt()),
                    ExploreTone.Coming,
                    progress = progress.toFloat(),
                    foot = listOfNotNull(AppText.get(R.string.tv_explore_downloading), eta).joinToString("  ·  "),
                )
                season?.stillLooking == true || request.availability.stillLooking ->
                    ExploreRequestStatus(AppText.get(R.string.tv_explore_processing), ExploreTone.Coming, foot = AppText.get(R.string.tv_explore_still_looking))
                else -> ExploreRequestStatus(AppText.get(R.string.tv_explore_processing), ExploreTone.Coming)
            }
        }
        "upcoming" -> ExploreRequestStatus(exploreReleaseWord(season?.releaseDate ?: request.availability.releaseDate), ExploreTone.Upcoming)
        "here" -> ExploreRequestStatus(AppText.get(R.string.tv_explore_in_library), ExploreTone.Here)
        "declined", "needsAttention" -> ExploreRequestStatus(
            AppText.get(R.string.tv_explore_not_available),
            ExploreTone.Problem,
            foot = (season?.reason ?: request.availability.reason)?.note?.takeIf { it.isNotBlank() },
            note = true,
        )
        else -> ExploreRequestStatus(AppText.get(R.string.tv_explore_requested), ExploreTone.Waiting)
    }
}

/** "2024 · Season 2", "Movie", or how many seasons were asked for. */
private fun requestScope(request: ExploreRequest): String {
    val seasons = request.scope?.seasons.orEmpty()
    val number = request.season?.number
    val scope = when {
        request.title.ref.kind != "show" -> AppText.get(CoreR.string.common_movie)
        number != null -> exploreSeasonLabel(number)
        seasons.size == 1 -> exploreSeasonLabel(seasons.first())
        seasons.size > 1 -> AppText.plural(CoreR.plurals.title_season_count, seasons.size, seasons.size)
        else -> AppText.get(CoreR.string.common_series)
    }
    return listOfNotNull(request.title.year?.toString(), scope).joinToString("  ·  ")
}

/**
 * A request as a wide card: the title's backdrop fading in from the right,
 * the year and what was asked for, the name, and where it stands in its
 * colour, with the poster at the end. The whole card opens the title.
 */
@Composable
private fun RequestCard(request: ExploreRequest, onClick: () -> Unit) {
    val status = requestStatus(request)
    val card = MatineePalette.SurfaceContainerHigh
    Card(
        onClick = onClick,
        modifier = Modifier.width(288.dp).height(150.dp).tvFocusMemory(),
        shape = CardDefaults.shape(TvCardShape),
        colors = CardDefaults.colors(containerColor = card),
        scale = TvCardScale(1.04f),
        border = TvCardBorder(),
    ) {
        Box(Modifier.fillMaxSize()) {
            request.backdrop?.let { ArtImage(it, Modifier.fillMaxSize(), size = "medium") }
            Box(
                Modifier.fillMaxSize().background(
                    Brush.horizontalGradient(0f to card, .5f to card.copy(alpha = .9f), 1f to card.copy(alpha = .4f)),
                ),
            )
            Row(Modifier.fillMaxSize().padding(12.dp)) {
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    Text(
                        requestScope(request),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        request.title.name,
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                    Spacer(Modifier.weight(1f))
                    ExploreStatusPill(status.label, status.tone)
                    status.progress?.let { progress ->
                        ExploreProgressBar(progress, status.tone, Modifier.padding(top = 8.dp))
                    }
                    status.foot?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.bodySmall.let { s -> if (status.note) s.copy(fontStyle = FontStyle.Italic) else s },
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 4.dp),
                        )
                    }
                }
                Spacer(Modifier.width(12.dp))
                ArtImage(
                    request.title.poster,
                    Modifier.width(60.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(6.dp)),
                    contentDescription = request.title.name,
                )
            }
        }
    }
}

// ---- Words and colours for where a catalog title stands, shared with CatalogTitle and Person ----

/** The web's request colours, so a request reads the same on every client. */
internal object ExploreTone {
    val Waiting = Color(0xFFF1BD00)
    val Coming = MatineePalette.Primary
    val Upcoming = Color(0xFF00B4F0)
    val Here = Color(0xFF43C251)
    val Problem = Color(0xFFFF6367)
}

internal fun exploreAvailabilityTone(availability: ExploreAvailability): Color = when (availability.state) {
    "asked" -> ExploreTone.Waiting
    "coming" -> ExploreTone.Coming
    "release" -> ExploreTone.Upcoming
    "here" -> ExploreTone.Here
    "unavailable" -> ExploreTone.Problem
    else -> MatineePalette.OnSurfaceVariant
}

/** The state's word for a page: "Requested", "Processing 42%", "Out Mar 12", or null when it has none. */
internal fun exploreAvailabilityWord(availability: ExploreAvailability): String? = when (availability.state) {
    "asked" -> AppText.get(R.string.tv_explore_requested)
    "coming" -> availability.progress?.let { AppText.get(R.string.tv_explore_processing_percent, (it * 100).roundToInt()) }
        ?: AppText.get(R.string.tv_explore_processing)
    "release" -> exploreReleaseWord(availability.releaseDate)
    "unavailable" -> AppText.get(R.string.tv_explore_not_available)
    "here" -> if (availability.askable) AppText.get(R.string.tv_explore_partly_in_library) else AppText.get(R.string.tv_explore_in_library)
    else -> null
}

/** The short word for a poster's corner: "Requested", "42%", "Mar 12", "In library". */
internal fun exploreAvailabilityBadge(availability: ExploreAvailability): String? = when (availability.state) {
    "asked" -> AppText.get(R.string.tv_explore_requested)
    "coming" -> availability.progress?.let { "${(it * 100).roundToInt()}%" } ?: AppText.get(R.string.tv_explore_processing)
    "release" -> exploreShortDay(availability.releaseDate) ?: AppText.get(R.string.tv_explore_soon)
    "here" -> AppText.get(R.string.tv_explore_in_library)
    else -> null
}

/** "Season 3", or "Specials" for season 0. */
internal fun exploreSeasonLabel(number: Int): String =
    if (number == 0) AppText.get(CoreR.string.title_specials) else AppText.get(CoreR.string.common_season, number)

/** A short day in the app's language: "Mar 12", "12. März". */
private fun exploreDayFormatter(): DateTimeFormatter =
    DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(AppLocale, "MMMd"), AppLocale)

internal fun exploreShortDay(day: String?): String? =
    day?.let { runCatching { LocalDate.parse(it).format(exploreDayFormatter()) }.getOrNull() }

/** "Out Mar 12" while the day is ahead, else "Not out yet". */
internal fun exploreReleaseWord(day: String?): String {
    val date = day?.let { runCatching { LocalDate.parse(it) }.getOrNull() }
    return if (date != null && date.isAfter(LocalDate.now())) {
        AppText.get(R.string.tv_explore_out_on, date.format(exploreDayFormatter()))
    } else {
        AppText.get(R.string.tv_explore_not_out_yet)
    }
}

internal fun exploreEtaText(seconds: Long?): String? {
    val secs = seconds?.takeIf { it > 0 } ?: return null
    return timeLeft(((secs + 59) / 60).toInt().coerceAtLeast(1))
}

/** Where something stands, in its colour: a dot and the word on a tinted pill. */
@Composable
internal fun ExploreStatusPill(text: String, tone: Color, modifier: Modifier = Modifier) {
    Row(
        modifier.clip(TvPillShape).background(tone.copy(alpha = .16f)).padding(horizontal = 8.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(tone))
        Text(text, style = MaterialTheme.typography.labelMedium, color = tone, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

/** How far along, in [tone], on a quiet track. */
@Composable
internal fun ExploreProgressBar(progress: Float, tone: Color, modifier: Modifier = Modifier) {
    val fraction = progress.coerceIn(0f, 1f)
    Box(modifier.fillMaxWidth().height(3.dp).clip(TvPillShape).background(Color.White.copy(alpha = .16f))) {
        Box(Modifier.fillMaxWidth(fraction).height(3.dp).clip(TvPillShape).background(tone))
    }
}
