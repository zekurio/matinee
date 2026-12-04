package dev.matinee.proto

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import dev.matinee.core.AppText
import dev.matinee.core.CatalogPick
import dev.matinee.core.ExploreDetail
import dev.matinee.core.ExploreDetailSeason
import dev.matinee.core.R as CoreR
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.catalogChanged
import dev.matinee.core.catalogDetailKey
import dev.matinee.core.exploreCancel
import dev.matinee.core.exploreDetail
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * A title from the catalog, not in a library: what it is, as a library
 * title's page shows it, and where it stands. Asking for it opens the
 * request sheet, which only asks; this page is where it's described.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun CatalogTitleScreen(pick: CatalogPick, onBack: () -> Unit, onOpenTitle: (String) -> Unit) {
    var attempt by remember(pick.ref) { mutableIntStateOf(0) }
    val loaded by cached(catalogDetailKey(pick.ref), refresh = attempt) { exploreDetail(pick.ref) }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        val detail = loaded
        when {
            detail == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingIndicator() }
            detail.isFailure -> TitleError(
                message = peopleMessage(detail.exceptionOrNull(), stringResource(R.string.explore_title_failed)),
                onBack = onBack,
                onRetry = { attempt++ },
            )
            else -> detail.getOrNull()?.let { found ->
                CatalogTitleContent(found, onBack = onBack, onOpenTitle = onOpenTitle, onChanged = { attempt++ })
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun BoxScope.CatalogTitleContent(
    detail: ExploreDetail,
    onBack: () -> Unit,
    onOpenTitle: (String) -> Unit,
    onChanged: () -> Unit,
) {
    val listState = rememberLazyListState()
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val density = LocalDensity.current
    // As on a library title's page: the small bar takes over as the big name leaves.
    val scrolledThreshold = remember(density) { with(density) { 200.dp.roundToPx() } }
    val scrolled by remember(listState, scrolledThreshold) {
        derivedStateOf { listState.firstVisibleItemIndex > 0 || listState.firstVisibleItemScrollOffset > scrolledThreshold }
    }
    var asking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var failure by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val cancelFailed = stringResource(R.string.explore_cancel_failed)
    val cast = remember(detail) { detail.credits.filter { it.kind == "actor" }.take(15) }
    val show = detail.ref.kind == "show"

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = navBottom + 32.dp),
    ) {
        item(key = "header") {
            CatalogHeader(
                detail = detail,
                busy = busy,
                failure = failure,
                onBack = onBack,
                onAsk = { asking = true },
                onCancel = {
                    detail.availability.requestId?.let { id ->
                        busy = true
                        failure = null
                        scope.launch {
                            try {
                                exploreCancel(id)
                                catalogChanged()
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

        if (show && detail.seasons.isNotEmpty()) {
            item(key = "seasons-header") { SectionHeader(stringResource(R.string.explore_seasons_label)) }
            items(detail.seasons, key = { "season:${it.number}" }) { CatalogSeasonRow(it) }
        }

        if (cast.isNotEmpty()) {
            item(key = "cast-header") { SectionHeader(stringResource(R.string.title_cast)) }
            item(key = "cast-row") { CastRow(cast) }
        }
    }

    AnimatedVisibility(
        visible = scrolled,
        modifier = Modifier.align(Alignment.TopCenter),
        enter = fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()) + slideInVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
        exit = fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()) + slideOutVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
    ) {
        BackBar(detail.name, null, onBack, Modifier.background(MaterialTheme.colorScheme.surfaceContainer))
    }

    if (asking) {
        RequestSheet(
            pick = CatalogPick(detail.ref, detail.name, detail.year, detail.poster),
            onDismiss = { asking = false },
            onOpenTitle = { id ->
                asking = false
                onOpenTitle(id)
            },
            onChanged = onChanged,
        )
    }
}

/** The backdrop and the name, as a library title has them, then the one thing to do about it. */
@Composable
private fun CatalogHeader(
    detail: ExploreDetail,
    busy: Boolean,
    failure: String?,
    onBack: () -> Unit,
    onAsk: () -> Unit,
    onCancel: () -> Unit,
    onOpenTitle: (String) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val availability = detail.availability
    val library = availability.libraryTitleId
    val length = if (detail.ref.kind == "show") {
        detail.seasons.count { it.number > 0 }.takeIf { it > 0 }?.let { AppText.plural(CoreR.plurals.title_season_count, it, it) }
    } else {
        detail.runtimeMinutes?.let(::formatMinutes)
    }

    TitleHero(detail.backdrop ?: detail.poster, detail.name, onBack) {
        Spacer(Modifier.height(6.dp))
        MetaLine(listOfNotNull(detail.year?.toString(), length), detail.contentRating, detail.rating)
        Spacer(Modifier.height(16.dp))

        when {
            availability.askable -> Button(
                onClick = onAsk,
                enabled = !busy && availability.disabledReason == null,
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
            ) {
                Icon(Icons.Filled.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(stringResource(R.string.explore_request), style = MaterialTheme.typography.titleMedium)
            }
            availability.action == "cancel" -> FilledTonalButton(
                onClick = onCancel,
                enabled = !busy && availability.requestId != null,
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
            ) {
                Text(stringResource(if (busy) R.string.explore_cancelling else R.string.explore_cancel_request), style = MaterialTheme.typography.titleMedium)
            }
            library != null -> Button(
                onClick = { onOpenTitle(library) },
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
            ) {
                Text(stringResource(R.string.explore_open_in_library), style = MaterialTheme.typography.titleMedium)
            }
        }
        // Part of a show is here and more can be asked for: the library's copy is a step away.
        if (library != null && (availability.askable || availability.action == "cancel")) {
            TextButton(onClick = { onOpenTitle(library) }, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(R.string.explore_open_in_library))
            }
        } else {
            Spacer(Modifier.height(12.dp))
        }

        RequestState(availability)
        exploreDisabledWhy(availability)?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
            Spacer(Modifier.height(12.dp))
        }
        failure?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.error)
            Spacer(Modifier.height(12.dp))
        }

        detail.overview?.takeIf { it.isNotBlank() }?.let {
            Overview(it, key = catalogDetailKey(detail.ref))
        }
        Spacer(Modifier.height(16.dp))
    }
}

/** A season, its episodes or when it airs, and where it stands when it stands anywhere. */
@Composable
private fun CatalogSeasonRow(season: ExploreDetailSeason) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(seasonLabel(season.number), style = MaterialTheme.typography.bodyLarge)
            Text(seasonDetail(season), style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
        }
        exploreStateWord(season.availability)?.let {
            Spacer(Modifier.width(12.dp))
            Text(
                it,
                style = MaterialTheme.typography.labelLarge,
                color = if (season.availability.state == "here") scheme.primary else scheme.onSurfaceVariant,
            )
        }
    }
}
