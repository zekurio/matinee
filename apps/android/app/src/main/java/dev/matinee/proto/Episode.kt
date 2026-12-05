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
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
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
import dev.matinee.core.Api
import dev.matinee.core.AppLocale
import dev.matinee.core.Cache
import dev.matinee.core.MediaItem
import dev.matinee.core.cached
import dev.matinee.core.formatMinutes
import dev.matinee.core.runtimeMinutes
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonEpisode
import dev.matinee.core.timeLeft
import java.time.LocalDate
import java.time.format.DateTimeFormatter

/**
 * One episode's page, opened from its season's list as Findroid and the web
 * app open one: the still across the top, the show and the episode's code
 * over its name, Play with watched, favorite, and download beside it, then
 * what the file plays as and the overview.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun EpisodeScreen(id: String, onBack: () -> Unit, onPlay: (itemId: String) -> Unit) {
    var attempt by remember(id) { mutableIntStateOf(0) }
    val loaded by cached("item:$id", refresh = attempt) { Api.item(id) }

    Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        val item = loaded
        when {
            item == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { LoadingIndicator() }
            item.isFailure -> TitleError(
                message = peopleMessage(item.exceptionOrNull(), stringResource(R.string.title_episode_load_failed)),
                onBack = onBack,
                onRetry = { attempt++ },
            )
            else -> item.getOrNull()?.let { EpisodeContent(it, onBack = onBack, onPlay = onPlay) }
        }
    }
}

@Composable
private fun BoxScope.EpisodeContent(item: MediaItem, onBack: () -> Unit, onPlay: (String) -> Unit) {
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    // Where the big name meets the status bar, as on a title page.
    val scrolledThreshold = remember(density) { with(density) { 200.dp.roundToPx() } }
    val scrolled by remember(scroll, scrolledThreshold) { derivedStateOf { scroll.value > scrolledThreshold } }
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()

    val marks = rememberItemMarks(item)
    val undo = LocalDownloadUndo.current
    val canDownload = cached("playback:options") { Api.playbackOptions() }.value?.getOrNull()?.downloads != false
    // Another version of this episode on the phone counts: the store keeps one version of an episode.
    val download = DownloadStore.heldFor(item)
    var downloadSheet by remember { mutableStateOf(false) }
    if (downloadSheet) DownloadSheet(item, onDismiss = { downloadSheet = false })

    val name = item.episode?.name ?: item.label?.title ?: stringResource(R.string.title_untitled)
    val season = item.seasonNumber
    val episode = item.episodeNumber
    val code = if (season != null && episode != null) {
        seasonEpisode(season, episode)
    } else {
        item.label?.code
    }
    // Marked watched by hand here, it starts over rather than resuming.
    val resuming = item.fraction != null && !marks.watched
    val runtime = item.episode?.runtimeMinutes ?: item.durationSeconds?.takeIf { it > 0 }?.let(::runtimeMinutes)

    Column(Modifier.fillMaxSize().verticalScroll(scroll).padding(bottom = navBottom + 32.dp)) {
        TitleHero(
            backdrop = item.episode?.still ?: item.title.images.backdrop,
            name = name,
            onBack = onBack,
            overline = listOfNotNull(item.title.name, code?.takeIf { it.isNotEmpty() }).joinToString(" · "),
        ) {
            Spacer(Modifier.height(6.dp))
            MetaLine(
                listOfNotNull(item.episode?.airDate?.let(::airedOn), runtime?.let(::formatMinutes)),
                contentRating = item.title.contentRating,
                rating = item.episode?.rating,
            )
            Spacer(Modifier.height(16.dp))
            PlayActions(
                label = stringResource(if (resuming) R.string.title_resume else R.string.title_play),
                detail = if (resuming) item.minutesLeft?.let(::timeLeft) else null,
                marks = marks,
                downloadMark = markOf(listOfNotNull(download), 1),
                // Taking it off again goes through the undo snackbar, like any delete.
                onDownload = { if (download == null) downloadSheet = true else undo.remove(listOf(download.key)) }.takeIf { canDownload },
                onPlay = { onPlay(item.id) },
            )
            item.probe?.let {
                Spacer(Modifier.height(16.dp))
                TrackSummary(it)
            }
            item.episode?.overview?.let {
                Spacer(Modifier.height(12.dp))
                Overview(it, key = item.id, lines = 6)
            }
        }
    }

    AnimatedVisibility(
        visible = scrolled,
        modifier = Modifier.align(Alignment.TopCenter),
        enter = fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()) + slideInVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
        exit = fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()) + slideOutVertically(MaterialTheme.motionScheme.defaultSpatialSpec()) { -it },
    ) {
        ScrolledBar(name = name, subtitle = listOfNotNull(item.title.name, code).joinToString(" · "), onBack = onBack)
    }
}

/** Watched and favorite for this one file; its show's pages and Home fetch again after a change. */
@Composable
private fun rememberItemMarks(item: MediaItem): Marks {
    val scope = rememberCoroutineScope()
    return remember(item.id, item.watched, item.favorite) {
        val id = item.id
        val titleId = item.title.id
        Marks(
            scope,
            item.watched,
            item.favorite,
            sendWatched = { Api.setItemWatched(id, it) },
            sendFavorite = { Api.setItemFavorite(id, it) },
            forget = {
                Cache.expire("item:$id")
                Cache.expire("title:$titleId")
                Cache.expire("items:$titleId")
                Cache.drop("home")
            },
        )
    }
}

/** "4 Dec 2026" in the app's language, from the provider's YYYY-MM-DD. */
private fun airedOn(day: String): String? = runCatching {
    val pattern = android.text.format.DateFormat.getBestDateTimePattern(AppLocale, "dMMMyyyy")
    LocalDate.parse(day).format(DateTimeFormatter.ofPattern(pattern, AppLocale))
}.getOrNull()
