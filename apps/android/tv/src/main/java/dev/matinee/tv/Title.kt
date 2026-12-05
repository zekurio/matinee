package dev.matinee.tv

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.animateScrollBy
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Layers
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Checkbox
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.FilterChip
import androidx.tv.material3.FilterChipDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.IconButton
import androidx.tv.material3.IconButtonDefaults
import androidx.tv.material3.ListItem
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.Artwork
import dev.matinee.core.Brand
import dev.matinee.core.Cache
import dev.matinee.core.Credit
import dev.matinee.core.MatineePalette
import dev.matinee.core.MediaItem
import dev.matinee.core.Season
import dev.matinee.core.Server
import dev.matinee.core.TitleDetail
import dev.matinee.core.attempt
import dev.matinee.core.cached
import dev.matinee.core.dynamicRanges
import dev.matinee.core.episodeCode
import dev.matinee.core.formatBytes
import dev.matinee.core.formatMinutes
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonName
import dev.matinee.core.timeLeft
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.launch
import kotlin.math.roundToInt
import dev.matinee.core.R as CoreR

/** A title in your library: play or resume, seasons and episodes, versions, cast and crew. */
@Composable
fun TitleScreen(
    id: String,
    onBack: () -> Unit,
    onPlay: (itemId: String, startFromBeginning: Boolean) -> Unit,
    onOpenPerson: (name: String, tmdbId: Int?) -> Unit,
) {
    var reload by remember(id) { mutableIntStateOf(0) }
    val loaded by cached("title:$id", refresh = reload) { Api.title(id) }
    val result = loaded
    when {
        result == null -> TvLoading()
        result.isFailure -> TvErrorState(
            message = peopleMessage(result.exceptionOrNull(), stringResource(R.string.tv_title_load_failed)),
            onRetry = { reload++ },
        )
        else -> result.getOrNull()?.let { TitleContent(it, onBack, onPlay, onOpenPerson) }
    }
}

private data class TitleSeasonChoice(val season: Season, val label: String)

@Composable
private fun TitleContent(
    detail: TitleDetail,
    onBack: () -> Unit,
    onPlay: (String, Boolean) -> Unit,
    onOpenPerson: (String, Int?) -> Unit,
) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val toast = LocalTvToast.current

    // A movie's files, for its versions; a show's episodes load per season below.
    val versionsLoaded by cached(if (detail.isShow) "versions:none" else "items:${detail.id}") {
        if (detail.isShow) emptyList() else Api.items(detail.id, null)
    }
    val versions = remember(versionsLoaded) {
        versionsLoaded?.getOrNull().orEmpty().filter { (it.role == null || it.role == "main") && (it.partNumber ?: 1) <= 1 }
    }
    var versionId by rememberSaveable(detail.id) { mutableStateOf<String?>(null) }
    val playItem = versions.firstOrNull { it.id == versionId } ?: detail.next
    var choosingVersion by remember { mutableStateOf(false) }

    // Watched and favorite show at once and go to the server; a refusal puts them back.
    var watched by remember(detail.id, detail.watched) { mutableStateOf(detail.watched) }
    var favorite by remember(detail.id, detail.favorite) { mutableStateOf(detail.favorite) }
    var episodesRefresh by remember { mutableIntStateOf(0) }
    val unreachable = stringResource(R.string.tv_unreachable)
    fun forgetAnswers() {
        Cache.drop("title:${detail.id}")
        Cache.drop("home")
        // Kept on screen while the new ticks load.
        Cache.expire("items:${detail.id}")
    }
    val toggleWatched: () -> Unit = {
        val on = !watched
        watched = on
        scope.launch {
            attempt { Api.setTitleWatched(detail.id, on) }
                .onSuccess {
                    forgetAnswers()
                    episodesRefresh++
                    toast.show(AppText.get(if (on) R.string.tv_title_watched else R.string.tv_unwatched))
                }
                .onFailure {
                    watched = !on
                    toast.show(peopleMessage(it, unreachable))
                }
        }
    }
    val toggleFavorite: () -> Unit = {
        val on = !favorite
        favorite = on
        scope.launch {
            attempt { Api.setFavorite(detail.id, on) }
                // The heart itself says it took; only a refusal needs words.
                .onSuccess { forgetAnswers() }
                .onFailure {
                    favorite = !on
                    toast.show(peopleMessage(it, unreachable))
                }
        }
    }

    val seasons = remember(detail) {
        buildList {
            detail.seasons.forEach { add(TitleSeasonChoice(it, seasonName(it.name, it.number))) }
            detail.specials?.let { add(TitleSeasonChoice(it, AppText.get(CoreR.string.title_specials))) }
        }
    }
    val initialSeason = remember(seasons) {
        val next = detail.next?.seasonNumber
        seasons.indexOfFirst { next != null && it.season.number == next }.coerceAtLeast(0)
    }
    var seasonIndex by rememberSaveable(detail.id) { mutableIntStateOf(initialSeason) }
    val cast = remember(detail) { detail.credits.sortedBy { creditOrder(it.kind) }.take(20) }
    val hasEpisodes = detail.isShow && seasons.isNotEmpty()

    // The primary action takes focus once, as the page first shows.
    val first = remember { FocusRequester() }
    val active = LocalTvPageActive.current
    var focusedOnce by rememberSaveable(detail.id) { mutableStateOf(false) }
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

    BoxWithConstraints(Modifier.fillMaxSize()) {
        // Half the screen at least, so the art has room, but no more than the header
        // needs: the first row (episodes, or cast) shows whole under it.
        val heroMinHeight = maxHeight * .5f
        DetailBackdrop(detail.images.backdrop ?: detail.images.poster, dimmed = scrolled)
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
                        DetailTitleArt(detail.images.logo, detail.name)
                        detail.tagline?.takeIf { it.isNotBlank() }?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.bodyMedium.copy(fontStyle = FontStyle.Italic),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                        TvMetaLine(
                            parts = listOfNotNull(detail.year?.toString(), titleLength(detail)) + detail.genres.take(3),
                            contentRating = detail.contentRating,
                            rating = detail.rating,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                        playItem?.probe?.let { TvTrackSummaryLine(it, Modifier.padding(top = 6.dp)) }
                        detail.overview?.takeIf { it.isNotBlank() }?.let {
                            // Two lines on a show, so its whole episode row fits under the header.
                            DetailOverview(it, dialogTitle = detail.name, modifier = Modifier.padding(top = 6.dp), maxLines = if (hasEpisodes) 2 else 3)
                        }
                    },
                    actions = {
                        if (playItem != null) {
                            PlayButton(detail.isShow, playItem, onClick = { onPlay(playItem.id, false) }, modifier = Modifier.focusRequester(first))
                            if (playItem.fraction != null) {
                                DetailIconAction(Icons.Filled.Replay, stringResource(R.string.tv_title_start_over), onClick = { onPlay(playItem.id, true) })
                            }
                        }
                        DetailIconAction(
                            icon = if (watched) Icons.Filled.CheckCircle else Icons.Outlined.CheckCircle,
                            label = stringResource(if (watched) R.string.tv_title_mark_unwatched else R.string.tv_title_mark_watched),
                            onClick = toggleWatched,
                            tint = if (watched) MaterialTheme.colorScheme.primary else null,
                            modifier = if (playItem == null) Modifier.focusRequester(first) else Modifier,
                        )
                        DetailIconAction(
                            icon = if (favorite) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
                            label = stringResource(if (favorite) R.string.tv_title_remove_favorite else R.string.tv_title_add_favorite),
                            onClick = toggleFavorite,
                            tint = if (favorite) Brand.Dusk else null,
                        )
                        if (versions.size > 1) {
                            DetailIconAction(Icons.Outlined.Layers, stringResource(R.string.tv_title_versions), onClick = { choosingVersion = true })
                        }
                    },
                )
            }

            if (hasEpisodes) {
                item(key = "episodes") {
                    EpisodesSection(
                        detail = detail,
                        seasons = seasons,
                        selected = seasonIndex.coerceIn(0, seasons.lastIndex),
                        refresh = episodesRefresh,
                        onSelect = { seasonIndex = it },
                        onPlay = onPlay,
                        modifier = Modifier.detailSnapOnFocus(listState, 1, scope),
                    )
                }
            }

            if (cast.isNotEmpty()) {
                item(key = "cast") {
                    Column(Modifier.padding(top = TvSectionSpacing).detailSnapOnFocus(listState, if (hasEpisodes) 2 else 1, scope)) {
                        TvSectionHeader(stringResource(R.string.tv_title_cast_crew))
                        DetailCastRow(cast, onOpenPerson)
                    }
                }
            }
        }
    }

    if (choosingVersion) {
        VersionsDialog(
            versions = versions,
            selectedId = playItem?.id,
            onPick = {
                versionId = it.id
                choosingVersion = false
            },
            onDismiss = { choosingVersion = false },
        )
    }
}

/** "2 seasons", "24 episodes", or a movie's runtime. */
private fun titleLength(detail: TitleDetail): String? {
    val extent = detail.extent
    if (detail.isShow && extent != null) {
        return when (extent.unit) {
            "seasons" -> AppText.plural(CoreR.plurals.title_season_count, extent.count, extent.count)
            "episodes" -> AppText.plural(CoreR.plurals.title_episode_count, extent.count, extent.count)
            else -> null
        }
    }
    return detail.runtimeMinutes?.let(::formatMinutes)
}

/** Play, Resume, "Play S3 E3", or "Resume S3 E3", with the time left after it when part way in. */
@Composable
private fun PlayButton(isShow: Boolean, item: MediaItem, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val resumed = item.fraction != null
    val code = if (isShow) episodeCode(item) ?: item.label?.code else null
    val label = when {
        code.isNullOrEmpty() -> stringResource(if (resumed) R.string.tv_title_resume else R.string.tv_title_play)
        else -> stringResource(if (resumed) R.string.tv_title_resume_episode else R.string.tv_title_play_episode, code)
    }
    val left = if (resumed) item.minutesLeft?.let(::timeLeft) else null
    Button(
        onClick = onClick,
        modifier = modifier.tvFocusMemory().onPlayKey(onClick),
        contentPadding = TvButtonWithIconPadding,
    ) {
        Icon(Icons.Filled.PlayArrow, contentDescription = null, modifier = Modifier.size(TvButtonIconSize))
        Spacer(Modifier.width(ButtonDefaults.IconSpacing))
        Text(label, maxLines = 1)
        if (left != null) {
            Text(
                "  ·  $left",
                style = MaterialTheme.typography.labelLarge,
                color = LocalContentColor.current.copy(alpha = .72f),
                maxLines = 1,
            )
        }
    }
}

// ---- Episodes ----

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
private fun EpisodesSection(
    detail: TitleDetail,
    seasons: List<TitleSeasonChoice>,
    selected: Int,
    refresh: Int,
    onSelect: (Int) -> Unit,
    onPlay: (String, Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val choice = seasons[selected]
    val number = choice.season.number
    Column(modifier.fillMaxWidth().padding(top = TvSectionSpacing)) {
        Row(Modifier.padding(horizontal = TvHorizontalPadding), verticalAlignment = Alignment.Bottom) {
            Text(stringResource(R.string.tv_title_episodes), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onSurface)
            if (choice.season.itemCount > 0) {
                Text(
                    stringResource(R.string.tv_title_watched_of, choice.season.watchedCount, choice.season.itemCount),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(start = 12.dp, bottom = 3.dp),
                )
            }
        }
        if (seasons.size > 1) {
            LazyRow(
                contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                itemsIndexed(seasons, key = { _, choice -> choice.season.number }) { index, season ->
                    val on = index == selected
                    FilterChip(
                        selected = on,
                        onClick = { onSelect(index) },
                        modifier = Modifier.tvFocusMemory(),
                        border = TvChipBorder(),
                        colors = TvChipColors(),
                        leadingIcon = if (on) {
                            { Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(FilterChipDefaults.IconSize)) }
                        } else {
                            null
                        },
                    ) {
                        Text(season.label, maxLines = 1)
                    }
                }
            }
        } else {
            Text(
                choice.label,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = TvHorizontalPadding, vertical = 4.dp),
            )
        }
        // Each season keeps its own row: a new one starts at its next episode.
        key(number) {
            SeasonEpisodes(detail, number, refresh, onPlay)
        }
    }
}

@Composable
private fun SeasonEpisodes(detail: TitleDetail, number: Int, refresh: Int, onPlay: (String, Boolean) -> Unit) {
    var retry by remember { mutableIntStateOf(0) }
    val loaded by cached("items:${detail.id}:$number", refresh = refresh to retry) { Api.items(detail.id, number) }
    val state = loaded
    val episodes = state?.getOrNull()
    val nextId = detail.next?.id
    when {
        state == null -> DetailRowLoading(cardWidth = 216.dp, aspectRatio = 16f / 9f, count = 5)
        episodes == null -> DetailInlineError(
            message = peopleMessage(state.exceptionOrNull(), stringResource(R.string.tv_title_episodes_failed)),
            onRetry = { retry++ },
        )
        else -> {
            val rowState = rememberLazyListState()
            var focusedId by remember { mutableStateOf<String?>(null) }
            LaunchedEffect(episodes.isNotEmpty()) {
                val index = episodes.indexOfFirst { it.id == nextId }
                if (index > 0) rowState.scrollToItem(index)
            }
            LazyRow(
                state = rowState,
                contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
            ) {
                items(episodes, key = { it.id }) { episode ->
                    val play = { onPlay(episode.id, false) }
                    TvWideCard(
                        title = episodeTitle(episode),
                        subtitle = episodeLength(episode),
                        artwork = episode.episode?.still ?: detail.images.backdrop,
                        progress = episode.fraction,
                        onClick = play,
                        badge = if (episode.watched) stringResource(R.string.tv_watched) else null,
                        onFocused = { focusedId = episode.id },
                        onPlayKey = play,
                    )
                }
            }
            val preview = episodes.firstOrNull { it.id == focusedId }
                ?: episodes.firstOrNull { it.id == nextId }
                ?: episodes.firstOrNull()
            if (preview != null) EpisodePreview(preview)
        }
    }
}

@Composable
private fun episodeTitle(episode: MediaItem): String {
    val name = episode.episode?.name?.takeIf { it.isNotBlank() } ?: episode.label?.title ?: stringResource(R.string.tv_title_untitled)
    return episode.episodeNumber?.let { stringResource(R.string.tv_title_episode_numbered, it, name) } ?: name
}

private fun episodeMinutes(episode: MediaItem): Int? =
    episode.durationSeconds?.let { (it / 60).roundToInt().coerceAtLeast(1) } ?: episode.episode?.runtimeMinutes

/** "23m left" part way in, else the runtime. */
private fun episodeLength(episode: MediaItem): String? =
    if (episode.fraction != null) episode.minutesLeft?.let(::timeLeft) else episodeMinutes(episode)?.let(::formatMinutes)

/** The focused episode, read while skimming: its code, name, length, and overview. */
@Composable
private fun EpisodePreview(episode: MediaItem) {
    AnimatedContent(
        targetState = episode,
        contentKey = { it.id },
        transitionSpec = { fadeIn(tween(220)) togetherWith fadeOut(tween(140)) },
        label = "episode-preview",
        modifier = Modifier.padding(horizontal = TvHorizontalPadding).fillMaxWidth(.72f).height(92.dp).padding(top = 2.dp),
    ) { shown ->
        Column {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                (episodeCode(shown) ?: shown.label?.shortCode)?.let {
                    Text(it, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary, maxLines = 1)
                }
                Text(
                    shown.episode?.name?.takeIf { it.isNotBlank() } ?: shown.label?.title ?: stringResource(R.string.tv_title_untitled),
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                val facts = listOfNotNull(
                    episodeLength(shown),
                    if (shown.watched) stringResource(R.string.tv_watched) else null,
                ).joinToString("  ·  ")
                if (facts.isNotEmpty()) {
                    Text(facts, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                }
            }
            shown.episode?.overview?.takeIf { it.isNotBlank() }?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 6.dp),
                )
            }
        }
    }
}

// ---- Versions ----

@Composable
private fun VersionsDialog(versions: List<MediaItem>, selectedId: String?, onPick: (MediaItem) -> Unit, onDismiss: () -> Unit) {
    TvModalDialog(
        onDismiss = onDismiss,
        title = stringResource(R.string.tv_title_choose_version),
        subtitle = pluralStringResource(R.plurals.tv_title_version_count, versions.size, versions.size),
        maxWidth = 640.dp,
    ) {
        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 340.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            items(versions, key = { it.id }) { item ->
                val on = item.id == selectedId
                ListItem(
                    selected = on,
                    onClick = { onPick(item) },
                    headlineContent = { Text(versionTitle(item), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    supportingContent = versionDetail(item)?.let { line -> { Text(line, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
                    trailingContent = if (on) {
                        { Icon(Icons.Filled.Check, contentDescription = null) }
                    } else {
                        null
                    },
                )
            }
        }
        Spacer(Modifier.height(20.dp))
        TvDialogButtons(confirmLabel = stringResource(CoreR.string.common_close), onConfirm = onDismiss)
    }
}

/** "Director's Cut · 4K · Dolby Vision", or the file's own name when nothing tells versions apart. */
private fun versionTitle(item: MediaItem): String {
    val video = item.probe?.video
    val parts = listOfNotNull(item.edition, video?.resolution, video?.let { dynamicRanges(it).firstOrNull() })
    return parts.joinToString(" · ").ifEmpty { item.label?.title ?: item.container?.uppercase() ?: AppText.get(R.string.tv_title_untitled) }
}

private fun versionDetail(item: MediaItem): String? {
    val audio = item.probe?.audio?.let { tracks -> tracks.firstOrNull { it.default } ?: tracks.firstOrNull() }
    return listOfNotNull(
        audio?.let { listOfNotNull(it.format, it.layout).joinToString(" ").ifBlank { null } },
        item.container?.uppercase(),
        item.sizeBytes?.let(::formatBytes),
        item.durationSeconds?.let { formatMinutes((it / 60).roundToInt().coerceAtLeast(1)) },
    ).joinToString("  ·  ").ifEmpty { null }
}

// ---- Cast ----

private fun creditOrder(kind: String): Int = when (kind) {
    "actor" -> 0
    "director" -> 1
    "writer" -> 2
    else -> 3
}

/** The character for an actor, else what they did. */
@Composable
internal fun creditRole(credit: Credit): String? = when (credit.kind) {
    "actor" -> credit.role?.takeIf { it.isNotBlank() }
    "director" -> stringResource(R.string.tv_title_person_directing)
    "writer" -> stringResource(R.string.tv_title_person_writing)
    else -> credit.role?.takeIf { it.isNotBlank() }
}

/** Round photos of the people credited; a press opens their page. */
@Composable
internal fun DetailCastRow(cast: List<Credit>, onOpenPerson: (String, Int?) -> Unit) {
    LazyRow(
        contentPadding = PaddingValues(horizontal = TvHorizontalPadding, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
    ) {
        items(cast) { credit ->
            TvPersonCard(
                name = credit.name,
                role = creditRole(credit),
                photo = credit.photo,
                onClick = { onOpenPerson(credit.name, credit.tmdbId?.toIntOrNull()) },
            )
        }
    }
}

// ---- Pieces the detail pages share: Title, CatalogTitle, and Person ----

internal fun FocusRequester.requestFocusSafely(): Boolean = runCatching { requestFocus() }.getOrDefault(false)

/**
 * Scrolls [state] so item [index] sits at the top as soon as focus enters
 * it, so each section of a detail page arrives whole instead of edging in.
 */
internal fun Modifier.detailSnapOnFocus(state: LazyListState, index: Int, scope: CoroutineScope): Modifier =
    onFocusChanged { if (it.hasFocus) scope.launch { state.animateScrollToItem(index) } }.focusGroup()

/**
 * The art behind a detail page: full bleed, fading into the page from the
 * left, where the words go, and from the bottom, where the rows go. It
 * dims once the page scrolls past its header.
 */
@Composable
internal fun DetailBackdrop(artwork: Artwork?, dimmed: Boolean, modifier: Modifier = Modifier) {
    val alpha by animateFloatAsState(if (dimmed) .3f else 1f, tween(450), label = "backdrop")
    val surface = MatineePalette.Surface
    Box(modifier.fillMaxSize().graphicsLayer { this.alpha = alpha }) {
        if (artwork != null) ArtImage(artwork, Modifier.fillMaxSize(), size = "large", fallback = surface)
        Box(
            Modifier.fillMaxSize().background(
                Brush.horizontalGradient(
                    0f to surface,
                    .28f to surface.copy(alpha = .9f),
                    .6f to surface.copy(alpha = .4f),
                    1f to Color.Transparent,
                ),
            ),
        )
        Box(
            Modifier.fillMaxSize().background(
                Brush.verticalGradient(
                    0f to surface.copy(alpha = .45f),
                    .2f to Color.Transparent,
                    .55f to surface.copy(alpha = .15f),
                    .86f to surface.copy(alpha = .92f),
                    1f to surface,
                ),
            ),
        )
    }
}

/**
 * A detail page's header: a quiet Back at the top left, then [text] in the
 * left part of the screen, so the artwork shows on the right, and the
 * [actions] row under it. It's at least [minHeight] tall, so the first row
 * under it only peeks in.
 */
/** Back's distance from the top of a detail page. */
private val DetailBackTop = 10.dp

@Composable
internal fun DetailHero(
    minHeight: Dp,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    text: @Composable () -> Unit,
    actions: @Composable () -> Unit,
) {
    Box(modifier.fillMaxWidth().heightIn(min = minHeight)) {
        DetailBackButton(onBack, Modifier.align(Alignment.TopStart).padding(start = TvHorizontalPadding - 8.dp, top = DetailBackTop))
        Column(
            Modifier.align(Alignment.BottomStart).fillMaxWidth()
                // Clear of Back (40 dp) above it.
                .padding(start = TvHorizontalPadding, end = TvHorizontalPadding, top = DetailBackTop + 40.dp + 4.dp),
        ) {
            Column(Modifier.fillMaxWidth(.62f)) { text() }
            Row(
                Modifier.padding(top = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                actions()
            }
        }
    }
}

@Composable
internal fun DetailBackButton(onBack: () -> Unit, modifier: Modifier = Modifier) {
    IconButton(
        onClick = onBack,
        modifier = modifier.tvFocusMemory(),
        colors = IconButtonDefaults.colors(
            containerColor = Color.Black.copy(alpha = .32f),
            contentColor = Color.White.copy(alpha = .86f),
        ),
    ) {
        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(CoreR.string.common_back))
    }
}

/** The title's logo when it has one, else its name, big. */
@Composable
internal fun DetailTitleArt(logo: Artwork?, name: String, modifier: Modifier = Modifier) {
    var failed by remember(logo?.id) { mutableStateOf(false) }
    if (logo != null && !failed) {
        AsyncImage(
            model = Server.artwork(logo.id, "medium"),
            contentDescription = name,
            modifier = modifier.height(72.dp).widthIn(max = 380.dp),
            onError = { failed = true },
            alignment = Alignment.CenterStart,
            contentScale = ContentScale.Fit,
        )
    } else {
        Text(
            name,
            style = MaterialTheme.typography.displaySmall,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = modifier,
        )
    }
}

/**
 * A secondary action: its icon at rest, and its words beside it while it
 * has focus, so a row of them stays short and still says what each does.
 */
@Composable
internal fun DetailIconAction(
    icon: ImageVector,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tint: Color? = null,
    enabled: Boolean = true,
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.tvFocusMemory(),
        enabled = enabled,
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
        interactionSource = interaction,
    ) {
        Icon(
            icon,
            contentDescription = if (focused) null else label,
            tint = tint ?: LocalContentColor.current,
            modifier = Modifier.size(TvButtonIconSize),
        )
        AnimatedVisibility(
            visible = focused,
            enter = fadeIn(tween(160)) + expandHorizontally(tween(200)),
            exit = fadeOut(tween(120)) + shrinkHorizontally(tween(160)),
        ) {
            Row {
                Spacer(Modifier.width(ButtonDefaults.IconSpacing))
                Text(label, maxLines = 1)
            }
        }
    }
}

/**
 * An overview or a biography, [maxLines] long. When it doesn't fit, it
 * can take focus, says there's more, and opens the whole text.
 */
@Composable
internal fun DetailOverview(text: String, dialogTitle: String, modifier: Modifier = Modifier, maxLines: Int = 3) {
    var overflowing by remember(text) { mutableStateOf(false) }
    var open by remember { mutableStateOf(false) }
    val body = @Composable {
        Text(
            text,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface.copy(alpha = .86f),
            maxLines = maxLines,
            overflow = TextOverflow.Ellipsis,
            onTextLayout = { if (it.hasVisualOverflow) overflowing = true },
        )
    }
    if (overflowing) {
        val shape = RoundedCornerShape(8.dp)
        Surface(
            onClick = { open = true },
            // Out by its own padding, so the words line up with the rest.
            modifier = modifier.offset(x = (-10).dp).tvFocusMemory(),
            shape = ClickableSurfaceDefaults.shape(shape),
            colors = ClickableSurfaceDefaults.colors(
                containerColor = Color.Transparent,
                contentColor = MaterialTheme.colorScheme.onSurface,
                focusedContainerColor = Color.White.copy(alpha = .08f),
                focusedContentColor = MaterialTheme.colorScheme.onSurface,
            ),
            scale = TvSurfaceScale(1.02f),
            border = TvSurfaceBorder(2.dp, shape),
        ) {
            Column(Modifier.padding(horizontal = 10.dp, vertical = 4.dp)) {
                body()
                Text(
                    stringResource(CoreR.string.common_more),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    } else {
        Box(modifier) { body() }
    }
    if (open) DetailLongTextDialog(dialogTitle, text, onDismiss = { open = false })
}

/** A long text in a dialog. Up and Down scroll it while there's more; then Down reaches Close. */
@Composable
internal fun DetailLongTextDialog(title: String, text: String, onDismiss: () -> Unit) {
    TvModalDialog(onDismiss = onDismiss, title = title, maxWidth = 760.dp) {
        val scroll = rememberScrollState()
        val scope = rememberCoroutineScope()
        val step = 180f
        Box(
            Modifier.fillMaxWidth().heightIn(max = 300.dp)
                .onPreviewKeyEvent { event ->
                    if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                    when (event.key) {
                        Key.DirectionDown -> (scroll.value < scroll.maxValue).also { more -> if (more) scope.launch { scroll.animateScrollBy(step) } }
                        Key.DirectionUp -> (scroll.value > 0).also { more -> if (more) scope.launch { scroll.animateScrollBy(-step) } }
                        else -> false
                    }
                }
                .then(if (scroll.maxValue > 0) Modifier.focusable() else Modifier)
                .verticalScroll(scroll),
        ) {
            Text(text, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onSurface)
        }
        Spacer(Modifier.height(24.dp))
        TvDialogButtons(confirmLabel = stringResource(CoreR.string.common_close), onConfirm = onDismiss)
    }
}

/** A row's place while it loads: cards of [cardWidth] that breathe. */
@Composable
internal fun DetailRowLoading(cardWidth: Dp, aspectRatio: Float, modifier: Modifier = Modifier, count: Int = 6) {
    val pulse by rememberInfiniteTransition(label = "row-loading").animateFloat(
        initialValue = .35f,
        targetValue = .75f,
        animationSpec = infiniteRepeatable(tween(900), RepeatMode.Reverse),
        label = "pulse",
    )
    Row(
        modifier.fillMaxWidth().padding(horizontal = TvHorizontalPadding, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(TvRowSpacing),
    ) {
        repeat(count) {
            Box(
                Modifier.width(cardWidth).aspectRatio(aspectRatio)
                    .graphicsLayer { alpha = pulse }
                    .clip(TvCardShape)
                    .background(MatineePalette.SurfaceContainerHigh),
            )
        }
    }
}

/** A row that didn't load: why, and a way to try again in its place. */
@Composable
internal fun DetailInlineError(message: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().padding(horizontal = TvHorizontalPadding, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.weight(1f, fill = false),
        )
        OutlinedButton(onClick = onRetry, modifier = Modifier.tvFocusMemory()) {
            Text(stringResource(R.string.tv_retry))
        }
    }
}

/** A checkbox row for a dialog's list, as the season picker uses. */
@Composable
internal fun DetailCheckItem(
    checked: Boolean,
    enabled: Boolean,
    headline: String,
    supporting: String?,
    onClick: () -> Unit,
) {
    ListItem(
        selected = checked,
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.fillMaxWidth(),
        headlineContent = { Text(headline, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        supportingContent = supporting?.let { line -> { Text(line, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
        leadingContent = {
            if (enabled) {
                Checkbox(checked = checked, onCheckedChange = null)
            } else {
                Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(20.dp))
            }
        },
    )
}
