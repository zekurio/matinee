package io.github.zekurio.matinee.ui.player

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.zekurio.matinee.api.MediaSegment
import io.github.zekurio.matinee.api.PlaybackQualityPreset
import io.github.zekurio.matinee.core.formatPlaybackClock
import io.github.zekurio.matinee.platform.MediaCommandKind
import io.github.zekurio.matinee.platform.MediaControlInfo
import io.github.zekurio.matinee.platform.MediaControlState
import io.github.zekurio.matinee.platform.PlaybackPhase
import io.github.zekurio.matinee.platform.PlayerEngineKind
import io.github.zekurio.matinee.platform.SubtitleEdge
import io.github.zekurio.matinee.platform.VideoFit
import io.github.zekurio.matinee.platform.VideoViewport
import io.github.zekurio.matinee.platform.currentTimeMillis
import io.github.zekurio.matinee.player.PlayerPreferences
import io.github.zekurio.matinee.player.PlayerSessionController
import io.github.zekurio.matinee.player.PlayerUiError
import io.github.zekurio.matinee.player.PlayerUiState
import io.github.zekurio.matinee.player.SubtitleDelayLock
import io.github.zekurio.matinee.player.VttCue
import io.github.zekurio.matinee.player.matchingRefreshRate
import io.github.zekurio.matinee.player.trickplayCell
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.ui.kit.ActionSheet
import io.github.zekurio.matinee.ui.kit.ActionSheetItem
import io.github.zekurio.matinee.ui.kit.ButtonLook
import io.github.zekurio.matinee.ui.kit.ButtonSize
import io.github.zekurio.matinee.ui.kit.KitBadge
import io.github.zekurio.matinee.ui.kit.KitIcon
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.KitSheet
import io.github.zekurio.matinee.ui.kit.KitSlider
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeButton
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.Spinner
import io.github.zekurio.matinee.ui.tv.TvButton
import io.github.zekurio.matinee.ui.tv.TvSidePanel
import kotlinx.coroutines.delay
import kotlin.math.roundToInt

private enum class PlayerPanel { NONE, AUDIO, SUBTITLES, SPEED, QUALITY, STATS, SETTINGS }

private val PLAYBACK_RATES = listOf(0.5, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0)

@Composable
fun PlayerScreen(
    graph: AppGraph,
    itemId: String,
    startAt: Double?,
    onBack: () -> Unit,
    onSwitchItem: (String) -> Unit,
) {
    val session = remember(itemId, startAt) { graph.openPlaybackSession(itemId, startAt) }
    if (session == null) {
        LaunchedEffect(itemId) { onBack() }
        return
    }

    val state by session.state.collectAsState()
    val prefs by graph.playerPrefs.state.collectAsState()
    val inPip by graph.platform.playerSystem.pictureInPictureActive.collectAsState()
    val foreground by graph.platform.appForeground.collectAsState()
    val isTv = graph.platform.device.isTv
    val strings = MatineeTheme.strings

    // Fullscreen, refresh-rate matching, PiP caption swap, and cleanup lifecycle.
    DisposableEffect(session) {
        val owner = session.hashCode()
        graph.platform.playerHost.setFullscreen(owner, true)
        onDispose {
            graph.platform.playerHost.setFullscreen(owner, false)
            graph.platform.playerSystem.setAutoPictureInPicture(false)
            graph.platform.playerSystem.hideMedia()
            graph.platform.display.preferRefreshRate(null)
            session.close()
        }
    }

    LaunchedEffect(state.videoFrameRate, prefs.matchFrameRate) {
        if (prefs.matchFrameRate && state.videoFrameRate != null) {
            val match = matchingRefreshRate(state.videoFrameRate, graph.platform.display.refreshRates())
            graph.platform.display.preferRefreshRate(match)
        } else {
            graph.platform.display.preferRefreshRate(null)
        }
    }

    LaunchedEffect(inPip) {
        if (graph.platform.playerSystem.pipVideoOnly) {
            session.setDrawCaptionsInPlayer(inPip)
        }
    }

    LaunchedEffect(foreground, inPip, state.wantsPlay) {
        val away = !foreground && !inPip
        session.setAway(away)
        graph.platform.playerSystem.setAutoPictureInPicture(state.wantsPlay && !isTv && graph.platform.playerSystem.hasPictureInPicture())
    }

    LaunchedEffect(state.item?.id, state.item?.label?.show) {
        val item = state.item ?: return@LaunchedEffect
        val title = item.label.title ?: item.label.show
        val subtitle = item.label.code?.let { "${item.label.show} · $it" }
        graph.platform.playerSystem.showMedia(
            MediaControlInfo(
                title = title,
                subtitle = subtitle,
                playLabel = strings.playerPlay,
                pauseLabel = strings.playerPause,
                backMs = (graph.session.state.value.currentUser?.playback?.skipBackSeconds ?: 10) * 1000L,
                aheadMs = (graph.session.state.value.currentUser?.playback?.skipForwardSeconds ?: 30) * 1000L,
            ),
        )
    }

    LaunchedEffect(state.playing, state.phase, state.positionSeconds.toLong(), state.durationSeconds.toLong(), state.rate) {
        graph.platform.playerSystem.setMediaState(
            MediaControlState(
                playing = state.playing,
                phase = state.phase,
                positionMs = (state.positionSeconds * 1000.0).toLong(),
                durationMs = state.durationSeconds.takeIf { it > 0.0 }?.let { (it * 1000.0).toLong() },
                rate = state.rate,
            ),
        )
    }

    LaunchedEffect(session) {
        graph.platform.playerSystem.mediaCommands.collect { cmd ->
            when (cmd.kind) {
                MediaCommandKind.PLAY -> session.play()
                MediaCommandKind.PAUSE -> session.pause()
                MediaCommandKind.SEEK_TO -> cmd.positionMs?.let { session.seekTo(it / 1000.0) }
                MediaCommandKind.BACK -> {
                    val sec = (graph.session.state.value.currentUser?.playback?.skipBackSeconds ?: 10).toDouble()
                    session.skipBy(-sec)
                }
                MediaCommandKind.AHEAD -> {
                    val sec = (graph.session.state.value.currentUser?.playback?.skipForwardSeconds ?: 30).toDouble()
                    session.skipBy(sec)
                }
            }
        }
    }

    MatineeTheme.AlwaysDark {
        // Transparent root box lets the native video surface (SurfaceView / AVSampleBufferDisplayLayer) show through!
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Transparent)
                .onGloballyPositioned { coords ->
                    val b = coords.boundsInWindow()
                    session.setViewport(
                        VideoViewport(
                            left = b.left.roundToInt(),
                            top = b.top.roundToInt(),
                            width = b.width.roundToInt().coerceAtLeast(1),
                            height = b.height.roundToInt().coerceAtLeast(1),
                        ),
                    )
                },
        ) {
            // WebVTT subtitle overlay (hidden when player draws captions in iOS PiP).
            if (!state.drawCaptionsInPlayer) {
                val cues = remember(state.webVtt, state.positionSeconds, state.subtitleDelayMs) {
                    state.webVtt?.at(state.positionSeconds - state.subtitleDelayMs / 1000.0).orEmpty()
                }
                if (cues.isNotEmpty()) {
                    SubtitleOverlay(
                        cues = cues,
                        prefs = prefs,
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(horizontal = if (isTv) 72.dp else 24.dp, vertical = if (isTv) 48.dp else 32.dp),
                    )
                }
            }

            if (inPip) {
                // During PiP keep the frame completely clean.
                return@Box
            }

            if (isTv) {
                TvPlayerOverlay(
                    graph = graph,
                    session = session,
                    state = state,
                    prefs = prefs,
                    onBack = onBack,
                    onSwitchItem = onSwitchItem,
                )
            } else {
                HandsetPlayerOverlay(
                    graph = graph,
                    session = session,
                    state = state,
                    prefs = prefs,
                    onBack = onBack,
                    onSwitchItem = onSwitchItem,
                )
            }
        }
    }
}

@Composable
private fun SubtitleOverlay(
    cues: List<VttCue>,
    prefs: PlayerPreferences,
    modifier: Modifier = Modifier,
) {
    val text = MatineeTheme.text
    val fg = Color(prefs.subtitleColor.argb.toInt())
    val bg = Color(prefs.subtitleBackground.argb.toInt())
    val shadow = when (prefs.subtitleEdge) {
        SubtitleEdge.NONE -> null
        SubtitleEdge.SHADOW -> Shadow(color = Color.Black.copy(alpha = 0.85f), offset = Offset(1.5f, 2f), blurRadius = 4f)
        SubtitleEdge.OUTLINE -> Shadow(color = Color.Black, offset = Offset(0f, 0f), blurRadius = 5f)
        SubtitleEdge.RAISED -> Shadow(color = Color.Black.copy(alpha = 0.9f), offset = Offset(0f, 2f), blurRadius = 2f)
        SubtitleEdge.DEPRESSED -> Shadow(color = Color.Black.copy(alpha = 0.9f), offset = Offset(0f, -2f), blurRadius = 2f)
    }

    Column(
        modifier = modifier,
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        for (cue in cues) {
            Column(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(bg)
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                for (line in cue.lines) {
                    val annotated = buildAnnotatedString {
                        for (span in line) {
                            pushStyle(
                                SpanStyle(
                                    color = fg,
                                    fontWeight = if (span.bold) FontWeight.Bold else FontWeight.Medium,
                                    fontStyle = if (span.italic) FontStyle.Italic else FontStyle.Normal,
                                    textDecoration = if (span.underline) TextDecoration.Underline else TextDecoration.None,
                                    shadow = shadow,
                                ),
                            )
                            append(span.text)
                            pop()
                        }
                    }
                    BasicText(
                        text = annotated,
                        style = text.base.copy(
                            fontSize = (18.0 * prefs.subtitleScale).coerceIn(12.0, 42.0).sp,
                            lineHeight = (24.0 * prefs.subtitleScale).coerceIn(16.0, 52.0).sp,
                            textAlign = TextAlign.Center,
                        ),
                    )
                }
            }
        }
    }
}

@Composable
private fun HandsetPlayerOverlay(
    graph: AppGraph,
    session: PlayerSessionController,
    state: PlayerUiState,
    prefs: PlayerPreferences,
    onBack: () -> Unit,
    onSwitchItem: (String) -> Unit,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    var controlsVisible by remember { mutableStateOf(true) }
    var locked by remember { mutableStateOf(false) }
    var activePanel by remember { mutableStateOf(PlayerPanel.NONE) }
    var scrubbing by remember { mutableStateOf(false) }
    var scrubPosition by remember { mutableDoubleStateOf(0.0) }
    var gestureHud by remember { mutableStateOf<String?>(null) }
    var brightnessLevel by remember { mutableFloatStateOf(graph.platform.playerSystem.levels().brightness.toFloat()) }
    var volumeLevel by remember { mutableFloatStateOf((graph.platform.playerSystem.levels().volume ?: 0.5).toFloat()) }
    var upNextDismissed by remember(state.itemId) { mutableStateOf(false) }

    val skipBackSec = (graph.session.state.value.currentUser?.playback?.skipBackSeconds ?: 10).toDouble()
    val skipFwdSec = (graph.session.state.value.currentUser?.playback?.skipForwardSeconds ?: 30).toDouble()

    LaunchedEffect(controlsVisible, state.playing, activePanel, scrubbing) {
        if (controlsVisible && state.playing && activePanel == PlayerPanel.NONE && !scrubbing) {
            delay(4_000L)
            controlsVisible = false
        }
    }

    LaunchedEffect(gestureHud) {
        if (gestureHud != null) {
            delay(1_200L)
            gestureHud = null
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pointerInput(locked, skipBackSec, skipFwdSec) {
                detectTapGestures(
                    onTap = { controlsVisible = !controlsVisible },
                    onDoubleTap = { offset ->
                        if (locked) return@detectTapGestures
                        if (offset.x < size.width / 2f) {
                            session.skipBy(-skipBackSec)
                            gestureHud = "-${skipBackSec.toInt()}s"
                        } else {
                            session.skipBy(skipFwdSec)
                            gestureHud = "+${skipFwdSec.toInt()}s"
                        }
                    },
                )
            }
            .pointerInput(locked) {
                detectVerticalDragGestures { change, dragAmount ->
                    if (locked) return@detectVerticalDragGestures
                    val delta = -dragAmount / (size.height.coerceAtLeast(1) * 0.7f)
                    if (change.position.x < size.width / 2f) {
                        brightnessLevel = (brightnessLevel + delta).coerceIn(0.02f, 1f)
                        graph.platform.playerSystem.setBrightness(brightnessLevel.toDouble())
                        gestureHud = "${(brightnessLevel * 100).roundToInt()}%"
                    } else {
                        volumeLevel = (volumeLevel + delta).coerceIn(0f, 1f)
                        graph.platform.playerSystem.setVolume(volumeLevel.toDouble())
                        gestureHud = "${(volumeLevel * 100).roundToInt()}%"
                    }
                }
            },
    ) {
        // Error state
        state.error?.let { err ->
            PlayerErrorOverlay(
                error = err,
                canSwitchEngine = graph.platform.playerHost.supportsMedia3,
                currentEngine = state.engine,
                onRetry = { session.retry() },
                onSwitchEngine = {
                    val next = if (state.engine == PlayerEngineKind.MPV) PlayerEngineKind.MEDIA3 else PlayerEngineKind.MPV
                    graph.playerPrefs.update { it.copy(engine = next) }
                    session.retry()
                },
                onBack = onBack,
            )
            return@Box
        }

        // Buffering / Waiting for server indicator
        if (state.busy || state.phase == PlaybackPhase.BUFFERING) {
            Column(
                modifier = Modifier.align(Alignment.Center),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Spinner(size = 32.dp, color = Color.White)
                if (state.waitingForServer) {
                    BasicText(
                        text = strings.playerWaiting,
                        style = text.sm.copy(color = Color.White.copy(alpha = 0.85f)),
                    )
                }
            }
        }

        // Gesture HUD pill
        gestureHud?.let { hud ->
            Box(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .padding(top = 56.dp)
                    .clip(CircleShape)
                    .background(Color.Black.copy(alpha = 0.72f))
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            ) {
                BasicText(text = hud, style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = Color.White))
            }
        }

        // Skip active segment pill (Intro / Credits / Recap)
        val seg = state.activeSegment
        if (seg != null && !locked) {
            Box(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 20.dp, bottom = if (controlsVisible) 128.dp else 28.dp),
            ) {
                MatineeButton(
                    onClick = { session.skipActiveSegment() },
                    label = skipLabelFor(seg, strings),
                    icon = Lucide.skipForward,
                    look = ButtonLook.INVERSE,
                    size = ButtonSize.SM,
                )
            }
        }

        // Up Next card
        val nextEp = state.nextEpisode
        if (state.showUpNext && nextEp != null && !upNextDismissed && !locked) {
            Row(
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .padding(end = 20.dp, bottom = if (controlsVisible) 128.dp else 28.dp)
                    .clip(RoundedCornerShape(KitRadius.panel))
                    .background(colors.popover)
                    .border(1.dp, colors.border, RoundedCornerShape(KitRadius.panel))
                    .padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    BasicText(text = strings.playerUpNext, style = text.xs.copy(color = colors.mutedForeground))
                    BasicText(
                        text = nextEp.label.title ?: nextEp.label.code ?: nextEp.label.show,
                        style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                        maxLines = 1,
                    )
                }
                MatineeButton(
                    onClick = { upNextDismissed = true },
                    icon = Lucide.x,
                    look = ButtonLook.GHOST,
                    size = ButtonSize.ICON_SM,
                )
                MatineeButton(
                    onClick = { onSwitchItem(nextEp.id) },
                    label = strings.playerPlay,
                    look = ButtonLook.PRIMARY,
                    size = ButtonSize.SM,
                )
            }
        }

        // Controls overlay
        AnimatedVisibility(
            visible = controlsVisible,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize(),
        ) {
            if (locked) {
                Box(modifier = Modifier.fillMaxSize().padding(24.dp)) {
                    MatineeButton(
                        onClick = { locked = false },
                        label = strings.playerUnlock,
                        icon = Lucide.lock,
                        look = ButtonLook.SCRIM,
                        size = ButtonSize.SM,
                        modifier = Modifier.align(Alignment.BottomCenter),
                    )
                }
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                0f to Color.Black.copy(alpha = 0.72f),
                                0.25f to Color.Black.copy(alpha = 0.12f),
                                0.70f to Color.Black.copy(alpha = 0.15f),
                                1f to Color.Black.copy(alpha = 0.84f),
                            ),
                        )
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalArrangement = Arrangement.SpaceBetween,
                ) {
                    // Top bar
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        MatineeButton(onClick = onBack, icon = Lucide.arrowLeft, look = ButtonLook.SCRIM, size = ButtonSize.ICON)
                        Column(modifier = Modifier.weight(1f)) {
                            BasicText(
                                text = state.item?.label?.title ?: state.item?.label?.show ?: "",
                                style = text.base.copy(fontWeight = FontWeight.SemiBold, color = Color.White),
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            state.item?.label?.code?.let { code ->
                                BasicText(
                                    text = "${state.item?.label?.show ?: ""} · $code",
                                    style = text.xs.copy(color = Color.White.copy(alpha = 0.72f)),
                                    maxLines = 1,
                                )
                            }
                        }
                        if (graph.platform.playerSystem.hasPictureInPicture()) {
                            MatineeButton(
                                onClick = { graph.platform.playerSystem.enterPictureInPicture() },
                                icon = Lucide.pictureInPicture,
                                look = ButtonLook.SCRIM,
                                size = ButtonSize.ICON,
                            )
                        }
                        MatineeButton(
                            onClick = { locked = true },
                            icon = Lucide.lock,
                            look = ButtonLook.SCRIM,
                            size = ButtonSize.ICON,
                        )
                        MatineeButton(
                            onClick = { activePanel = PlayerPanel.SETTINGS },
                            icon = Lucide.settings,
                            look = ButtonLook.SCRIM,
                            size = ButtonSize.ICON,
                        )
                    }

                    // Center transport
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterHorizontally),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        state.previousEpisode?.let { prev ->
                            MatineeButton(
                                onClick = { onSwitchItem(prev.id) },
                                icon = Lucide.skipBack,
                                look = ButtonLook.SCRIM,
                                size = ButtonSize.ICON,
                            )
                        }
                        MatineeButton(
                            onClick = { session.skipBy(-skipBackSec) },
                            icon = Lucide.rotateCcw,
                            look = ButtonLook.SCRIM,
                            size = ButtonSize.ICON,
                        )
                        MatineeButton(
                            onClick = { session.togglePlayPause() },
                            icon = if (state.wantsPlay) Lucide.pause else Lucide.play,
                            look = ButtonLook.INVERSE,
                            size = ButtonSize.XL,
                        )
                        MatineeButton(
                            onClick = { session.skipBy(skipFwdSec) },
                            icon = Lucide.rotateCw,
                            look = ButtonLook.SCRIM,
                            size = ButtonSize.ICON,
                        )
                        state.nextEpisode?.let { next ->
                            MatineeButton(
                                onClick = { onSwitchItem(next.id) },
                                icon = Lucide.skipForward,
                                look = ButtonLook.SCRIM,
                                size = ButtonSize.ICON,
                            )
                        }
                    }

                    // Bottom bar: timeline + quick pills
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        val shownPos = if (scrubbing) scrubPosition else state.positionSeconds
                        val dur = state.durationSeconds.coerceAtLeast(1.0)
                        val tp = state.trickplay
                        if (scrubbing && tp != null) {
                            val cell = trickplayCell(tp, shownPos)
                            if (cell != null) {
                                Box(
                                    modifier = Modifier
                                        .align(Alignment.CenterHorizontally)
                                        .clip(RoundedCornerShape(KitRadius.md))
                                        .background(Color.Black.copy(alpha = 0.82f))
                                        .border(1.dp, Color.White.copy(alpha = 0.2f), RoundedCornerShape(KitRadius.md))
                                        .padding(horizontal = 10.dp, vertical = 4.dp),
                                ) {
                                    BasicText(
                                        text = formatPlaybackClock(shownPos),
                                        style = text.xs.copy(fontWeight = FontWeight.SemiBold, color = Color.White),
                                    )
                                }
                            }
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            BasicText(
                                text = formatPlaybackClock(shownPos),
                                style = text.xs.copy(color = Color.White),
                            )
                            KitSlider(
                                value = shownPos.toFloat().coerceIn(0f, dur.toFloat()),
                                valueRange = 0f..dur.toFloat(),
                                onValueChange = { v ->
                                    scrubbing = true
                                    scrubPosition = v.toDouble()
                                },
                                onValueChangeFinished = {
                                    scrubbing = false
                                    session.seekTo(scrubPosition)
                                },
                                trackColor = Color.White.copy(alpha = 0.25f),
                                activeColor = colors.accent,
                                modifier = Modifier.weight(1f),
                            )
                            BasicText(
                                text = formatPlaybackClock(state.durationSeconds),
                                style = text.xs.copy(color = Color.White.copy(alpha = 0.8f)),
                            )
                        }
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            MatineeButton(
                                onClick = { activePanel = PlayerPanel.AUDIO },
                                label = state.activeAudio?.label ?: strings.playerMenuAudio,
                                icon = Lucide.volume,
                                look = ButtonLook.SCRIM,
                                size = ButtonSize.SM,
                            )
                            MatineeButton(
                                onClick = { activePanel = PlayerPanel.SUBTITLES },
                                label = state.activeSubtitle?.label ?: strings.playerMenuSubtitles,
                                icon = Lucide.captions,
                                look = ButtonLook.SCRIM,
                                size = ButtonSize.SM,
                            )
                            MatineeButton(
                                onClick = { activePanel = PlayerPanel.SPEED },
                                label = "${state.rate}x",
                                look = ButtonLook.SCRIM,
                                size = ButtonSize.SM,
                            )
                            if (!state.offline && state.qualities.isNotEmpty()) {
                                val activeQ = state.qualities.firstOrNull { it.id == state.quality }
                                MatineeButton(
                                    onClick = { activePanel = PlayerPanel.QUALITY },
                                    label = activeQ?.let { qualityPresetLabel(it, strings) } ?: strings.playerQualityOriginal,
                                    look = ButtonLook.SCRIM,
                                    size = ButtonSize.SM,
                                )
                            }
                            MatineeButton(
                                onClick = {
                                    val nextFit = VideoFit.entries[(state.fit.ordinal + 1) % VideoFit.entries.size]
                                    session.setVideoFit(nextFit)
                                },
                                icon = Lucide.monitor,
                                look = ButtonLook.SCRIM,
                                size = ButtonSize.ICON_SM,
                            )
                        }
                    }
                }
            }
        }

        // Player bottom sheets
        when (activePanel) {
            PlayerPanel.AUDIO -> ActionSheet(
                title = strings.playerMenuAudio,
                onDismiss = { activePanel = PlayerPanel.NONE },
                items = state.audioTracks.map { tr ->
                    ActionSheetItem(
                        label = tr.label,
                        subtitle = listOfNotNull(tr.format, tr.layout).joinToString(" · ").takeIf { it.isNotEmpty() },
                        selected = state.activeAudio?.index == tr.index,
                        onClick = { session.selectAudio(tr.index) },
                    )
                },
            )
            PlayerPanel.SUBTITLES -> KitSheet(
                title = strings.playerMenuSubtitles,
                onDismiss = { activePanel = PlayerPanel.NONE },
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    BasicText(
                        text = "${strings.playerSubtitleDelay}: ${state.subtitleDelayMs} ms",
                        style = text.sm.copy(color = colors.foreground),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        MatineeButton(
                            onClick = { session.adjustSubtitleDelay(-250) },
                            label = "-0.25s",
                            look = ButtonLook.OUTLINE,
                            size = ButtonSize.SM,
                            enabled = state.subtitleDelayLock == SubtitleDelayLock.NONE,
                        )
                        MatineeButton(
                            onClick = { session.adjustSubtitleDelay(250) },
                            label = "+0.25s",
                            look = ButtonLook.OUTLINE,
                            size = ButtonSize.SM,
                            enabled = state.subtitleDelayLock == SubtitleDelayLock.NONE,
                        )
                    }
                }
                val offSelected = state.activeSubtitle == null
                MatineeButton(
                    onClick = {
                        session.selectSubtitle(null)
                        activePanel = PlayerPanel.NONE
                    },
                    label = strings.playerSubtitlesOff,
                    look = if (offSelected) ButtonLook.PRIMARY else ButtonLook.GHOST,
                    modifier = Modifier.fillMaxWidth(),
                )
                for (tr in state.subtitleTracks) {
                    MatineeButton(
                        onClick = {
                            session.selectSubtitle(tr.id)
                            activePanel = PlayerPanel.NONE
                        },
                        label = tr.label,
                        look = if (state.activeSubtitle?.id == tr.id) ButtonLook.PRIMARY else ButtonLook.GHOST,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            PlayerPanel.SPEED -> ActionSheet(
                title = strings.playerSpeed,
                onDismiss = { activePanel = PlayerPanel.NONE },
                items = PLAYBACK_RATES.map { r ->
                    ActionSheetItem(
                        label = "${r}x",
                        selected = state.rate == r,
                        onClick = { session.setRate(r) },
                    )
                },
            )
            PlayerPanel.QUALITY -> ActionSheet(
                title = strings.playerQuality,
                onDismiss = { activePanel = PlayerPanel.NONE },
                items = state.qualities.map { q ->
                    ActionSheetItem(
                        label = qualityPresetLabel(q, strings),
                        selected = state.quality == q.id,
                        onClick = { session.selectQuality(q.id) },
                    )
                },
            )
            PlayerPanel.SETTINGS -> ActionSheet(
                title = strings.playerMenuSettings,
                onDismiss = { activePanel = PlayerPanel.NONE },
                items = buildList {
                    add(
                        ActionSheetItem(
                            label = strings.playerStats,
                            icon = Lucide.info,
                            onClick = { activePanel = PlayerPanel.STATS },
                        ),
                    )
                    if (graph.platform.playerHost.supportsMedia3) {
                        val other = if (state.engine == PlayerEngineKind.MPV) PlayerEngineKind.MEDIA3 else PlayerEngineKind.MPV
                        add(
                            ActionSheetItem(
                                label = "Engine: ${state.engine.id.uppercase()} -> ${other.id.uppercase()}",
                                icon = Lucide.gauge,
                                onClick = {
                                    graph.playerPrefs.update { it.copy(engine = other) }
                                    session.retry()
                                },
                            ),
                        )
                    }
                },
            )
            PlayerPanel.STATS -> KitSheet(
                title = strings.playerStats,
                onDismiss = { activePanel = PlayerPanel.NONE },
            ) {
                BasicText("Engine: ${state.engine.id}", style = text.sm.copy(color = colors.foreground))
                BasicText("Method: ${state.method}", style = text.sm.copy(color = colors.foreground))
                BasicText("Resolution: ${state.videoWidth}x${state.videoHeight}", style = text.sm.copy(color = colors.foreground))
                state.videoFrameRate?.let { fps ->
                    BasicText("Frame rate: ${((fps * 1000).roundToInt() / 1000.0)} fps", style = text.sm.copy(color = colors.foreground))
                }
                BasicText("Quality: ${state.quality}", style = text.sm.copy(color = colors.foreground))
                BasicText("Offline: ${state.offline}", style = text.sm.copy(color = colors.foreground))
            }
            PlayerPanel.NONE -> Unit
        }
    }
}

@Composable
private fun TvPlayerOverlay(
    graph: AppGraph,
    session: PlayerSessionController,
    state: PlayerUiState,
    prefs: PlayerPreferences,
    onBack: () -> Unit,
    onSwitchItem: (String) -> Unit,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    var controlsVisible by remember { mutableStateOf(true) }
    var activePanel by remember { mutableStateOf(PlayerPanel.NONE) }
    var lastSeekMs by remember { mutableLongStateOf(0L) }
    var seekStreak by remember { mutableIntStateOf(0) }

    LaunchedEffect(controlsVisible, state.playing, activePanel) {
        if (controlsVisible && state.playing && activePanel == PlayerPanel.NONE) {
            delay(5_000L)
            controlsVisible = false
        }
    }

    fun stepSeek(direction: Int) {
        val now = currentTimeMillis()
        seekStreak = if (now - lastSeekMs < 700L) (seekStreak + 1).coerceAtMost(8) else 0
        lastSeekMs = now
        val step = when {
            seekStreak < 2 -> 10.0
            seekStreak < 4 -> 30.0
            seekStreak < 6 -> 60.0
            else -> 120.0
        }
        session.skipBy(step * direction)
        controlsVisible = true
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .onPreviewKeyEvent { ev ->
                if (ev.type != KeyEventType.KeyUp) return@onPreviewKeyEvent false
                when (ev.key) {
                    Key.Back, Key.Escape -> {
                        when {
                            activePanel != PlayerPanel.NONE -> activePanel = PlayerPanel.NONE
                            controlsVisible -> controlsVisible = false
                            else -> onBack()
                        }
                        true
                    }
                    Key.MediaPlayPause, Key.Spacebar -> {
                        session.togglePlayPause()
                        controlsVisible = true
                        true
                    }
                    Key.DirectionCenter, Key.Enter -> {
                        if (!controlsVisible && activePanel == PlayerPanel.NONE) {
                            session.togglePlayPause()
                            controlsVisible = true
                            true
                        } else {
                            false
                        }
                    }
                    Key.DirectionLeft -> {
                        if (!controlsVisible && activePanel == PlayerPanel.NONE) {
                            stepSeek(-1)
                            true
                        } else {
                            false
                        }
                    }
                    Key.DirectionRight -> {
                        if (!controlsVisible && activePanel == PlayerPanel.NONE) {
                            stepSeek(1)
                            true
                        } else {
                            false
                        }
                    }
                    Key.DirectionUp, Key.DirectionDown -> {
                        if (!controlsVisible) {
                            controlsVisible = true
                            true
                        } else {
                            false
                        }
                    }
                    else -> false
                }
            },
    ) {
        state.error?.let { err ->
            PlayerErrorOverlay(
                error = err,
                canSwitchEngine = graph.platform.playerHost.supportsMedia3,
                currentEngine = state.engine,
                onRetry = { session.retry() },
                onSwitchEngine = {
                    val next = if (state.engine == PlayerEngineKind.MPV) PlayerEngineKind.MEDIA3 else PlayerEngineKind.MPV
                    graph.playerPrefs.update { it.copy(engine = next) }
                    session.retry()
                },
                onBack = onBack,
            )
            return@Box
        }

        if (state.busy || state.phase == PlaybackPhase.BUFFERING) {
            Spinner(size = 40.dp, color = Color.White, modifier = Modifier.align(Alignment.Center))
        }

        state.activeSegment?.let { seg ->
            Box(modifier = Modifier.align(Alignment.BottomEnd).padding(end = 44.dp, bottom = if (controlsVisible) 160.dp else 44.dp)) {
                TvButton(
                    label = skipLabelFor(seg, strings),
                    icon = Lucide.skipForward,
                    primary = true,
                    onClick = { session.skipActiveSegment() },
                )
            }
        }

        AnimatedVisibility(
            visible = controlsVisible && activePanel == PlayerPanel.NONE,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize(),
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0f to Color.Black.copy(alpha = 0.72f),
                            0.25f to Color.Transparent,
                            0.68f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.88f),
                        ),
                    )
                    .padding(horizontal = 44.dp, vertical = 32.dp),
                verticalArrangement = Arrangement.SpaceBetween,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    BasicText(
                        text = state.item?.label?.title ?: state.item?.label?.show ?: "",
                        style = text.xl.copy(fontWeight = FontWeight.SemiBold, color = Color.White),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    state.item?.label?.code?.let { code ->
                        BasicText(
                            text = "${state.item?.label?.show ?: ""} · $code",
                            style = text.sm.copy(color = Color.White.copy(alpha = 0.75f)),
                        )
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    val dur = state.durationSeconds.coerceAtLeast(1.0)
                    val frac = (state.positionSeconds / dur).toFloat().coerceIn(0f, 1f)
                    val bufFrac = (state.bufferedSeconds / dur).toFloat().coerceIn(0f, 1f)

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        BasicText(formatPlaybackClock(state.positionSeconds), style = text.sm.copy(color = Color.White))
                        BasicText(formatPlaybackClock(state.durationSeconds), style = text.sm.copy(color = Color.White.copy(alpha = 0.8f)))
                    }
                    Canvas(modifier = Modifier.fillMaxWidth().height(8.dp)) {
                        val r = CornerRadius(4.dp.toPx(), 4.dp.toPx())
                        drawRoundRect(Color.White.copy(alpha = 0.22f), size = size, cornerRadius = r)
                        drawRoundRect(Color.White.copy(alpha = 0.42f), size = Size(size.width * bufFrac, size.height), cornerRadius = r)
                        drawRoundRect(colors.accent, size = Size(size.width * frac, size.height), cornerRadius = r)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        TvButton(
                            label = if (state.wantsPlay) strings.playerPause else strings.playerPlay,
                            icon = if (state.wantsPlay) Lucide.pause else Lucide.play,
                            primary = true,
                            onClick = { session.togglePlayPause() },
                        )
                        TvButton(label = "-10s", icon = Lucide.rotateCcw, onClick = { stepSeek(-1) })
                        TvButton(label = "+10s", icon = Lucide.rotateCw, onClick = { stepSeek(1) })
                        state.nextEpisode?.let { next ->
                            TvButton(label = strings.playerNextEpisode, icon = Lucide.skipForward, onClick = { onSwitchItem(next.id) })
                        }
                        Spacer(Modifier.weight(1f))
                        TvButton(label = strings.playerMenuAudio, icon = Lucide.volume, onClick = { activePanel = PlayerPanel.AUDIO })
                        TvButton(label = strings.playerMenuSubtitles, icon = Lucide.captions, onClick = { activePanel = PlayerPanel.SUBTITLES })
                        TvButton(label = "${state.rate}x", onClick = { activePanel = PlayerPanel.SPEED })
                        if (state.qualities.isNotEmpty()) {
                            TvButton(label = strings.playerQuality, onClick = { activePanel = PlayerPanel.QUALITY })
                        }
                        TvButton(label = strings.playerStats, icon = Lucide.info, onClick = { activePanel = PlayerPanel.STATS })
                    }
                }
            }
        }

        TvSidePanel(
            visible = activePanel != PlayerPanel.NONE,
            title = when (activePanel) {
                PlayerPanel.AUDIO -> strings.playerMenuAudio
                PlayerPanel.SUBTITLES -> strings.playerMenuSubtitles
                PlayerPanel.SPEED -> strings.playerSpeed
                PlayerPanel.QUALITY -> strings.playerQuality
                PlayerPanel.STATS -> strings.playerStats
                else -> ""
            },
            onDismiss = { activePanel = PlayerPanel.NONE },
        ) {
            when (activePanel) {
                PlayerPanel.AUDIO -> {
                    for (tr in state.audioTracks) {
                        TvButton(
                            label = tr.label,
                            primary = state.activeAudio?.index == tr.index,
                            modifier = Modifier.fillMaxWidth(),
                            onClick = {
                                session.selectAudio(tr.index)
                                activePanel = PlayerPanel.NONE
                            },
                        )
                    }
                }
                PlayerPanel.SUBTITLES -> {
                    TvButton(
                        label = strings.playerSubtitlesOff,
                        primary = state.activeSubtitle == null,
                        modifier = Modifier.fillMaxWidth(),
                        onClick = {
                            session.selectSubtitle(null)
                            activePanel = PlayerPanel.NONE
                        },
                    )
                    for (tr in state.subtitleTracks) {
                        TvButton(
                            label = tr.label,
                            primary = state.activeSubtitle?.id == tr.id,
                            modifier = Modifier.fillMaxWidth(),
                            onClick = {
                                session.selectSubtitle(tr.id)
                                activePanel = PlayerPanel.NONE
                            },
                        )
                    }
                }
                PlayerPanel.SPEED -> {
                    for (r in PLAYBACK_RATES) {
                        TvButton(
                            label = "${r}x",
                            primary = state.rate == r,
                            modifier = Modifier.fillMaxWidth(),
                            onClick = {
                                session.setRate(r)
                                activePanel = PlayerPanel.NONE
                            },
                        )
                    }
                }
                PlayerPanel.QUALITY -> {
                    for (q in state.qualities) {
                        TvButton(
                            label = qualityPresetLabel(q, strings),
                            primary = state.quality == q.id,
                            modifier = Modifier.fillMaxWidth(),
                            onClick = {
                                session.selectQuality(q.id)
                                activePanel = PlayerPanel.NONE
                            },
                        )
                    }
                }
                PlayerPanel.STATS -> {
                    BasicText("Engine: ${state.engine.id}", style = text.sm.copy(color = colors.foreground))
                    BasicText("Method: ${state.method}", style = text.sm.copy(color = colors.foreground))
                    BasicText("Resolution: ${state.videoWidth}x${state.videoHeight}", style = text.sm.copy(color = colors.foreground))
                    BasicText("Quality: ${state.quality}", style = text.sm.copy(color = colors.foreground))
                }
                else -> Unit
            }
        }
    }
}

@Composable
private fun PlayerErrorOverlay(
    error: PlayerUiError,
    canSwitchEngine: Boolean,
    currentEngine: PlayerEngineKind,
    onRetry: () -> Unit,
    onSwitchEngine: () -> Unit,
    onBack: () -> Unit,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val message = when (error) {
        PlayerUiError.ServerUnavailable -> strings.playerErrorLost
        PlayerUiError.Restricted -> strings.playerRestrictedGeneric
        PlayerUiError.TooManyStreams -> strings.playerBusyGeneric
        PlayerUiError.DownloadUnplayable -> strings.playerErrorDownload
        PlayerUiError.Unplayable -> strings.webCommonErrorUnknown
        is PlayerUiError.Generic -> error.message ?: strings.webCommonErrorUnknown
    }
    Box(
        modifier = Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.85f)).padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            KitIcon(icon = Lucide.circleAlert, tint = colors.danger, size = 36.dp)
            BasicText(
                text = message,
                style = text.base.copy(color = Color.White, textAlign = TextAlign.Center),
            )
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                MatineeButton(onClick = onRetry, label = strings.commonRetry, look = ButtonLook.PRIMARY)
                if (canSwitchEngine) {
                    val alt = if (currentEngine == PlayerEngineKind.MPV) "Media3" else "mpv"
                    MatineeButton(onClick = onSwitchEngine, label = alt, look = ButtonLook.OUTLINE)
                }
                MatineeButton(onClick = onBack, label = strings.playerBack, look = ButtonLook.GHOST)
            }
        }
    }
}

private fun qualityPresetLabel(q: PlaybackQualityPreset, strings: io.github.zekurio.matinee.l10n.AppStrings): String =
    if (q.id == "original") strings.playerQualityOriginal else "${q.height}p · ${(q.bitrate / 1000).coerceAtLeast(1)} Mbps"

private fun skipLabelFor(seg: MediaSegment, strings: io.github.zekurio.matinee.l10n.AppStrings): String =
    when (seg.kind.lowercase()) {
        "intro" -> strings.playerSkipIntro
        "credits", "outro" -> strings.playerSkipCredits
        "recap" -> strings.playerSkipRecap
        else -> strings.playerSkipPreview
    }
