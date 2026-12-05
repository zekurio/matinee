package dev.matinee.tv

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.tv.material3.Button
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.FilterChip
import androidx.tv.material3.Icon
import androidx.tv.material3.ListItem
import androidx.tv.material3.ListItemDefaults
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.Chapter
import dev.matinee.core.MatineePalette
import dev.matinee.core.MediaItem
import dev.matinee.core.PlaybackQualities
import dev.matinee.core.PlaybackStart
import dev.matinee.core.TitleDetail
import dev.matinee.core.TrackChoice
import dev.matinee.core.TrickplayFrame
import dev.matinee.core.TrickplayImages
import dev.matinee.core.TrickplayTileCache
import dev.matinee.core.dynamicRanges
import dev.matinee.core.episodeRuntimeMinutes
import dev.matinee.core.formatBitrate
import dev.matinee.core.formatMinutes
import dev.matinee.core.formatTime
import dev.matinee.core.isoLanguageName
import dev.matinee.core.load
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonName
import dev.matinee.core.speedLabel
import dev.matinee.core.timeLeft
import kotlinx.coroutines.android.awaitFrame
import kotlin.math.abs
import kotlin.math.roundToInt
import dev.matinee.core.R as CoreR

/**
 * A panel that slides in from the right. Focus stays inside it while
 * [trapped] says it's open; Back closes it (the player's BackHandler).
 */
@Composable
internal fun SideDrawer(
    title: String,
    trapped: () -> Boolean,
    width: Dp = 360.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val shape = RoundedCornerShape(topStart = 24.dp, bottomStart = 24.dp)
    Column(
        Modifier.fillMaxHeight().width(width)
            .clip(shape)
            .background(
                Brush.horizontalGradient(
                    listOf(MatineePalette.SurfaceContainer.copy(alpha = .97f), MatineePalette.SurfaceContainerLow.copy(alpha = .99f)),
                ),
            )
            .border(1.dp, Color.White.copy(alpha = .06f), shape)
            .padding(start = 22.dp, end = OsdSide, top = OsdVertical, bottom = 16.dp)
            .focusProperties { onExit = { if (trapped()) cancelFocusChange() } }
            .focusGroup(),
    ) {
        Text(title, style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.onSurface, maxLines = 1)
        Spacer(Modifier.height(14.dp))
        content()
    }
}

/** One row of a drawer's list. [thumbAt] draws the trickplay frame there instead of the radio dot. */
private class Choice(
    val key: String,
    val title: String,
    val detail: String? = null,
    val selected: Boolean = false,
    val badge: String? = null,
    val thumbAt: Double? = null,
    val onPick: () -> Unit,
)

@Composable
private fun drawerItemColors() = ListItemDefaults.colors(
    containerColor = Color.Transparent,
    contentColor = MaterialTheme.colorScheme.onSurface,
    focusedContainerColor = MaterialTheme.colorScheme.onSurface,
    focusedContentColor = MaterialTheme.colorScheme.surface,
    selectedContainerColor = MatineePalette.SurfaceContainerHighest,
    selectedContentColor = MaterialTheme.colorScheme.onSurface,
    focusedSelectedContainerColor = MaterialTheme.colorScheme.onSurface,
    focusedSelectedContentColor = MaterialTheme.colorScheme.surface,
)

/** A radio mark in the row's own colour, so it inverts with the row under focus. */
@Composable
private fun RadioDot(selected: Boolean) {
    val color = LocalContentColor.current
    Canvas(Modifier.size(22.dp)) {
        val r = size.minDimension / 2f
        drawCircle(color, r - 1.dp.toPx(), style = Stroke(width = 2.dp.toPx()))
        if (selected) drawCircle(color, r * .45f)
    }
}

@Composable
private fun RowBadge(text: String) {
    val color = LocalContentColor.current
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        color = color,
        maxLines = 1,
        modifier = Modifier.border(1.dp, color.copy(alpha = .6f), RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 2.dp),
    )
}

/** A drawer's choices; the selected one is in view and, with [autoFocus], takes focus when it opens. */
@Composable
private fun ColumnScope.ChoiceList(
    choices: List<Choice>,
    autoFocus: Boolean,
    thumbs: Pair<String, TrickplayImages>? = null,
    trickplayCache: TrickplayTileCache? = null,
) {
    val selectedIndex = choices.indexOfFirst { it.selected }.coerceAtLeast(0)
    val state = rememberLazyListState(initialFirstVisibleItemIndex = (selectedIndex - 2).coerceAtLeast(0))
    val target = remember { FocusRequester() }
    if (autoFocus) {
        LaunchedEffect(Unit) {
            repeat(20) {
                awaitFrame()
                if (target.ask()) return@LaunchedEffect
            }
        }
    }
    LazyColumn(
        state = state,
        modifier = Modifier.weight(1f).fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(6.dp),
        contentPadding = PaddingValues(vertical = 6.dp),
    ) {
        itemsIndexed(choices, key = { _, c -> c.key }) { index, choice ->
            val thumbAt = choice.thumbAt
            ListItem(
                selected = choice.selected,
                onClick = choice.onPick,
                headlineContent = { Text(choice.title, maxLines = 2, overflow = TextOverflow.Ellipsis) },
                modifier = if (index == selectedIndex) Modifier.focusRequester(target) else Modifier,
                supportingContent = choice.detail?.let { d -> { Text(d, maxLines = 1, overflow = TextOverflow.Ellipsis) } },
                leadingContent = {
                    if (thumbs != null && thumbAt != null && trickplayCache != null) {
                        TrickplayFrame(
                            itemId = thumbs.first,
                            images = thumbs.second,
                            seconds = thumbAt,
                            cache = trickplayCache,
                            modifier = Modifier.width(96.dp)
                                .aspectRatio(thumbs.second.width.toFloat() / thumbs.second.height.coerceAtLeast(1))
                                .clip(RoundedCornerShape(6.dp))
                                .background(Color.Black),
                        )
                    } else {
                        RadioDot(choice.selected)
                    }
                },
                trailingContent = choice.badge?.let { b -> { RowBadge(b) } },
                shape = ListItemDefaults.shape(shape = RoundedCornerShape(12.dp)),
                colors = drawerItemColors(),
            )
        }
    }
}

/** Subtitles and audio, as the server offers them, in two tabs. The server's own pick says Default. */
@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
internal fun ColumnScope.TracksDrawer(
    start: PlaybackStart,
    serverSubtitle: String?,
    serverAudio: Int?,
    onChoose: (TrackChoice) -> Unit,
) {
    var tab by remember { mutableIntStateOf(0) }
    var touched by remember { mutableStateOf(false) }
    val current = start.trackChoice()
    val defaultLabel = stringResource(R.string.tv_player_default)
    val forcedLabel = stringResource(R.string.tv_player_forced)
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        listOf(R.string.tv_player_subtitles, R.string.tv_player_audio).forEachIndexed { index, label ->
            FilterChip(
                selected = tab == index,
                onClick = {
                    tab = index
                    touched = true
                },
                border = TvChipBorder(),
                colors = TvChipColors(),
                modifier = Modifier.onFocusChanged {
                    if (it.isFocused) {
                        tab = index
                        touched = true
                    }
                },
            ) { Text(stringResource(label)) }
        }
    }
    Spacer(Modifier.height(14.dp))
    val choices = if (tab == 0) {
        listOf(
            Choice(
                key = "off",
                title = stringResource(R.string.tv_player_off),
                detail = stringResource(R.string.tv_player_no_subtitles),
                selected = start.subtitle == null,
                badge = defaultLabel.takeIf { serverSubtitle == null },
                onPick = { onChoose(current.copy(subtitleId = null, subtitlesOff = true)) },
            ),
        ) + start.subtitleTracks.map { t ->
            Choice(
                key = "s:${t.id}",
                title = t.label,
                detail = listOfNotNull(
                    t.format?.uppercase(),
                    "SDH".takeIf { t.sdh },
                    forcedLabel.takeIf { t.forced },
                ).joinToString(" · ").ifEmpty { null },
                selected = start.subtitle?.id == t.id,
                badge = defaultLabel.takeIf { serverSubtitle == t.id },
                onPick = { onChoose(current.copy(subtitleId = t.id, subtitlesOff = false)) },
            )
        }
    } else {
        start.audioTracks.map { t ->
            val audioDetail = t.detail?.takeIf { it.isNotBlank() }
                ?: isoLanguageName(t.language)?.takeIf { !t.label.contains(it, ignoreCase = true) }
            Choice(
                key = "a:${t.index}",
                title = t.label,
                detail = audioDetail,
                selected = start.audio?.index == t.index,
                badge = defaultLabel.takeIf { serverAudio == t.index },
                onPick = { onChoose(current.copy(audio = t.index)) },
            )
        }
    }
    key(tab) { ChoiceList(choices, autoFocus = !touched) }
}

/** The file as it is (when account limits allow), or one of the server's encodes for a slower connection. */
@Composable
internal fun ColumnScope.QualityDrawer(start: PlaybackStart, onChoose: (TrackChoice) -> Unit) {
    val current = start.trackChoice()
    val video = start.item.probe?.video
    val originalDetail = video?.let { v ->
        listOfNotNull(v.resolution?.let(::resolutionName), dynamicRanges(v).firstOrNull(), v.format).joinToString(" · ").ifEmpty { null }
    }
    val originalTitle = stringResource(R.string.tv_player_original)
    val choices = buildList {
        if (start.original) {
            add(
                Choice(
                    key = PlaybackQualities.ORIGINAL,
                    title = originalTitle,
                    detail = originalDetail,
                    selected = start.qualities.none { it.id == start.quality },
                    onPick = { onChoose(current.copy(quality = PlaybackQualities.ORIGINAL)) },
                ),
            )
        }
        start.qualities.forEach { q ->
            add(
                Choice(
                    key = q.id,
                    title = resolutionName("${q.height}p"),
                    detail = q.bitrate.takeIf { it > 0 }?.let(::formatBitrate),
                    selected = start.quality == q.id,
                    onPick = { onChoose(current.copy(quality = q.id)) },
                ),
            )
        }
    }
    ChoiceList(choices, autoFocus = true)
}

@Composable
internal fun ColumnScope.SpeedDrawer(speed: Float, speeds: List<Float>, onSpeed: (Float) -> Unit) {
    val normal = stringResource(R.string.tv_player_speed_normal)
    val choices = speeds.map { s ->
        Choice(
            key = s.toString(),
            title = speedLabel(s),
            detail = normal.takeIf { s == 1f },
            selected = abs(speed - s) < .01f,
            onPick = { onSpeed(s) },
        )
    }
    ChoiceList(choices, autoFocus = true)
}

@Composable
internal fun ColumnScope.ChaptersDrawer(
    itemId: String,
    chapters: List<Chapter>,
    trickplay: TrickplayImages?,
    trickplayCache: TrickplayTileCache,
    position: Double,
    onSeek: (Chapter) -> Unit,
) {
    val activeIndex = chapters.indexOfLast { position >= it.startSeconds }
    val playing = stringResource(R.string.tv_player_playing)
    val choices = chapters.mapIndexed { index, chapter ->
        Choice(
            key = "c:$index",
            title = chapterTitle(chapter, index),
            detail = formatTime(chapter.startSeconds.roundToInt()),
            selected = index == activeIndex,
            badge = playing.takeIf { index == activeIndex },
            thumbAt = chapter.startSeconds + 1,
            onPick = { onSeek(chapter) },
        )
    }
    ChoiceList(choices, autoFocus = true, thumbs = trickplay?.let { itemId to it }, trickplayCache = trickplayCache)
}

@Composable
private fun ColumnScope.DrawerError(message: String, onRetry: () -> Unit) {
    Column(
        Modifier.weight(1f).fillMaxWidth(),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
        Spacer(Modifier.height(14.dp))
        Button(onClick = onRetry) { Text(stringResource(CoreR.string.common_try_again)) }
    }
}

/** The show's episodes, a season at a time, the one playing focused. */
@Composable
internal fun ColumnScope.EpisodesDrawer(start: PlaybackStart, onPlay: (String) -> Unit) {
    val titleId = start.item.title?.id ?: return
    var attempt by remember { mutableIntStateOf(0) }
    val loaded by load(titleId to attempt) { Api.title(titleId) }
    val result = loaded
    val detail = result?.getOrNull()
    when {
        result == null -> TvLoading(Modifier.weight(1f))
        detail == null -> DrawerError(peopleMessage(result.exceptionOrNull(), stringResource(R.string.tv_load_failed))) { attempt++ }
        else -> EpisodesBody(detail, start, onPlay)
    }
}

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
private fun ColumnScope.EpisodesBody(detail: TitleDetail, start: PlaybackStart, onPlay: (String) -> Unit) {
    val item = start.item
    val seasons = remember(detail) {
        buildList {
            detail.seasons.forEach { add(it.number to seasonName(it.name, it.number)) }
            detail.specials?.let { add(it.number to (it.name?.takeIf(String::isNotBlank) ?: AppText.get(CoreR.string.title_specials))) }
        }
    }
    var picked by remember(detail.id) { mutableStateOf(item.seasonNumber) }
    var touched by remember { mutableStateOf(false) }
    val season = seasons.firstOrNull { it.first == picked } ?: seasons.firstOrNull()
    if (season == null) {
        Text(detail.name, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    if (seasons.size > 1) {
        LazyRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            contentPadding = PaddingValues(vertical = 6.dp, horizontal = 2.dp),
        ) {
            items(seasons, key = { it.first ?: -1 }) { (number, label) ->
                FilterChip(
                    selected = number == season.first,
                    onClick = {
                        picked = number
                        touched = true
                    },
                    border = TvChipBorder(),
                    colors = TvChipColors(),
                ) { Text(label) }
            }
        }
    } else {
        Text(season.second, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
    Spacer(Modifier.height(12.dp))
    key(season.first) {
        var attempt by remember { mutableIntStateOf(0) }
        val episodes by load(Triple(detail.id, season.first, attempt)) { Api.items(detail.id, season.first) }
        val state = episodes
        val list = state?.getOrNull()
        when {
            state == null -> TvLoading(Modifier.weight(1f))
            list == null -> DrawerError(peopleMessage(state.exceptionOrNull(), stringResource(R.string.tv_load_failed))) { attempt++ }
            else -> {
                val playingIndex = list.indexOfFirst { it.id == item.id }
                val focusIndex = playingIndex.coerceAtLeast(0)
                val listState = rememberLazyListState(initialFirstVisibleItemIndex = (playingIndex - 1).coerceAtLeast(0))
                val target = remember { FocusRequester() }
                if (!touched) {
                    LaunchedEffect(list) {
                        repeat(20) {
                            awaitFrame()
                            if (target.ask()) return@LaunchedEffect
                        }
                    }
                }
                LazyColumn(
                    state = listState,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    contentPadding = PaddingValues(vertical = 6.dp),
                ) {
                    itemsIndexed(list, key = { _, e -> e.id }) { index, episode ->
                        EpisodeRow(
                            episode = episode,
                            playing = episode.id == item.id,
                            onClick = { if (episode.id != item.id) onPlay(episode.id) },
                            modifier = if (index == focusIndex) Modifier.focusRequester(target) else Modifier,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EpisodeRow(episode: MediaItem, playing: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val progress = episode.fraction
    val name = episode.episode?.name?.takeIf { it.isNotBlank() } ?: episode.label?.title ?: stringResource(R.string.tv_player_untitled)
    val code = episode.episodeNumber?.let { stringResource(R.string.tv_player_episode_short, it) }
    val minutes = episodeRuntimeMinutes(episode)
    val detail = when {
        playing -> stringResource(R.string.tv_player_playing)
        episode.watched -> stringResource(R.string.tv_player_watched)
        else -> episode.minutesLeft?.takeIf { progress != null }?.let(::timeLeft) ?: minutes?.let(::formatMinutes)
    }
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(14.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (playing) MatineePalette.SurfaceContainerHighest else Color.Transparent,
            contentColor = MaterialTheme.colorScheme.onSurface,
            focusedContainerColor = MaterialTheme.colorScheme.onSurface,
            focusedContentColor = MaterialTheme.colorScheme.surface,
        ),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.02f),
    ) {
        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.width(140.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(8.dp))) {
                ArtImage(episode.episode?.still ?: episode.title?.images?.backdrop, Modifier.fillMaxSize(), size = "small")
                if (progress != null) {
                    Box(
                        Modifier.align(Alignment.BottomCenter).fillMaxWidth().padding(horizontal = 8.dp, vertical = 6.dp)
                            .height(3.dp).clip(Pill).background(Color.White.copy(alpha = .3f)),
                    ) {
                        Box(Modifier.fillMaxWidth(progress).height(3.dp).background(MaterialTheme.colorScheme.primary))
                    }
                }
                if (episode.watched && !playing) {
                    Box(
                        Modifier.align(Alignment.TopEnd).padding(6.dp).size(22.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(14.dp))
                    }
                }
                if (playing) {
                    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .35f)), contentAlignment = Alignment.Center) {
                        Icon(Icons.Filled.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(32.dp))
                    }
                }
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    listOfNotNull(code, name).joinToString(" · "),
                    style = MaterialTheme.typography.titleSmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (detail != null) {
                    Text(
                        detail,
                        style = MaterialTheme.typography.bodySmall,
                        color = LocalContentColor.current.copy(alpha = .72f),
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
            }
        }
    }
}
