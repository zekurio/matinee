package dev.matinee.tv

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.VideoLibrary
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import dev.matinee.core.AppText
import dev.matinee.core.CatalogPick
import dev.matinee.core.ExploreAvailability
import dev.matinee.core.ExploreDetail
import dev.matinee.core.ExploreDetailSeason
import dev.matinee.core.MatineePalette
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.catalogChanged
import dev.matinee.core.catalogDetailKey
import dev.matinee.core.exploreAsk
import dev.matinee.core.exploreCancel
import dev.matinee.core.exploreDetail
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.launch
import dev.matinee.core.R as CoreR

/** A title from the catalog: its details, its availability, and requesting it. */
@Composable
fun CatalogTitleScreen(
    pick: CatalogPick,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenPerson: (name: String, tmdbId: Int?) -> Unit,
) {
    var reload by remember(pick.ref) { mutableIntStateOf(0) }
    val loaded by cached(catalogDetailKey(pick.ref), refresh = reload) { exploreDetail(pick.ref) }
    val result = loaded
    when {
        result == null -> TvLoading()
        result.isFailure -> TvErrorState(
            message = peopleMessage(result.exceptionOrNull(), stringResource(R.string.tv_explore_title_failed)),
            onRetry = { reload++ },
        )
        else -> result.getOrNull()?.let { detail ->
            CatalogContent(detail, onBack = onBack, onOpenTitle = onOpenTitle, onOpenPerson = onOpenPerson, onChanged = { reload++ })
        }
    }
}

@Composable
private fun CatalogContent(
    detail: ExploreDetail,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onOpenPerson: (String, Int?) -> Unit,
    onChanged: () -> Unit,
) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val toast = LocalTvToast.current
    val availability = detail.availability
    val library = availability.libraryTitleId
    val show = detail.ref.kind == "show"
    val cast = remember(detail) { detail.credits.sortedBy { if (it.kind == "actor") 0 else 1 }.take(20) }

    var busy by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }
    // The seasons the picker opens with: null for the server's own pick.
    var picking by remember { mutableStateOf<Set<Int>?>(null) }
    var pickerOpen by remember { mutableStateOf(false) }

    fun ask(seasons: List<Int>?) {
        busy = true
        failure = null
        scope.launch {
            attempt { exploreAsk(detail.ref, seasons) }
                .onSuccess { id ->
                    pickerOpen = false
                    catalogChanged()
                    onChanged()
                    toast.show(
                        AppText.get(R.string.tv_explore_request_sent, detail.name),
                        action = AppText.get(R.string.tv_explore_undo),
                    ) {
                        attempt { exploreCancel(id) }
                            .onSuccess {
                                catalogChanged()
                                onChanged()
                                toast.show(AppText.get(R.string.tv_explore_request_cancelled))
                            }
                            .onFailure { toast.show(peopleMessage(it, AppText.get(R.string.tv_explore_cancel_failed))) }
                    }
                }
                .onFailure { failure = peopleMessage(it, AppText.get(R.string.tv_explore_send_failed)) }
            busy = false
        }
    }
    val onRequest: () -> Unit = {
        if (show && detail.seasons.isNotEmpty()) {
            picking = null
            failure = null
            pickerOpen = true
        } else {
            ask(null)
        }
    }
    val onCancel: () -> Unit = {
        availability.requestId?.let { id ->
            busy = true
            failure = null
            scope.launch {
                attempt { exploreCancel(id) }
                    .onSuccess {
                        catalogChanged()
                        onChanged()
                        toast.show(AppText.get(R.string.tv_explore_request_cancelled))
                    }
                    .onFailure { failure = peopleMessage(it, AppText.get(R.string.tv_explore_cancel_failed)) }
                busy = false
            }
        }
    }

    // The one thing to do about it takes focus once, as the page first shows.
    val first = remember { FocusRequester() }
    val active = LocalTvPageActive.current
    var focusedOnce by rememberSaveable(catalogDetailKey(detail.ref)) { mutableStateOf(false) }
    LaunchedEffect(active) {
        if (!active || focusedOnce) return@LaunchedEffect
        repeat(10) {
            awaitFrame()
            if (first.requestFocusSafely()) {
                focusedOnce = true
                return@LaunchedEffect
            }
        }
    }

    val scrolled by remember { derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > 160 } }
    val hasSeasons = show && detail.seasons.isNotEmpty()

    BoxWithConstraints(Modifier.fillMaxSize()) {
        // Half the screen at least, so the art has room; the first row shows whole under it.
        val heroMinHeight = maxHeight * .5f
        DetailBackdrop(detail.backdrop ?: detail.poster, dimmed = scrolled)
        LazyColumn(
            state = listState,
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = TvVerticalPadding + 24.dp),
        ) {
            item(key = "hero") {
                DetailHero(
                    minHeight = heroMinHeight,
                    onBack = onBack,
                    modifier = Modifier.detailSnapOnFocus(listState, 0, scope),
                    text = {
                        Text(
                            detail.name,
                            style = MaterialTheme.typography.displaySmall,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val length = if (show) {
                            detail.seasons.count { it.number > 0 }.takeIf { it > 0 }?.let { AppText.plural(CoreR.plurals.title_season_count, it, it) }
                        } else {
                            detail.runtimeMinutes?.let(::formatMinutes)
                        }
                        TvMetaLine(
                            parts = listOfNotNull(detail.year?.toString(), length),
                            contentRating = detail.contentRating,
                            rating = detail.rating,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                        CatalogStatus(availability, Modifier.padding(top = 8.dp))
                        failure?.let {
                            Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 6.dp))
                        }
                        detail.overview?.takeIf { it.isNotBlank() }?.let {
                            // Two lines on a show, so its whole season row fits under the header.
                            DetailOverview(it, dialogTitle = detail.name, modifier = Modifier.padding(top = 6.dp), maxLines = if (hasSeasons) 2 else 3)
                        }
                    },
                    actions = {
                        val canAsk = availability.askable
                        val canCancel = availability.action == "cancel"
                        when {
                            canAsk -> CatalogAction(
                                icon = Icons.Filled.Add,
                                label = stringResource(if (busy) R.string.tv_explore_sending else R.string.tv_explore_request),
                                onClick = onRequest,
                                primary = true,
                                enabled = !busy && availability.disabledReason == null,
                                modifier = Modifier.focusRequester(first),
                            )
                            canCancel -> CatalogAction(
                                icon = Icons.Filled.Close,
                                label = stringResource(if (busy) R.string.tv_explore_cancelling else R.string.tv_explore_cancel_request),
                                onClick = onCancel,
                                primary = false,
                                enabled = !busy && availability.requestId != null,
                                modifier = Modifier.focusRequester(first),
                            )
                        }
                        if (library != null) {
                            val alone = !canAsk && !canCancel
                            CatalogAction(
                                icon = Icons.Filled.VideoLibrary,
                                label = stringResource(R.string.tv_explore_open_in_library),
                                onClick = { onOpenTitle(library) },
                                primary = alone,
                                modifier = if (alone) Modifier.focusRequester(first) else Modifier,
                            )
                        }
                    },
                )
            }

            if (hasSeasons) {
                item(key = "seasons") {
                    Column(Modifier.padding(top = TvSectionSpacing).detailSnapOnFocus(listState, 1, scope)) {
                        TvSectionHeader(stringResource(R.string.tv_title_seasons))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
                        ) {
                            items(detail.seasons, key = { it.number }) { season ->
                                val open = availability.askable && season.availability.askable
                                CatalogSeasonCard(
                                    season,
                                    onClick = {
                                        when {
                                            open && !busy -> {
                                                picking = setOf(season.number)
                                                failure = null
                                                pickerOpen = true
                                            }
                                            library != null -> onOpenTitle(library)
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }

            if (cast.isNotEmpty()) {
                item(key = "cast") {
                    Column(Modifier.padding(top = TvSectionSpacing).detailSnapOnFocus(listState, if (hasSeasons) 2 else 1, scope)) {
                        TvSectionHeader(stringResource(R.string.tv_title_cast))
                        DetailCastRow(cast, onOpenPerson)
                    }
                }
            }
        }
    }

    if (pickerOpen) {
        TvRequestDialog(
            detail = detail,
            initial = picking,
            busy = busy,
            failure = failure,
            onDismiss = { if (!busy) pickerOpen = false },
            onAsk = { ask(it) },
        )
    }
}

@Composable
private fun CatalogAction(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    primary: Boolean,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val content: @Composable () -> Unit = {
        Icon(icon, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
        Spacer(Modifier.width(ButtonDefaults.IconSpacing))
        Text(label, maxLines = 1)
    }
    if (primary) {
        Button(onClick = onClick, modifier = modifier.tvFocusMemory(), enabled = enabled, contentPadding = TvButtonWithIconPadding) { content() }
    } else {
        OutlinedButton(onClick = onClick, modifier = modifier.tvFocusMemory(), enabled = enabled, contentPadding = TvButtonWithIconPadding) { content() }
    }
}

/**
 * Where the title stands: its state in its colour, the sentence for a
 * request, how far along while it's coming, and the admin's note.
 */
@Composable
private fun CatalogStatus(availability: ExploreAvailability, modifier: Modifier = Modifier) {
    val word = exploreAvailabilityWord(availability)
    val line = when (availability.state) {
        "asked" -> stringResource(if (availability.askedBySelf) R.string.tv_explore_line_requested_self else R.string.tv_explore_line_requested_other)
        "coming" -> if (availability.progress == null && availability.stillLooking) stringResource(R.string.tv_explore_still_looking) else null
        else -> null
    }
    val progress = availability.progress?.toFloat()
    val note = availability.reason?.note?.takeIf { it.isNotBlank() }
    if (word == null && line == null && note == null) return
    Column(modifier) {
        word?.let { ExploreStatusPill(it, exploreAvailabilityTone(availability)) }
        line?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
        }
        if (availability.state == "coming" && progress != null) {
            ExploreProgressBar(progress, exploreAvailabilityTone(availability), Modifier.padding(top = 8.dp).width(300.dp))
            exploreEtaText(availability.etaSeconds)?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
            }
        }
        note?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodyMedium.copy(fontStyle = FontStyle.Italic),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

/** "12 episodes", or when it comes out while none has aired. */
private fun catalogSeasonDetail(season: ExploreDetailSeason): String {
    val count = season.episodeCount ?: 0
    return if (season.availability.episodesAired == 0 && count > 0 || count == 0) {
        exploreReleaseWord(season.airDate)
    } else {
        AppText.plural(CoreR.plurals.title_episode_count, count, count)
    }
}

/** A season: its name, its episodes or when it airs, and where it stands. Pressing it asks for it, when it can be asked for. */
@Composable
private fun CatalogSeasonCard(season: ExploreDetailSeason, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        modifier = Modifier.width(184.dp).height(100.dp).tvFocusMemory(),
        shape = ClickableSurfaceDefaults.shape(TvCardShape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = MatineePalette.SurfaceContainerHigh,
            contentColor = MaterialTheme.colorScheme.onSurface,
            focusedContainerColor = MatineePalette.SurfaceContainerHighest,
            focusedContentColor = MaterialTheme.colorScheme.onSurface,
        ),
        scale = TvSurfaceScale(),
        border = TvSurfaceBorder(),
    ) {
        Column(Modifier.fillMaxSize().padding(12.dp)) {
            Text(exploreSeasonLabel(season.number), style = MaterialTheme.typography.titleMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                catalogSeasonDetail(season),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                modifier = Modifier.padding(top = 2.dp),
            )
            Spacer(Modifier.weight(1f))
            exploreAvailabilityWord(season.availability)?.let { ExploreStatusPill(it, exploreAvailabilityTone(season.availability)) }
        }
    }
}

/**
 * Which seasons of a show to ask for, ticked as the server suggests (or as
 * [initial] says, when a season card opened it). One already here or asked
 * for says so instead of a tick.
 */
@Composable
internal fun TvRequestDialog(
    detail: ExploreDetail,
    initial: Set<Int>?,
    busy: Boolean,
    failure: String?,
    onDismiss: () -> Unit,
    onAsk: (List<Int>) -> Unit,
) {
    val askable = remember(detail) { detail.seasons.filter { it.availability.askable }.map { it.number } }
    var picked by remember(detail.ref, initial) {
        mutableStateOf(
            initial?.filter { it in askable }?.toSet()?.takeIf { it.isNotEmpty() }
                ?: detail.seasons.filter { it.selected && it.availability.askable }.map { it.number }.toSet(),
        )
    }
    val ordered = detail.seasons.map { it.number }.filter { it in picked }
    TvModalDialog(
        onDismiss = onDismiss,
        title = stringResource(R.string.tv_explore_request_named, detail.name),
        subtitle = stringResource(R.string.tv_explore_request_seasons),
        maxWidth = 640.dp,
    ) {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 300.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (askable.size > 1) {
                item(key = "all") {
                    val all = picked.containsAll(askable)
                    DetailCheckItem(
                        checked = all,
                        enabled = true,
                        headline = stringResource(R.string.tv_explore_all_seasons),
                        supporting = null,
                        onClick = { picked = if (all) emptySet() else askable.toSet() },
                    )
                }
            }
            items(detail.seasons, key = { it.number }) { season ->
                val open = season.number in askable
                val on = season.number in picked
                DetailCheckItem(
                    checked = on,
                    enabled = open,
                    headline = exploreSeasonLabel(season.number),
                    supporting = when {
                        open -> catalogSeasonDetail(season)
                        season.availability.state == "here" -> stringResource(R.string.tv_explore_season_in_library)
                        season.availability.state == "asked" || season.availability.state == "coming" -> stringResource(R.string.tv_explore_season_already_requested)
                        else -> exploreAvailabilityWord(season.availability)
                    },
                    onClick = { if (open) picked = if (on) picked - season.number else picked + season.number },
                )
            }
        }
        Row(Modifier.padding(top = 16.dp)) {
            Text(
                pluralStringResource(R.plurals.tv_explore_seasons_selected, picked.size, picked.size),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        failure?.let {
            Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error, modifier = Modifier.padding(top = 8.dp))
        }
        Spacer(Modifier.height(20.dp))
        TvDialogButtons(
            confirmLabel = stringResource(if (busy) R.string.tv_explore_sending else R.string.tv_explore_request),
            onConfirm = { if (!busy && ordered.isNotEmpty()) onAsk(ordered) },
            dismissLabel = stringResource(CoreR.string.common_cancel),
            onDismiss = onDismiss,
        )
    }
}
