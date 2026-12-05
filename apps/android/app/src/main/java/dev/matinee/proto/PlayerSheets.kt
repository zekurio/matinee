package dev.matinee.proto

import androidx.annotation.OptIn as AndroidOptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.rememberSliderState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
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
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.LocalTrackOption
import dev.matinee.core.MediaItem
import dev.matinee.core.PlaybackController
import dev.matinee.core.PlaybackQualities
import dev.matinee.core.PlaybackStart
import dev.matinee.core.TitleDetail
import dev.matinee.core.TrackChoice
import dev.matinee.core.episodeRuntimeMinutes
import dev.matinee.core.formatBitrate
import dev.matinee.core.formatMinutes
import dev.matinee.core.isoLanguageName
import dev.matinee.core.load
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonName
import dev.matinee.core.speedLabel
import dev.matinee.core.timeLeft
import kotlin.math.abs
import kotlin.math.roundToInt
import dev.matinee.core.R as CoreR

private const val MIN_SPEED = .25f
private const val MAX_SPEED = 2f

/** How far a column's heading sits in, so it lines up with the labels past the check. */
private val TrackLabelInset = 36.dp

/** The sheet that slides in from the right, for the episodes and quality lists. */
@Composable
internal fun SideSheet(title: String, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxHeight().width(340.dp)
            .background(scheme.surfaceContainerLow, RoundedCornerShape(topStart = 28.dp, bottomStart = 28.dp))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
            .padding(horizontal = 20.dp, vertical = 12.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.titleLarge.forNames(), modifier = Modifier.weight(1f))
            IconButton(onClick = onClose) { Icon(Icons.Filled.Close, contentDescription = stringResource(CoreR.string.common_close)) }
        }
        content()
    }
}

/** One choice in a track column. */
private class TrackOption(val label: String, val detail: String?, val serverPick: Boolean, val pick: (TrackChoice) -> TrackChoice)

/**
 * Audio and subtitles side by side over the dimmed picture, each column scrolling on its own.
 * Picks wait for Apply: each one asks the server for the stream again, and changing both should
 * cost one restart.
 */
@Composable
internal fun TrackPanel(
    start: PlaybackStart,
    serverSubtitle: String?,
    serverAudio: Int?,
    onChoose: (TrackChoice) -> Unit,
    onClose: () -> Unit,
) {
    val current = remember(start) { start.trackChoice() }
    var draft by remember(current) { mutableStateOf(current) }
    val audio = start.audioTracks.map { t ->
        val detail = t.detail?.takeIf { it.isNotBlank() }
            ?: isoLanguageName(t.language)?.takeIf { !t.label.contains(it, ignoreCase = true) }
        TrackOption(t.label, detail, serverAudio == t.index) { it.copy(audio = t.index) }
    }
    val forced = stringResource(R.string.player_forced)
    val subtitles = listOf(
        TrackOption(stringResource(R.string.player_off), stringResource(R.string.player_no_subtitles), serverSubtitle == null) {
            it.copy(subtitleId = null, subtitlesOff = true)
        },
    ) + start.subtitleTracks.map { t ->
        TrackOption(
            t.label,
            listOfNotNull(t.format?.uppercase(), "SDH".takeIf { t.sdh }, forced.takeIf { t.forced }).joinToString(" · ").ifEmpty { null },
            serverSubtitle == t.id,
        ) { it.copy(subtitleId = t.id, subtitlesOff = false) }
    }

    Box(
        Modifier.fillMaxSize().background(Color.Black.copy(alpha = .88f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
            .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
            .padding(start = SeekBarSide, end = SeekBarSide, top = 20.dp, bottom = 12.dp),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().fillMaxHeight()) {
            Row(Modifier.fillMaxWidth().weight(1f), horizontalArrangement = Arrangement.spacedBy(48.dp)) {
                val columnModifier = Modifier.weight(1f).fillMaxHeight()
                if (audio.isNotEmpty()) TrackColumn(stringResource(R.string.player_audio), audio, draft, { draft = it }, columnModifier)
                TrackColumn(stringResource(R.string.player_subtitles), subtitles, draft, { draft = it }, columnModifier)
            }
            Row(
                Modifier.fillMaxWidth().padding(top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(onClick = onClose, colors = ButtonDefaults.textButtonColors(contentColor = Color.White)) {
                    Text(stringResource(CoreR.string.common_cancel))
                }
                Button(onClick = { onChoose(draft) }, enabled = draft != current) { Text(stringResource(R.string.player_apply)) }
            }
        }
    }
}

/**
 * Offline track picker for downloaded files: lets the viewer switch embedded audio and subtitle
 * tracks directly on ExoPlayer when there is no server to negotiate with.
 */
@AndroidOptIn(UnstableApi::class)
@Composable
internal fun LocalTrackPanel(controller: PlaybackController, onClose: () -> Unit) {
    var version by remember { mutableIntStateOf(0) }
    val audio = remember(controller, version) { controller.localAudioTracks() }
    val subtitles = remember(controller, version) { controller.localSubtitleTracks() }

    Box(
        Modifier.fillMaxSize().background(Color.Black.copy(alpha = .88f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
            .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
            .padding(start = SeekBarSide, end = SeekBarSide, top = 20.dp, bottom = 12.dp),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().fillMaxHeight()) {
            Row(Modifier.fillMaxWidth().weight(1f), horizontalArrangement = Arrangement.spacedBy(48.dp)) {
                if (audio.isNotEmpty()) {
                    LocalTrackColumn(
                        title = stringResource(R.string.player_audio),
                        options = audio,
                        includeOff = false,
                        onPick = { option ->
                            controller.selectLocalTrack(C.TRACK_TYPE_AUDIO, option)
                            version++
                        },
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                    )
                }
                LocalTrackColumn(
                    title = stringResource(R.string.player_subtitles),
                    options = subtitles,
                    includeOff = true,
                    onPick = { option ->
                        controller.selectLocalTrack(C.TRACK_TYPE_TEXT, option)
                        version++
                    },
                    modifier = Modifier.weight(1f).fillMaxHeight(),
                )
            }
            Row(
                Modifier.fillMaxWidth().padding(top = 8.dp),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Button(onClick = onClose) { Text(stringResource(CoreR.string.common_done)) }
            }
        }
    }
}

@Composable
private fun LocalTrackColumn(
    title: String,
    options: List<LocalTrackOption>,
    includeOff: Boolean,
    onPick: (LocalTrackOption?) -> Unit,
    modifier: Modifier,
) {
    val noneSelected = options.none { it.selected }
    Column(modifier) {
        Text(
            title,
            style = MaterialTheme.typography.titleMedium,
            color = Color.White,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = TrackLabelInset, bottom = 4.dp),
        )
        LazyColumn(modifier = Modifier.fillMaxWidth().weight(1f).selectableGroup()) {
            if (includeOff) {
                item(key = "off") {
                    TrackRow(
                        TrackOption(stringResource(R.string.player_off), stringResource(R.string.player_no_subtitles), false) { it },
                        selected = noneSelected,
                    ) { onPick(null) }
                }
            }
            items(options, key = { "${it.groupIndex}:${it.trackIndex}" }) { option ->
                TrackRow(
                    TrackOption(option.label, null, false) { it },
                    selected = option.selected,
                ) { onPick(option) }
            }
        }
    }
}

@Composable
private fun TrackColumn(title: String, options: List<TrackOption>, draft: TrackChoice, onPick: (TrackChoice) -> Unit, modifier: Modifier) {
    val listState = rememberLazyListState(
        initialFirstVisibleItemIndex = (options.indexOfFirst { it.pick(draft) == draft } - 1).coerceAtLeast(0),
    )
    Column(modifier) {
        Text(
            title,
            style = MaterialTheme.typography.titleMedium,
            color = Color.White,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(start = TrackLabelInset, bottom = 4.dp),
        )
        LazyColumn(state = listState, modifier = Modifier.fillMaxWidth().weight(1f).selectableGroup()) {
            items(options) { option ->
                val selected = option.pick(draft) == draft
                TrackRow(option, selected) { onPick(option.pick(draft)) }
            }
        }
    }
}

@Composable
private fun TrackRow(option: TrackOption, selected: Boolean, onClick: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .selectable(selected = selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 4.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            if (selected) Icon(Icons.Filled.Check, contentDescription = null, tint = scheme.primary, modifier = Modifier.size(20.dp))
        }
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    option.label,
                    style = MaterialTheme.typography.bodyLarge.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal),
                    color = if (selected) Color.White else Color.White.copy(alpha = .75f),
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (option.serverPick) {
                    Spacer(Modifier.width(8.dp))
                    Box(Modifier.background(scheme.secondaryContainer, RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 2.dp)) {
                        Text(stringResource(R.string.player_default), style = MaterialTheme.typography.labelSmall, color = scheme.onSecondaryContainer)
                    }
                }
            }
            option.detail?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = .55f))
            }
        }
    }
}

/** Quality on its own: one pick, so it takes effect as soon as it's made. */
@Composable
internal fun QualitySheet(start: PlaybackStart, onChoose: (TrackChoice) -> Unit, onClose: () -> Unit) {
    val current = remember(start) { start.trackChoice() }
    val options = qualityOptions(start)
    SideSheet(stringResource(R.string.player_quality), onClose) {
        Spacer(Modifier.height(6.dp))
        LazyColumn(Modifier.fillMaxWidth().weight(1f).selectableGroup()) {
            items(options) { option ->
                val selected = option.pick(current) == current
                TrackRow(option, selected) { if (!selected) onChoose(option.pick(current)) }
            }
        }
    }
}

@Composable
private fun qualityOptions(start: PlaybackStart): List<TrackOption> {
    val video = start.item.probe?.video
    val fileAsIs = stringResource(R.string.player_file_as_is)
    val originalTitle = stringResource(R.string.player_original)
    val originalDetail = listOfNotNull(
        video?.resolution?.let { if (it == "2160p") "4K" else it },
        video?.dynamicRange?.takeIf { it != "SDR" },
        video?.format,
    ).joinToString(" · ").ifEmpty { fileAsIs }
    return buildList {
        if (start.original) {
            add(TrackOption(originalTitle, originalDetail, false) { it.copy(quality = PlaybackQualities.ORIGINAL) })
        }
        start.qualities.forEach { q ->
            val label = if (q.height >= 2160) "4K" else "${q.height}p"
            val rate = q.bitrate.takeIf { it > 0 }?.let(::formatBitrate)
            add(TrackOption(label, rate, false) { it.copy(quality = q.id) })
        }
    }
}

/** Speed along the bottom, with the picture left in view above to judge it by. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
internal fun SpeedPanel(speed: Float, presets: List<Float>, onSpeed: (Float) -> Unit, onClose: () -> Unit) {
    var current by remember { mutableFloatStateOf(speed) }
    val sliderState = rememberSliderState(value = speed.coerceIn(MIN_SPEED, MAX_SPEED), steps = 34, trackRange = MIN_SPEED..MAX_SPEED)

    Box(
        Modifier.fillMaxSize().clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClose),
        contentAlignment = Alignment.BottomCenter,
    ) {
        Column(
            Modifier.fillMaxWidth()
                .background(Brush.verticalGradient(0f to Color.Transparent, .3f to Color.Black.copy(alpha = .7f), 1f to Color.Black.copy(alpha = .9f)))
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                .padding(start = SeekBarSide, end = SeekBarSide, top = 40.dp, bottom = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Column(Modifier.widthIn(max = 720.dp).fillMaxWidth()) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        stringResource(R.string.player_speed),
                        style = MaterialTheme.typography.titleMedium,
                        color = Color.White.copy(alpha = .75f),
                        modifier = Modifier.alignByBaseline(),
                    )
                    Spacer(Modifier.width(12.dp))
                    Text(
                        speedLabel(current),
                        style = MaterialTheme.typography.headlineMedium.copy(fontFeatureSettings = "tnum"),
                        color = Color.White,
                        modifier = Modifier.alignByBaseline().weight(1f),
                    )
                    IconButton(onClick = onClose) {
                        Icon(Icons.Filled.Close, contentDescription = stringResource(CoreR.string.common_close), tint = Color.White)
                    }
                }
                Slider(
                    state = sliderState,
                    onValueChange = { value ->
                        val snapped = (value * 20f).roundToInt() / 20f
                        sliderState.value = snapped
                        if (snapped != current) {
                            current = snapped
                            onSpeed(snapped)
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                    track = { state -> SliderDefaults.Track(sliderState = state, drawStopIndicator = null, drawTick = { _, _ -> }) },
                )
                Spacer(Modifier.height(8.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
                    presets.forEachIndexed { index, preset ->
                        ToggleButton(
                            checked = abs(current - preset) < .001f,
                            onCheckedChange = { checked ->
                                if (checked) {
                                    current = preset
                                    sliderState.value = preset.coerceIn(MIN_SPEED, MAX_SPEED)
                                    onSpeed(preset)
                                }
                            },
                            shapes = when (index) {
                                0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                                presets.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                                else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                            },
                            contentPadding = PaddingValues(horizontal = 4.dp),
                            colors = ToggleButtonDefaults.colors(
                                containerColor = MaterialTheme.colorScheme.surfaceContainerHigh,
                                contentColor = MaterialTheme.colorScheme.onSurface,
                            ),
                            modifier = Modifier.weight(1f),
                        ) { Text(speedLabel(preset), maxLines = 1, softWrap = false) }
                    }
                }
            }
        }
    }
}

private data class SeasonPick(val number: Int?, val label: String)

/** The show's episodes, a season at a time, with the one playing in reach. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
internal fun EpisodesSheet(start: PlaybackStart, onPlay: (String) -> Unit, onClose: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val titleId = start.item.title?.id
    var attempt by remember { mutableIntStateOf(0) }
    val loaded by load(titleId to attempt) { titleId?.let { Api.title(it) } }
    val result = loaded

    SideSheet(stringResource(R.string.player_episodes), onClose) {
        Spacer(Modifier.height(6.dp))
        when {
            titleId == null -> Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                Text(stringResource(R.string.player_no_episodes), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
            }
            result == null -> Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) { LoadingIndicator() }
            result.isFailure -> Column(
                Modifier.fillMaxWidth().weight(1f),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    peopleMessage(result.exceptionOrNull(), stringResource(R.string.player_episodes_failed)),
                    style = MaterialTheme.typography.bodyMedium,
                    color = scheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(12.dp))
                Button(onClick = { attempt++ }) { Text(stringResource(CoreR.string.common_try_again)) }
            }
            else -> {
                val detail = result.getOrNull()
                val seasons = remember(detail) {
                    buildList {
                        detail?.seasons?.forEach { add(SeasonPick(it.number, seasonName(it.name, it.number))) }
                        detail?.specials?.let { add(SeasonPick(it.number, AppText.get(R.string.player_specials))) }
                    }
                }
                if (detail == null || seasons.isEmpty()) {
                    Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                        Text(stringResource(R.string.player_no_episodes), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
                    }
                } else {
                    EpisodesBody(detail, seasons, start, onPlay)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ColumnScope.EpisodesBody(
    detail: TitleDetail,
    seasons: List<SeasonPick>,
    start: PlaybackStart,
    onPlay: (String) -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    var picked by remember(detail.id) { mutableStateOf(start.item.seasonNumber) }
    val season = seasons.firstOrNull { it.number == picked } ?: seasons.first()
    var episodeAttempt by remember { mutableIntStateOf(0) }
    val episodes by load(detail.id to season.number to episodeAttempt) { Api.items(detail.id, season.number) }

    if (seasons.size == 1) {
        Text(season.label, style = MaterialTheme.typography.labelLarge, color = scheme.onSurfaceVariant)
    } else {
        LazyRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(seasons, key = { it.number ?: -1 }) { choice ->
                FilterChip(
                    selected = choice.number == season.number,
                    onClick = { picked = choice.number },
                    label = { Text(choice.label) },
                )
            }
        }
    }
    Spacer(Modifier.height(8.dp))

    val state = episodes
    when {
        state == null -> Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) { LoadingIndicator() }
        state.isFailure -> Column(
            Modifier.fillMaxWidth().weight(1f),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                peopleMessage(state.exceptionOrNull(), stringResource(R.string.player_episodes_failed)),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(12.dp))
            Button(onClick = { episodeAttempt++ }) { Text(stringResource(CoreR.string.common_try_again)) }
        }
        else -> {
            val list = state.getOrNull().orEmpty()
            if (list.isEmpty()) {
                Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                    Text(stringResource(R.string.player_no_episodes), style = MaterialTheme.typography.bodyMedium, color = scheme.onSurfaceVariant)
                }
            } else {
                val listState = rememberLazyListState()
                val playingIndex = list.indexOfFirst { it.id == start.item.id }
                LaunchedEffect(list, playingIndex) {
                    if (playingIndex > 0) listState.scrollToItem(playingIndex)
                }
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxWidth().weight(1f),
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    items(list, key = { it.id }) { episode ->
                        EpisodeSheetRow(
                            episode = episode,
                            playing = episode.id == start.item.id,
                            onPlay = { if (episode.id != start.item.id) onPlay(episode.id) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EpisodeSheetRow(episode: MediaItem, playing: Boolean, onPlay: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val progress = episode.fraction
    val minutes = episodeRuntimeMinutes(episode)
    val name = episode.episode?.name ?: episode.label?.title ?: stringResource(R.string.player_untitled)
    val code = episode.episodeNumber?.let { AppText.get(R.string.player_episode_short, it) }
    val detail = when {
        episode.watched -> stringResource(R.string.player_watched)
        else -> progress?.let { episode.minutesLeft }?.let(::timeLeft) ?: minutes?.let(::formatMinutes).orEmpty()
    }

    Row(
        Modifier.fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(if (playing) scheme.secondaryContainer else Color.Transparent)
            .clickable(onClick = onPlay)
            .padding(8.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Box(
            Modifier.width(120.dp).aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(12.dp))
                .background(scheme.surfaceContainerHighest),
        ) {
            ArtImage(episode.episode?.still, Modifier.matchParentSize())
            if (progress != null) {
                WatchProgress(progress, Modifier.align(Alignment.BottomCenter).padding(6.dp))
            }
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                listOfNotNull(code, name).joinToString(" · "),
                style = MaterialTheme.typography.titleSmall,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(2.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                if (episode.watched && !playing) {
                    Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(14.dp), tint = scheme.primary)
                    Spacer(Modifier.width(4.dp))
                }
                Text(
                    if (playing) stringResource(R.string.player_playing) else detail,
                    style = MaterialTheme.typography.bodySmall.copy(fontWeight = if (playing || progress != null) FontWeight.SemiBold else FontWeight.Normal),
                    color = if (playing) scheme.primary else scheme.onSurfaceVariant,
                )
            }
        }
    }
}
