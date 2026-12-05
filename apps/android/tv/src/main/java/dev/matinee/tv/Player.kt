package dev.matinee.tv

import android.os.SystemClock
import android.util.TypedValue
import android.view.accessibility.CaptioningManager
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.scaleIn
import androidx.compose.animation.scaleOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.List
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.FastForward
import androidx.compose.material.icons.filled.FastRewind
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.outlined.ClosedCaption
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.FitScreen
import androidx.compose.material.icons.outlined.Fullscreen
import androidx.compose.material.icons.outlined.HighQuality
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.findRootCoordinates
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.media3.common.Format
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.SubtitleView
import androidx.media3.ui.compose.ContentFrame
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.FilterChip
import androidx.tv.material3.Icon
import androidx.tv.material3.IconButton
import androidx.tv.material3.IconButtonDefaults
import androidx.tv.material3.ListItem
import androidx.tv.material3.ListItemDefaults
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import dev.matinee.core.Account
import dev.matinee.core.Api
import dev.matinee.core.AppLocale
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.Cache
import dev.matinee.core.Chapter
import dev.matinee.core.MatineePalette
import dev.matinee.core.MediaItem
import dev.matinee.core.PlaybackController
import dev.matinee.core.PlaybackStart
import dev.matinee.core.Segment
import dev.matinee.core.ServerText
import dev.matinee.core.TitleDetail
import dev.matinee.core.TrackChoice
import dev.matinee.core.TrickplayImages
import dev.matinee.core.deltaText
import dev.matinee.core.dynamicRanges
import dev.matinee.core.episodeCode
import dev.matinee.core.formatMinutes
import dev.matinee.core.formatTime
import dev.matinee.core.isoLanguageName
import dev.matinee.core.load
import dev.matinee.core.peopleMessage
import dev.matinee.core.seasonName
import dev.matinee.core.speedLabel
import dev.matinee.core.subtitleStyle
import dev.matinee.core.timeLeft
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt
import android.text.format.DateFormat as AndroidDateFormat
import android.view.KeyEvent as AndroidKeyEvent
import androidx.annotation.OptIn as AndroidOptIn
import dev.matinee.core.R as CoreR

/*
 * The player, for a TV across the room. The picture fills the screen and
 * nothing covers it until the remote asks: OK brings up the controls with
 * Play/Pause focused, Left and Right scrub with a trickplay preview, Up and
 * Down bring up the seek bar and the buttons, and the remote's media keys
 * always work. Back steps out one layer at a time: a drawer, a scrub, the
 * controls, a skip or up-next prompt, and only then the player.
 */

/** The speeds the speed drawer offers. */
private val SPEEDS = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 1.75f, 2f)

/** The controls hide after this long without a key while playing. */
private const val OSD_HIDE_MS = 5_000L

/** A scrub lands this long after the last Left or Right. */
private const val SCRUB_COMMIT_MS = 1_200L

/** A held key repeats fast; a scrub steps at most this often. */
private const val SCRUB_REPEAT_MS = 90L

/** Presses further apart than this start a new run, back at 10 s steps. */
private const val SCRUB_RUN_GAP_MS = 700L

/** Up next shows this close to the end when there are no credits marked. */
private const val UP_NEXT_LEAD_SECONDS = 15.0

/** Seconds Up next counts down before it plays the next episode by itself. */
private const val UP_NEXT_COUNTDOWN = 10

/** Overscan-safe margins: most TVs crop a few percent of each edge. The focused button's label stays inside [OsdSide] too. */
private val OsdSide = 36.dp
private val OsdVertical = 24.dp

/** Where a status note sits while the top bar shows: below its title and episode line (about 86 dp). */
private val NoteTopUnderBar = 104.dp

/** Where the stats card sits while the top bar shows, under the clock and the end time. */
private val StatsTopUnderBar = 96.dp

/** The control row's height, the room under it for the focused button's label, and the space above it. */
private val ControlRowHeight = 64.dp
private val ControlLabelRoom = 22.dp
private val ControlRowGap = 10.dp

/** How far the skip pill and Up next sit from the bottom, with the controls up, with only the seek bar, and alone. */
private val OverlayLiftedFull = 176.dp
private val OverlayLiftedScrub = 86.dp
private val OverlayRest = 36.dp

/** Where a subtitle's last line sits while the controls show (clear of a chapter name), and while only the seek bar does. */
private val SubtitleLiftFull = 172.dp
private val SubtitleLiftScrub = 78.dp

private val Pill = RoundedCornerShape(50)
private val Tabular = "tnum"

private enum class PlayerDrawer { Tracks, Quality, Speed, Chapters, Episodes }

/** A focus request; each one is new, so asking twice for the same target asks again. */
private class FocusAsk(val target: FocusRequester)

private data class SkipNote(val forward: Boolean, val seconds: Int, val id: Int)

private data class Flash(val icon: ImageVector, val id: Int)

private data class Note(val icon: ImageVector, val title: String, val id: Int)

/** Moves focus here; false when the element isn't there (yet) to take it. */
private fun FocusRequester.ask(): Boolean = runCatching { requestFocus(FocusDirection.Enter) }.getOrDefault(false)

private fun KeyEvent.isOk(): Boolean = key == Key.DirectionCenter || key == Key.Enter || key == Key.NumPadEnter

/**
 * What ExoPlayer is doing, as Compose state: read every 250 ms and on each
 * player event, so the seek bar moves smoothly and a pause shows at once.
 * Positions are in the file's own seconds.
 */
@Stable
private class PlayerWatch {
    var position by mutableDoubleStateOf(0.0)
    var buffered by mutableDoubleStateOf(0.0)
    var duration by mutableDoubleStateOf(0.0)
    var playing by mutableStateOf(false)
    var playWhenReady by mutableStateOf(true)
    var buffering by mutableStateOf(false)
    var ended by mutableStateOf(false)
    var speed by mutableFloatStateOf(1f)
    var videoSize by mutableStateOf(VideoSize.UNKNOWN)
    var videoFormat by mutableStateOf<Format?>(null)
    var audioFormat by mutableStateOf<Format?>(null)
    var dropped by mutableIntStateOf(0)

    @AndroidOptIn(UnstableApi::class)
    fun read(controller: PlaybackController) {
        val player = controller.player
        val now = controller.filePosition
        position = now
        // The stream's time starts at the file's offset; the buffer is in the stream's time.
        val offset = now - player.currentPosition.coerceAtLeast(0) / 1000.0
        buffered = offset + player.bufferedPosition.coerceAtLeast(0) / 1000.0
        duration = controller.duration
        playing = player.isPlaying
        playWhenReady = player.playWhenReady
        buffering = player.playbackState == Player.STATE_BUFFERING
        ended = player.playbackState == Player.STATE_ENDED
        speed = player.playbackParameters.speed
        videoSize = player.videoSize
        videoFormat = player.videoFormat
        audioFormat = player.audioFormat
        dropped = player.videoDecoderCounters?.droppedBufferCount ?: 0
    }
}

/** Continue watching, a title's episodes, and their progress changed while this played. */
private fun expireWatchState() {
    val prefixes = listOf("home", "title:", "items:")
    prefixes.forEach { Cache.expire(it) }
    // The closing progress report lands a moment later; a look in between would keep the old answer as fresh.
    MainScope().launch {
        delay(2_500)
        prefixes.forEach { Cache.expire(it) }
    }
}

/**
 * The player, full screen. [startFromBeginning] ignores saved progress.
 * Gate playback and its own BackHandlers on [LocalTvPageActive].
 */
@AndroidOptIn(UnstableApi::class)
@Composable
fun PlayerScreen(itemId: String, startFromBeginning: Boolean, onBack: () -> Unit) {
    val context = LocalContext.current
    val active = LocalTvPageActive.current
    val controller = remember(itemId, startFromBeginning) {
        PlaybackController(
            context.applicationContext,
            firstItemId = itemId,
            streamingQuality = { TvPrefs.streamingQuality.takeIf { it != TvPrefs.ORIGINAL } },
            startFromBeginning = startFromBeginning,
        )
    }
    DisposableEffect(controller) {
        onDispose {
            controller.release()
            expireWatchState()
        }
    }
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    // The skip lengths are the account's.
    LaunchedEffect(Unit) { Account.ensure() }

    // A page over the player, or the TV's home button, pauses it.
    LaunchedEffect(active) { if (!active) controller.player.pause() }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, controller) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_STOP) controller.player.pause()
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    val watch = remember(controller) { PlayerWatch() }
    LaunchedEffect(controller) {
        while (true) {
            watch.read(controller)
            delay(250)
        }
    }
    DisposableEffect(controller) {
        val listener = object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) = watch.read(controller)
        }
        controller.player.addListener(listener)
        onDispose { controller.player.removeListener(listener) }
    }

    var fill by remember { mutableStateOf(false) }
    val start = controller.start
    val error = controller.error
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        ContentFrame(
            player = controller.player,
            modifier = Modifier.fillMaxSize(),
            contentScale = if (fill) ContentScale.Crop else ContentScale.Fit,
        )
        if (start != null) {
            PlayerChrome(
                controller = controller,
                start = start,
                watch = watch,
                fill = fill,
                onFill = { fill = it },
                enabled = active && error == null,
                onBack = onBack,
            )
        }
        when {
            error != null -> PlayerError(ServerText.translate(error), onRetry = controller::retry, onBack = onBack)
            start == null -> {
                BackHandler(enabled = active, onBack = onBack)
                TvLoading()
            }
        }
    }
}

/** Media3 draws cues, PGS pictures included, through its SubtitleView. [lift] raises them over the controls. */
@AndroidOptIn(UnstableApi::class)
@Composable
private fun Subtitles(player: Player, lift: Dp) {
    val context = LocalContext.current
    // Android's caption preferences win where someone set them; the rest is Matinee's outlined white.
    val captioning = remember(context) { context.getSystemService(CaptioningManager::class.java) }
    val style = remember(captioning) { subtitleStyle(captioning) }
    val fontScale = captioning?.takeIf { it.isEnabled }?.fontScale ?: 1f
    var subtitleView by remember { mutableStateOf<SubtitleView?>(null) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val rest = maxHeight * .07f
        val inset by animateDpAsState(
            targetValue = if (lift > rest) lift else rest,
            animationSpec = tween(320, easing = FastOutSlowInEasing),
            label = "subtitleLift",
        )
        // Sized against the whole screen, so a line keeps its size as it lifts; a touch bigger for reading from the sofa.
        val textPx = with(LocalDensity.current) { maxHeight.toPx() } * SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * 1.15f * fontScale
        AndroidView(
            factory = { SubtitleView(it).apply { setBottomPaddingFraction(0f) }.also { v -> subtitleView = v } },
            update = { v ->
                v.setFixedTextSize(TypedValue.COMPLEX_UNIT_PX, textPx)
                v.setStyle(style)
            },
            modifier = Modifier.fillMaxSize().padding(start = OsdSide, end = OsdSide, bottom = inset),
        )
    }
    DisposableEffect(player, subtitleView) {
        subtitleView?.setCues(player.currentCues.cues)
        val listener = object : Player.Listener {
            override fun onCues(cueGroup: CueGroup) {
                subtitleView?.setCues(cueGroup.cues)
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }
}

/** The server's pick of tracks and quality as they stand, to change one of. */
private fun currentChoice(start: PlaybackStart) = TrackChoice(
    audio = start.audio?.index,
    subtitleId = start.subtitle?.id,
    subtitlesOff = start.subtitle == null,
    quality = start.quality,
)

@Composable
private fun methodLabel(method: String): String = stringResource(
    when (method) {
        "direct" -> R.string.tv_player_direct_play
        "remux" -> R.string.tv_player_remux
        else -> R.string.tv_player_transcode
    },
)

private fun resolutionName(resolution: String): String = if (resolution == "2160p") "4K" else resolution

@AndroidOptIn(UnstableApi::class)
@Composable
private fun PlayerChrome(
    controller: PlaybackController,
    start: PlaybackStart,
    watch: PlayerWatch,
    fill: Boolean,
    onFill: (Boolean) -> Unit,
    enabled: Boolean,
    onBack: () -> Unit,
) {
    val context = LocalContext.current
    val active = LocalTvPageActive.current
    val item = start.item
    val next = start.next
    val chapters = start.chapters
    val skipBackSeconds = Account.me?.playback?.skipBackSeconds ?: 10
    val skipForwardSeconds = Account.me?.playback?.skipForwardSeconds ?: 10
    val showEpisodes = item.episode != null || item.seasonNumber != null || item.title.isShow

    var osd by remember { mutableStateOf(true) }
    var drawer by remember { mutableStateOf<PlayerDrawer?>(null) }
    var lastDrawer by remember { mutableStateOf(PlayerDrawer.Tracks) }
    var tick by remember { mutableIntStateOf(0) }
    var scrubTarget by remember { mutableStateOf<Double?>(null) }
    var scrubOrigin by remember { mutableDoubleStateOf(0.0) }
    var scrubDir by remember { mutableIntStateOf(0) }
    var scrubRunStart by remember { mutableLongStateOf(0L) }
    var lastScrubAt by remember { mutableLongStateOf(0L) }
    var scrubTick by remember { mutableIntStateOf(0) }
    var scrubFromRest by remember { mutableStateOf(false) }
    var lingering by remember { mutableStateOf(false) }
    var lingerTick by remember { mutableIntStateOf(0) }
    var okArmed by remember { mutableStateOf(false) }
    var skipNote by remember { mutableStateOf<SkipNote?>(null) }
    var lastSkipAt by remember { mutableLongStateOf(0L) }
    var flash by remember { mutableStateOf<Flash?>(null) }
    var note by remember { mutableStateOf<Note?>(null) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val dismissed = remember(item.id) { mutableStateListOf<Segment>() }
    var upNextDismissed by remember(item.id) { mutableStateOf(false) }
    var countdown by remember(item.id) { mutableIntStateOf(UP_NEXT_COUNTDOWN) }

    val restFocus = remember { FocusRequester() }
    val playFocus = remember { FocusRequester() }
    val seekFocus = remember { FocusRequester() }
    val skipFocus = remember { FocusRequester() }
    val upNextFocus = remember { FocusRequester() }
    val drawerFocus = remember { PlayerDrawer.entries.associateWith { FocusRequester() } }
    var focusAsk by remember { mutableStateOf<FocusAsk?>(null) }

    val duration = watch.duration.takeIf { it > 0 } ?: controller.duration
    val pos = watch.position
    val scrubbing = scrubTarget != null
    val shownPos = scrubTarget ?: pos
    val segment = start.segments.firstOrNull {
        (it.kind == "intro" || it.kind == "recap") && pos >= it.start && pos < it.end - 1 && it !in dismissed
    }
    val inCredits = start.segments.any { it.kind == "credits" && pos >= it.start }
    val nearEnd = duration > UP_NEXT_LEAD_SECONDS && pos > 1 && duration - pos <= UP_NEXT_LEAD_SECONDS
    val upNext = next != null && !upNextDismissed && drawer == null && (inCredits || nearEnd || watch.ended)
    val skipShown = segment != null && !upNext && drawer == null && !scrubbing
    val bottomShown = osd || scrubbing || lingering
    val playingNow = watch.playWhenReady && !watch.ended

    fun focusOn(target: FocusRequester) {
        focusAsk = FocusAsk(target)
    }

    fun showOsd(target: FocusRequester) {
        osd = true
        tick++
        focusOn(target)
    }

    fun play() {
        if (watch.ended) controller.seekTo(0.0)
        controller.player.play()
    }

    /** Plays or pauses; true when it plays now. */
    fun togglePlay(): Boolean =
        if (controller.player.playWhenReady && !watch.ended) {
            controller.player.pause()
            false
        } else {
            play()
            true
        }

    fun flashFor(playing: Boolean) {
        flash = Flash(if (playing) Icons.Filled.PlayArrow else Icons.Filled.Pause, (flash?.id ?: 0) + 1)
    }

    fun skipBy(seconds: Int) {
        val t = SystemClock.uptimeMillis()
        val forward = seconds > 0
        val prev = skipNote
        skipNote = if (prev != null && prev.forward == forward && t - lastSkipAt < 1_000) {
            prev.copy(seconds = prev.seconds + seconds, id = prev.id + 1)
        } else {
            SkipNote(forward, seconds, (prev?.id ?: 0) + 1)
        }
        lastSkipAt = t
        scrubTarget = null
        controller.skip(seconds.toDouble())
        val max = duration.takeIf { it > 0 } ?: Double.MAX_VALUE
        watch.position = (watch.position + seconds).coerceIn(0.0, max)
    }

    fun scrub(dir: Int, fromRest: Boolean, repeat: Boolean) {
        val t = SystemClock.uptimeMillis()
        if (repeat && t - lastScrubAt < SCRUB_REPEAT_MS) {
            // Too soon for another step, but the key is still down: hold off the commit.
            scrubTick++
            return
        }
        val current = scrubTarget
        if (current == null) {
            scrubOrigin = watch.position
            scrubFromRest = fromRest
        }
        if (current == null || dir != scrubDir || t - lastScrubAt > SCRUB_RUN_GAP_MS) {
            scrubDir = dir
            scrubRunStart = t
        }
        lastScrubAt = t
        // Held or pressed again and again, the steps grow: 10 s, then 30 s, then a minute.
        val held = t - scrubRunStart
        val step = when {
            held < 1_500 -> 10.0
            held < 4_000 -> 30.0
            else -> 60.0
        }
        val max = (duration.takeIf { it > 0 }?.minus(1.0) ?: Double.MAX_VALUE).coerceAtLeast(0.0)
        scrubTarget = ((current ?: watch.position) + dir * step).coerceIn(0.0, max)
        scrubTick++
    }

    fun commitScrub() {
        val target = scrubTarget ?: return
        scrubTarget = null
        controller.seekTo(target)
        watch.position = target
        if (scrubFromRest && !osd) {
            lingering = true
            lingerTick++
        }
    }

    fun openDrawer(which: PlayerDrawer) {
        scrubTarget = null
        drawer = which
        lastDrawer = which
        osd = true
        tick++
    }

    fun closeDrawer() {
        val which = drawer ?: return
        drawer = null
        osd = true
        tick++
        focusOn(drawerFocus.getValue(which))
    }

    val choose: (TrackChoice) -> Unit = { choice ->
        if (choice != currentChoice(start)) controller.choose(choice)
        closeDrawer()
    }

    /** The remote's media keys, whatever has focus. */
    fun mediaKey(e: KeyEvent): Boolean {
        val down = e.type == KeyEventType.KeyDown
        val repeat = e.nativeKeyEvent.repeatCount
        val first = down && repeat == 0
        if (e.nativeKeyEvent.keyCode == AndroidKeyEvent.KEYCODE_CAPTIONS) {
            if (first) openDrawer(PlayerDrawer.Tracks)
            return true
        }
        when (e.key) {
            Key.MediaPlayPause, Key.Spacebar -> if (first) {
                val playing = togglePlay()
                flashFor(playing)
                if (!playing && !osd && drawer == null) showOsd(playFocus)
            }
            Key.MediaPlay -> if (first) {
                play()
                flashFor(true)
            }
            Key.MediaPause -> if (first) {
                controller.player.pause()
                flashFor(false)
                if (drawer == null) showOsd(playFocus)
            }
            Key.MediaStop -> if (first) onBack()
            Key.MediaFastForward -> if (down && (repeat == 0 || SystemClock.uptimeMillis() - lastSkipAt > 220)) skipBy(skipForwardSeconds)
            Key.MediaRewind -> if (down && (repeat == 0 || SystemClock.uptimeMillis() - lastSkipAt > 220)) skipBy(-skipBackSeconds)
            Key.MediaNext -> if (first && next != null) controller.playNext()
            else -> return false
        }
        return true
    }

    /**
     * The keys while the picture shows alone: Left and Right scrub, Up and
     * Down bring up the controls, and OK brings them up with Play/Pause
     * focused (or lands a scrub). [handleOk] is false on a prompt whose own
     * button takes OK.
     */
    fun restKey(e: KeyEvent, handleOk: Boolean): Boolean {
        if (osd || drawer != null) return false
        val down = e.type == KeyEventType.KeyDown
        val repeat = e.nativeKeyEvent.repeatCount
        return when {
            e.key == Key.DirectionLeft || e.key == Key.DirectionRight -> {
                if (down) scrub(if (e.key == Key.DirectionLeft) -1 else 1, fromRest = true, repeat = repeat > 0)
                true
            }
            e.key == Key.DirectionUp -> {
                if (down && repeat == 0) showOsd(seekFocus)
                true
            }
            e.key == Key.DirectionDown -> {
                if (down && repeat == 0) {
                    commitScrub()
                    showOsd(playFocus)
                }
                true
            }
            e.isOk() && (handleOk || scrubTarget != null) -> {
                // On release, so the press doesn't also land on the button that takes focus.
                if (down) {
                    if (repeat == 0) okArmed = true
                } else if (okArmed) {
                    okArmed = false
                    if (scrubTarget != null) commitScrub() else showOsd(playFocus)
                }
                true
            }
            else -> false
        }
    }

    /** The focused seek bar: Left and Right scrub, OK lands the scrub or plays and pauses. */
    fun seekKey(e: KeyEvent): Boolean {
        val down = e.type == KeyEventType.KeyDown
        val repeat = e.nativeKeyEvent.repeatCount
        return when {
            e.key == Key.DirectionLeft || e.key == Key.DirectionRight -> {
                if (down) scrub(if (e.key == Key.DirectionLeft) -1 else 1, fromRest = false, repeat = repeat > 0)
                true
            }
            e.isOk() -> {
                if (down && repeat == 0) {
                    if (scrubTarget != null) commitScrub() else togglePlay()
                }
                true
            }
            e.key == Key.DirectionUp || e.key == Key.DirectionDown -> {
                if (down) commitScrub()
                false
            }
            else -> false
        }
    }

    // ---- Effects: focus, timers, and the prompts ----

    LaunchedEffect(focusAsk, enabled) {
        val request = focusAsk ?: return@LaunchedEffect
        if (!enabled) return@LaunchedEffect
        repeat(30) {
            awaitFrame()
            if (request.target.ask()) return@LaunchedEffect
        }
    }
    LaunchedEffect(Unit) { focusOn(playFocus) }
    // With the controls down, focus rests on what OK should press: Up next, a skip prompt, or the picture.
    val restTarget = when {
        upNext -> upNextFocus
        skipShown -> skipFocus
        else -> restFocus
    }
    LaunchedEffect(restTarget, osd, drawer, enabled) {
        if (!osd && drawer == null && enabled) focusOn(restTarget)
    }
    // The controls go after a few quiet seconds of playing; paused, scrubbing, or in a drawer they stay.
    LaunchedEffect(osd, playingNow, drawer, scrubbing, tick, active) {
        if (osd && playingNow && drawer == null && !scrubbing && active) {
            delay(OSD_HIDE_MS)
            osd = false
        }
    }
    LaunchedEffect(scrubTick) {
        if (scrubTarget == null) return@LaunchedEffect
        delay(SCRUB_COMMIT_MS)
        commitScrub()
    }
    LaunchedEffect(lingerTick) {
        if (!lingering) return@LaunchedEffect
        delay(900)
        lingering = false
    }
    LaunchedEffect(skipNote?.id) {
        if (skipNote == null) return@LaunchedEffect
        delay(900)
        skipNote = null
    }
    LaunchedEffect(flash?.id) {
        if (flash == null) return@LaunchedEffect
        delay(650)
        flash = null
    }
    LaunchedEffect(note?.id) {
        if (note == null) return@LaunchedEffect
        delay(1_800)
        note = null
    }
    LaunchedEffect(active) {
        while (active) {
            now = System.currentTimeMillis()
            delay(1_000)
        }
    }
    // A new file: read the player now, so the last one's end doesn't show Up next for a moment.
    LaunchedEffect(item.id) { watch.read(controller) }
    // Up next counts down while it plays (or after the end), then plays the next episode.
    LaunchedEffect(upNext, item.id, active) {
        if (!upNext || !active || !TvPrefs.autoPlayNext) return@LaunchedEffect
        countdown = UP_NEXT_COUNTDOWN
        while (countdown > 0) {
            delay(1_000)
            if (watch.playWhenReady || watch.ended) countdown--
        }
        controller.playNext()
    }
    // The end with nothing after it: the controls come up to start over or leave.
    LaunchedEffect(watch.ended, upNext) {
        if (watch.ended && !upNext && drawer == null) showOsd(playFocus)
    }

    BackHandler(enabled = enabled) {
        when {
            drawer != null -> closeDrawer()
            scrubTarget != null -> { scrubTarget = null }
            osd -> { osd = false }
            upNext -> { upNextDismissed = true }
            // skipShown means there's a segment.
            skipShown -> { dismissed.add(segment) }
            else -> onBack()
        }
    }

    // ---- What the overlays read ----

    val methodText = methodLabel(start.method)
    val preset = start.qualities.firstOrNull { it.id == start.quality }
    val title = item.episode?.name?.takeIf { it.isNotBlank() } ?: item.label?.title ?: item.title.name
    val subtitle = if (item.episode != null || item.seasonNumber != null) {
        listOfNotNull(episodeCode(item), item.title.name.takeIf { it != title }).joinToString(" · ")
    } else {
        listOfNotNull(item.title.year?.toString(), item.edition).joinToString(" · ")
    }
    val timeFormat = remember(context) { AndroidDateFormat.getTimeFormat(context) }
    val clock = timeFormat.format(java.util.Date(now))
    val endsAt = if (duration > 0) {
        val left = ((duration - pos) / watch.speed.coerceAtLeast(.1f)).coerceAtLeast(0.0)
        stringResource(R.string.tv_player_ends_at, timeFormat.format(java.util.Date(now + (left * 1000).toLong())))
    } else {
        null
    }

    val subtitleLift = when {
        osd -> SubtitleLiftFull
        scrubbing || lingering -> SubtitleLiftScrub
        else -> 0.dp
    }
    val overlayBottom by animateDpAsState(
        targetValue = when {
            osd -> OverlayLiftedFull
            scrubbing || lingering -> OverlayLiftedScrub
            else -> OverlayRest
        },
        animationSpec = tween(320, easing = FastOutSlowInEasing),
        label = "overlayBottom",
    )

    Box(
        Modifier.fillMaxSize().onPreviewKeyEvent { e ->
            if (!enabled) return@onPreviewKeyEvent false
            if (e.type == KeyEventType.KeyDown) tick++
            mediaKey(e)
        },
    ) {
        // Where focus rests while the picture shows alone; it takes the remote's keys then.
        Box(
            Modifier.fillMaxSize()
                .focusRequester(restFocus)
                .focusProperties { canFocus = !osd && drawer == null }
                .onPreviewKeyEvent { restKey(it, handleOk = true) }
                .focusable(),
        )
        Subtitles(controller.player, lift = subtitleLift)
        AnimatedVisibility(bottomShown, enter = fadeIn(tween(220)), exit = fadeOut(tween(360))) { Scrims() }
        if (watch.buffering && !osd && !scrubbing) TvLoading()

        AnimatedVisibility(
            visible = bottomShown,
            modifier = Modifier.align(Alignment.TopCenter),
            enter = fadeIn(tween(220)) + slideInVertically(tween(260)) { -it / 3 },
            exit = fadeOut(tween(300)) + slideOutVertically(tween(300)) { -it / 3 },
        ) {
            TopBar(title, subtitle, clock, endsAt)
        }

        val statsTop by animateDpAsState(if (bottomShown) StatsTopUnderBar else OsdVertical, tween(320), label = "statsTop")
        AnimatedVisibility(
            // Settings > Playback turns it on and off.
            visible = TvPrefs.showPlaybackStats,
            modifier = Modifier.align(Alignment.TopEnd).padding(top = statsTop, end = OsdSide),
            enter = fadeIn(tween(200)),
            exit = fadeOut(tween(200)),
        ) {
            StatsCard(start, watch, methodText, duration)
        }

        AnimatedVisibility(
            visible = bottomShown,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = fadeIn(tween(220)) + slideInVertically(tween(260)) { it / 4 },
            exit = fadeOut(tween(300)) + slideOutVertically(tween(300)) { it / 4 },
        ) {
            BottomBlock(
                controller = controller,
                start = start,
                watch = watch,
                duration = duration,
                shownPos = shownPos,
                scrubTarget = scrubTarget,
                scrubOrigin = scrubOrigin,
                seekFocus = seekFocus,
                onSeekKey = ::seekKey,
                controlsShown = osd,
            ) {
                Row(Modifier.fillMaxWidth().focusGroup(), verticalAlignment = Alignment.CenterVertically) {
                    OsdButton(
                        icon = if (playingNow) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                        label = stringResource(if (playingNow) R.string.tv_player_pause else R.string.tv_player_play),
                        onClick = { togglePlay() },
                        modifier = Modifier.focusRequester(playFocus),
                        primary = true,
                        size = 64.dp,
                        overlay = { if (watch.buffering) BufferingRing(Modifier.matchParentSize().padding(2.dp)) },
                    )
                    Spacer(Modifier.width(18.dp))
                    OsdButton(
                        icon = null,
                        label = stringResource(R.string.tv_player_skip_back, skipBackSeconds),
                        onClick = { skipBy(-skipBackSeconds) },
                        glyph = { TvSkipGlyph(skipBackSeconds, forward = false, Modifier.size(it)) },
                    )
                    Spacer(Modifier.width(12.dp))
                    OsdButton(
                        icon = null,
                        label = stringResource(R.string.tv_player_skip_forward, skipForwardSeconds),
                        onClick = { skipBy(skipForwardSeconds) },
                        glyph = { TvSkipGlyph(skipForwardSeconds, forward = true, Modifier.size(it)) },
                    )
                    if (next != null) {
                        Spacer(Modifier.width(12.dp))
                        OsdButton(
                            icon = Icons.Filled.SkipNext,
                            label = stringResource(R.string.tv_player_next_episode),
                            onClick = { controller.playNext() },
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    val gap = 12.dp
                    if (showEpisodes) {
                        OsdButton(
                            icon = Icons.Outlined.VideoLibrary,
                            label = stringResource(R.string.tv_player_episodes),
                            onClick = { openDrawer(PlayerDrawer.Episodes) },
                            modifier = Modifier.focusRequester(drawerFocus.getValue(PlayerDrawer.Episodes)),
                        )
                        Spacer(Modifier.width(gap))
                    }
                    if (chapters.isNotEmpty()) {
                        OsdButton(
                            icon = Icons.AutoMirrored.Outlined.List,
                            label = stringResource(R.string.tv_player_chapters),
                            onClick = { openDrawer(PlayerDrawer.Chapters) },
                            modifier = Modifier.focusRequester(drawerFocus.getValue(PlayerDrawer.Chapters)),
                        )
                        Spacer(Modifier.width(gap))
                    }
                    OsdButton(
                        icon = Icons.Outlined.ClosedCaption,
                        label = stringResource(R.string.tv_player_audio_subtitles),
                        onClick = { openDrawer(PlayerDrawer.Tracks) },
                        modifier = Modifier.focusRequester(drawerFocus.getValue(PlayerDrawer.Tracks)),
                        active = start.subtitle != null,
                    )
                    Spacer(Modifier.width(gap))
                    OsdButton(
                        icon = Icons.Outlined.HighQuality,
                        label = stringResource(R.string.tv_player_quality),
                        value = preset?.let { "${it.height}p" } ?: stringResource(R.string.tv_player_original),
                        onClick = { openDrawer(PlayerDrawer.Quality) },
                        modifier = Modifier.focusRequester(drawerFocus.getValue(PlayerDrawer.Quality)),
                        active = preset != null,
                    )
                    Spacer(Modifier.width(gap))
                    val speedChanged = abs(watch.speed - 1f) > .01f
                    OsdButton(
                        icon = Icons.Outlined.Speed,
                        label = stringResource(R.string.tv_player_speed_short),
                        value = speedLabel(watch.speed),
                        onClick = { openDrawer(PlayerDrawer.Speed) },
                        modifier = Modifier.focusRequester(drawerFocus.getValue(PlayerDrawer.Speed)),
                        active = speedChanged,
                    )
                    Spacer(Modifier.width(gap))
                    OsdButton(
                        icon = if (fill) Icons.Outlined.FitScreen else Icons.Outlined.Fullscreen,
                        label = stringResource(R.string.tv_player_picture),
                        value = stringResource(if (fill) R.string.tv_player_fill else R.string.tv_player_fit),
                        onClick = {
                            val filled = !fill
                            onFill(filled)
                            note = Note(
                                icon = if (filled) Icons.Outlined.Fullscreen else Icons.Outlined.FitScreen,
                                title = context.getString(if (filled) R.string.tv_player_fill else R.string.tv_player_fit),
                                id = (note?.id ?: 0) + 1,
                            )
                        },
                        active = fill,
                    )
                }
            }
        }

        // Skip intro or recap: up even while the controls are down, and OK on it skips.
        val lastSegment = remember { mutableStateOf<Segment?>(null) }
        if (segment != null) lastSegment.value = segment
        AnimatedVisibility(
            visible = skipShown,
            modifier = Modifier.align(Alignment.BottomEnd).padding(end = OsdSide, bottom = overlayBottom),
            enter = fadeIn(tween(220)) + slideInHorizontally(tween(280)) { it / 3 },
            exit = fadeOut(tween(200)),
        ) {
            val shown = lastSegment.value
            if (shown != null) {
                SkipPill(
                    label = stringResource(if (shown.kind == "recap") R.string.tv_player_skip_recap else R.string.tv_player_skip_intro),
                    focusRequester = skipFocus,
                    onKey = { restKey(it, handleOk = false) },
                    onClick = {
                        dismissed.add(shown)
                        controller.seekTo(shown.end)
                        watch.position = shown.end
                    },
                )
            }
        }

        // Up next, over the credits or at the end.
        val lastNext = remember { mutableStateOf<MediaItem?>(null) }
        if (next != null) lastNext.value = next
        AnimatedVisibility(
            visible = upNext,
            modifier = Modifier.align(Alignment.BottomEnd).padding(end = OsdSide, bottom = overlayBottom),
            enter = fadeIn(tween(260)) + slideInHorizontally(tween(320)) { it / 3 },
            exit = fadeOut(tween(220)) + slideOutHorizontally(tween(260)) { it / 3 },
        ) {
            val shown = lastNext.value
            if (shown != null) {
                UpNextCard(
                    next = shown,
                    countdown = if (TvPrefs.autoPlayNext) countdown else null,
                    playFocus = upNextFocus,
                    onPlay = { controller.playNext() },
                    onCancel = { upNextDismissed = true },
                    onUp = { if (!osd) showOsd(seekFocus) },
                )
            }
        }

        CenterFlash(flash)
        SkipNotes(skipNote)
        // Under the title and the episode line while they show, so it never covers them.
        val noteTop by animateDpAsState(if (bottomShown) NoteTopUnderBar else OsdVertical + 8.dp, tween(320), label = "noteTop")
        StatusNote(note, Modifier.align(Alignment.TopCenter).padding(top = noteTop))

        // ---- Drawers ----
        AnimatedVisibility(drawer != null, enter = fadeIn(tween(200)), exit = fadeOut(tween(220))) {
            Box(
                Modifier.fillMaxSize().background(
                    Brush.horizontalGradient(listOf(Color.Black.copy(alpha = .2f), Color.Black.copy(alpha = .78f))),
                ),
            )
        }
        AnimatedVisibility(
            visible = drawer != null,
            modifier = Modifier.align(Alignment.CenterEnd),
            enter = slideInHorizontally(tween(280, easing = FastOutSlowInEasing)) { it } + fadeIn(tween(200)),
            exit = slideOutHorizontally(tween(240, easing = FastOutSlowInEasing)) { it } + fadeOut(tween(200)),
        ) {
            val trapped = { drawer != null }
            when (drawer ?: lastDrawer) {
                PlayerDrawer.Tracks -> SideDrawer(stringResource(R.string.tv_player_audio_subtitles), trapped) {
                    TracksDrawer(start, controller.serverSubtitle, controller.serverAudio, choose)
                }
                PlayerDrawer.Quality -> SideDrawer(stringResource(R.string.tv_player_quality), trapped) {
                    QualityDrawer(start, choose)
                }
                PlayerDrawer.Speed -> SideDrawer(stringResource(R.string.tv_player_speed), trapped) {
                    SpeedDrawer(watch.speed) { speed ->
                        controller.player.setPlaybackSpeed(speed)
                        watch.speed = speed
                        closeDrawer()
                    }
                }
                PlayerDrawer.Chapters -> SideDrawer(stringResource(R.string.tv_player_chapters), trapped) {
                    ChaptersDrawer(item.id, chapters, controller.trickplay, pos) { chapter ->
                        controller.seekTo(chapter.startSeconds)
                        watch.position = chapter.startSeconds
                        closeDrawer()
                    }
                }
                PlayerDrawer.Episodes -> SideDrawer(stringResource(R.string.tv_player_episodes), trapped, width = 480.dp) {
                    EpisodesDrawer(start) { id ->
                        closeDrawer()
                        controller.playItem(id)
                    }
                }
            }
        }
    }
}

/**
 * A skip's glyph, the same for every step (5 to 60 seconds) and both ways: an
 * open ring with its arrowhead at the top, turning back or, mirrored, forward,
 * and the seconds in the middle. Drawn in the button's content colour, as the
 * phone's player draws its skips.
 */
@Composable
private fun TvSkipGlyph(seconds: Int, forward: Boolean, modifier: Modifier = Modifier) {
    val color = LocalContentColor.current
    Box(modifier, contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = size.minDimension * .09f
            val radius = size.minDimension * .40f - stroke / 2
            val center = this.center
            withTransform({ if (forward) scale(scaleX = -1f, scaleY = 1f, pivot = center) }) {
                // From the top round through the right, the bottom, and the left, open at the top left.
                drawArc(
                    color = color,
                    startAngle = -90f,
                    sweepAngle = 300f,
                    useCenter = false,
                    topLeft = Offset(center.x - radius, center.y - radius),
                    size = Size(radius * 2, radius * 2),
                    style = Stroke(width = stroke, cap = StrokeCap.Round),
                )
                // The arrowhead at the top, pointing the way the ring turns.
                val head = stroke * 1.9f
                val top = Offset(center.x, center.y - radius)
                drawPath(
                    Path().apply {
                        moveTo(top.x - head * 1.05f, top.y)
                        lineTo(top.x + head * .25f, top.y - head)
                        lineTo(top.x + head * .25f, top.y + head)
                        close()
                    },
                    color,
                )
            }
        }
        Text(
            seconds.toString(),
            color = color,
            fontSize = 10.sp,
            lineHeight = 10.sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            style = MaterialTheme.typography.labelSmall.copy(fontFeatureSettings = Tabular),
        )
    }
}

// ---- The controls ----

/** Scrims at both ends so the words read on a bright scene; the middle of the picture stays clear. */
@Composable
private fun Scrims() {
    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier.align(Alignment.TopCenter).fillMaxWidth().height(220.dp).background(
                Brush.verticalGradient(listOf(Color.Black.copy(alpha = .8f), Color.Black.copy(alpha = .35f), Color.Transparent)),
            ),
        )
        Box(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(340.dp).background(
                Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .55f), Color.Black.copy(alpha = .92f))),
            ),
        )
    }
}

@Composable
private fun TopBar(title: String, subtitle: String, clock: String, endsAt: String?) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = OsdSide, vertical = OsdVertical),
        verticalAlignment = Alignment.Top,
    ) {
        Column(Modifier.weight(1f).padding(end = 24.dp)) {
            Text(
                title,
                style = MaterialTheme.typography.headlineMedium,
                color = Color.White,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (subtitle.isNotEmpty()) {
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodyLarge,
                    color = Color.White.copy(alpha = .78f),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(
                clock,
                style = MaterialTheme.typography.headlineSmall.copy(fontFeatureSettings = Tabular),
                color = Color.White,
                maxLines = 1,
            )
            if (endsAt != null) {
                Text(
                    endsAt,
                    style = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = Tabular),
                    color = Color.White.copy(alpha = .72f),
                    maxLines = 1,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

/**
 * The seek bar with its times, the scrub preview (or the chapter's name) over
 * it, and the control row under it, with room below for the focused button's label.
 */
@AndroidOptIn(UnstableApi::class)
@Composable
private fun BottomBlock(
    controller: PlaybackController,
    start: PlaybackStart,
    watch: PlayerWatch,
    duration: Double,
    shownPos: Double,
    scrubTarget: Double?,
    scrubOrigin: Double,
    seekFocus: FocusRequester,
    onSeekKey: (KeyEvent) -> Boolean,
    controlsShown: Boolean,
    controls: @Composable () -> Unit,
) {
    val numbers = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = Tabular)
    val chapters = start.chapters
    val chapterIndex = chapters.indexOfLast { shownPos >= it.startSeconds }
    val chapterName = chapters.getOrNull(chapterIndex)?.let { chapterTitle(it, chapterIndex) }
    Column(Modifier.fillMaxWidth().padding(start = OsdSide, end = OsdSide, bottom = 20.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                formatTime(shownPos.roundToInt()),
                style = numbers,
                color = Color.White,
                maxLines = 1,
                modifier = Modifier.widthIn(min = 76.dp),
            )
            Box(Modifier.weight(1f).padding(horizontal = 16.dp)) {
                SeekTrack(
                    position = watch.position,
                    target = scrubTarget,
                    buffered = watch.buffered,
                    duration = duration,
                    chapters = chapters,
                    focusRequester = seekFocus,
                    onKey = onSeekKey,
                )
                if (scrubTarget != null) {
                    val fraction = if (duration > 0) (scrubTarget / duration).toFloat().coerceIn(0f, 1f) else 0f
                    AboveAt(fraction, gap = 18.dp, modifier = Modifier.fillMaxWidth()) {
                        ScrubPreview(controller, start, scrubTarget, scrubOrigin)
                    }
                } else if (chapterName != null) {
                    // Over the track without taking a row of its own, so a title with no chapters keeps no gap.
                    AboveAt(.5f, gap = 0.dp, modifier = Modifier.fillMaxWidth()) {
                        Text(
                            chapterName,
                            style = MaterialTheme.typography.bodyMedium,
                            color = Color.White.copy(alpha = .8f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.widthIn(max = 520.dp),
                        )
                    }
                }
            }
            Text(
                "-" + formatTime((duration - shownPos).coerceAtLeast(0.0).roundToInt()),
                style = numbers,
                color = Color.White,
                maxLines = 1,
                textAlign = TextAlign.End,
                modifier = Modifier.widthIn(min = 76.dp),
            )
        }
        Spacer(Modifier.height(ControlRowGap))
        Box(Modifier.fillMaxWidth().height(ControlRowHeight), contentAlignment = Alignment.CenterStart) {
            androidx.compose.animation.AnimatedVisibility(controlsShown, enter = fadeIn(tween(200)), exit = fadeOut(tween(200))) { controls() }
        }
        // Room for the focused button's label, under the row.
        Spacer(Modifier.height(ControlLabelRoom))
    }
}

private fun chapterTitle(chapter: Chapter, index: Int): String =
    chapter.title?.takeIf { it.isNotBlank() } ?: AppText.get(R.string.tv_player_chapter_numbered, index + 1)

/**
 * The seek bar, for the remote: it thickens and glows while focused, shows
 * what's buffered, the chapters as gaps, and where a scrub would land.
 */
@Composable
private fun SeekTrack(
    position: Double,
    target: Double?,
    buffered: Double,
    duration: Double,
    chapters: List<Chapter>,
    focusRequester: FocusRequester,
    onKey: (KeyEvent) -> Boolean,
) {
    var focused by remember { mutableStateOf(false) }
    val lit = focused || target != null
    val thickness by animateDpAsState(if (lit) 8.dp else 4.dp, tween(200), label = "seekThickness")
    val thumb by animateDpAsState(if (focused) 18.dp else if (target != null) 12.dp else 0.dp, tween(200), label = "seekThumb")
    val glow by animateFloatAsState(if (focused) 1f else 0f, tween(240), label = "seekGlow")
    val primary = MaterialTheme.colorScheme.primary
    Canvas(
        Modifier.fillMaxWidth().height(32.dp)
            .focusRequester(focusRequester)
            .onFocusChanged { focused = it.isFocused }
            .onPreviewKeyEvent(onKey)
            .focusable(),
    ) {
        val y = size.height / 2f
        val h = thickness.toPx()
        val radius = CornerRadius(h / 2f)
        val total = duration.coerceAtLeast(1.0)
        fun xOf(seconds: Double) = (seconds / total).toFloat().coerceIn(0f, 1f) * size.width
        val top = Offset(0f, y - h / 2f)
        drawRoundRect(Color.White.copy(alpha = .22f), top, Size(size.width, h), radius)
        drawRoundRect(Color.White.copy(alpha = .4f), top, Size(xOf(buffered), h), radius)
        drawRoundRect(primary, top, Size(xOf(position), h), radius)
        if (target != null) {
            val from = xOf(minOf(position, target))
            val to = xOf(maxOf(position, target))
            drawRoundRect(Color.White.copy(alpha = .85f), Offset(from, y - h / 2f), Size(to - from, h), radius)
        }
        // Chapters as narrow gaps in the bar.
        val gap = 2.dp.toPx()
        chapters.forEach { chapter ->
            if (chapter.startSeconds <= 0.5) return@forEach
            val x = xOf(chapter.startSeconds)
            drawRect(Color.Black.copy(alpha = .7f), Offset(x - gap / 2f, y - h / 2f), Size(gap, h))
        }
        val head = xOf(target ?: position)
        val r = thumb.toPx() / 2f
        if (r > 0f) {
            if (glow > 0f) drawCircle(Color.White.copy(alpha = .28f * glow), r * 2f, Offset(head, y))
            drawCircle(Color.White, r, Offset(head, y))
        }
    }
}

/** Lays [content] out over its own top edge, centred on [fraction] of its width and kept inside it. */
@Composable
private fun AboveAt(fraction: Float, gap: Dp, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    Layout(content, modifier) { measurables, constraints ->
        val width = constraints.maxWidth
        val placeables = measurables.map { it.measure(Constraints()) }
        layout(width, 0) {
            placeables.forEach { p ->
                val x = (width * fraction - p.width / 2f).roundToInt().coerceIn(0, (width - p.width).coerceAtLeast(0))
                p.place(x, -p.height - gap.roundToPx())
            }
        }
    }
}

/** Where a scrub would land: the trickplay frame there (or the still), the time, how far, and the chapter. */
@AndroidOptIn(UnstableApi::class)
@Composable
private fun ScrubPreview(controller: PlaybackController, start: PlaybackStart, target: Double, origin: Double) {
    val item = start.item
    val images = controller.trickplay
    val chapters = start.chapters
    val chapterIndex = chapters.indexOfLast { target >= it.startSeconds }
    val chapter = chapters.getOrNull(chapterIndex)?.let { chapterTitle(it, chapterIndex) }
    val shape = RoundedCornerShape(16.dp)
    val frameShape = RoundedCornerShape(10.dp)
    Column(
        Modifier.clip(shape)
            .background(Color(0xE60B0B0D))
            .border(1.dp, Color.White.copy(alpha = .14f), shape)
            .padding(8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        val frameWidth = 256.dp
        if (images != null) {
            TrickplayFrame(
                item.id,
                images,
                target,
                Modifier.width(frameWidth).aspectRatio(images.width.toFloat() / images.height.coerceAtLeast(1)).clip(frameShape),
            )
        } else {
            val art = item.episode?.still ?: item.title.images.backdrop
            if (art != null) {
                ArtImage(art, Modifier.width(frameWidth).aspectRatio(16f / 9f).clip(frameShape), size = "medium")
            }
        }
        Row(
            Modifier.padding(top = 8.dp, start = 6.dp, end = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                formatTime(target.roundToInt()),
                style = MaterialTheme.typography.titleLarge.copy(fontFeatureSettings = Tabular),
                color = Color.White,
                maxLines = 1,
            )
            Text(
                deltaText((target - origin).roundToInt()),
                style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = Tabular),
                color = MaterialTheme.colorScheme.primary,
                maxLines = 1,
            )
        }
        if (chapter != null) {
            Text(
                chapter,
                style = MaterialTheme.typography.bodySmall,
                color = Color.White.copy(alpha = .75f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.widthIn(max = frameWidth).padding(bottom = 2.dp),
            )
        }
    }
}

/** One thumbnail cut from the server's trickplay tiles. Tiles are kept once loaded. */
@Composable
private fun TrickplayFrame(itemId: String, images: TrickplayImages, seconds: Double, modifier: Modifier) {
    val context = LocalContext.current
    val perTile = (images.columns * images.rows).coerceAtLeast(1)
    val n = (seconds / images.intervalSeconds).toInt().coerceIn(0, (images.count - 1).coerceAtLeast(0))
    val tile = n / perTile
    val tiles = remember(itemId) { mutableStateMapOf<Int, ImageBitmap>() }
    LaunchedEffect(itemId, tile) {
        if (tile in tiles) return@LaunchedEffect
        val request = ImageRequest.Builder(context).data(images.tileUrl(itemId, tile)).allowHardware(false).build()
        val result = SingletonImageLoader.get(context).execute(request)
        (result as? SuccessResult)?.image?.toBitmap()?.asImageBitmap()?.let { tiles[tile] = it }
    }
    val loaded = tiles[tile]
    Canvas(modifier.background(Color.Black)) {
        val b = loaded ?: return@Canvas
        val i = n % perTile
        drawImage(
            b,
            srcOffset = IntOffset((i % images.columns) * images.width, (i / images.columns) * images.height),
            srcSize = IntSize(images.width, images.height),
            dstSize = IntSize(size.width.toInt(), size.height.toInt()),
            // The stills are small; drawn this big they need the smooth filter.
            filterQuality = FilterQuality.High,
        )
    }
}

/**
 * A round button in the control row. Focus fills it white and names it
 * quietly under the row ([label], with [value] like the speed), so the icon
 * reads from the sofa. [primary] is Play/Pause: filled at rest, brand blue under focus.
 * [active] marks a setting that isn't the default.
 */
@Composable
private fun OsdButton(
    icon: ImageVector?,
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    value: String? = null,
    active: Boolean = false,
    primary: Boolean = false,
    size: Dp = 52.dp,
    glyph: (@Composable (Dp) -> Unit)? = null,
    overlay: @Composable BoxScope.() -> Unit = {},
) {
    var focused by remember { mutableStateOf(false) }
    val scheme = MaterialTheme.colorScheme
    Box(contentAlignment = Alignment.Center) {
        IconButton(
            onClick = onClick,
            modifier = modifier.size(size).onFocusChanged { focused = it.isFocused },
            scale = IconButtonDefaults.scale(focusedScale = 1.12f),
            colors = if (primary) {
                IconButtonDefaults.colors(
                    containerColor = Color.White.copy(alpha = .92f),
                    contentColor = Color.Black,
                    focusedContainerColor = scheme.primary,
                    focusedContentColor = scheme.onPrimary,
                )
            } else {
                IconButtonDefaults.colors(
                    containerColor = Color.White.copy(alpha = .1f),
                    contentColor = Color.White,
                    focusedContainerColor = Color.White,
                    focusedContentColor = Color.Black,
                )
            },
        ) {
            if (glyph != null) {
                Box(Modifier.semantics { contentDescription = label }) { glyph(size * .62f) }
            } else if (icon != null) {
                Icon(icon, contentDescription = label, modifier = Modifier.size(size * .5f))
            }
            overlay()
        }
        if (active) {
            Box(
                Modifier.align(Alignment.BottomCenter).offset(y = 7.dp).width(14.dp).height(3.dp)
                    .clip(Pill).background(scheme.primary),
            )
        }
        LabelBelow(focused, if (value != null) "$label · $value" else label)
    }
}

/**
 * The focused button's name, quiet under the control row: one line on the
 * same baseline for every button whatever its size, centred on the button
 * but held inside the row's margins, so a label at either end never runs
 * off the screen.
 */
@Composable
private fun BoxScope.LabelBelow(visible: Boolean, text: String) {
    Layout(
        content = {
            AnimatedVisibility(
                visible,
                enter = fadeIn(tween(140)),
                exit = fadeOut(tween(100)),
            ) {
                Text(
                    text,
                    style = MaterialTheme.typography.labelMedium,
                    color = Color.White.copy(alpha = .8f),
                    maxLines = 1,
                )
            }
        },
        modifier = Modifier.matchParentSize(),
    ) { measurables, constraints ->
        val placeables = measurables.map { it.measure(Constraints()) }
        layout(constraints.maxWidth, constraints.maxHeight) {
            // From the button's centre to the row's bottom edge, plus a little air.
            val top = constraints.maxHeight / 2 + (ControlRowHeight / 2 + 4.dp).roundToPx()
            val margin = OsdSide.roundToPx()
            // Reading the coordinates here places the pill again whenever the button moves.
            val here = coordinates
            val left = here?.positionInRoot()?.x ?: 0f
            val screen = here?.findRootCoordinates()?.size?.width
            placeables.forEach {
                var x = (constraints.maxWidth - it.width) / 2
                if (screen != null) {
                    val most = screen - margin - it.width
                    val onScreen = (left + x).roundToInt()
                    x += if (most < margin) (screen - it.width) / 2 - onScreen else onScreen.coerceIn(margin, most) - onScreen
                }
                it.place(x, top)
            }
        }
    }
}

/** A turning arc, for Play/Pause while the stream buffers. */
@Composable
private fun BufferingRing(modifier: Modifier) {
    val turn by rememberInfiniteTransition(label = "buffering").animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(900, easing = LinearEasing)),
        label = "turn",
    )
    val color = MaterialTheme.colorScheme.primary
    Canvas(modifier) {
        drawArc(color, turn, 100f, useCenter = false, style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round))
    }
}

// ---- Stats for nerds ----

private fun codecName(mime: String?): String? = when (mime) {
    null -> null
    "video/avc" -> "H.264"
    "video/hevc" -> "HEVC"
    "video/av01" -> "AV1"
    "video/x-vnd.on2.vp9" -> "VP9"
    "video/x-vnd.on2.vp8" -> "VP8"
    "video/dolby-vision" -> "Dolby Vision"
    "video/mpeg2" -> "MPEG-2"
    "audio/mp4a-latm" -> "AAC"
    "audio/ac3" -> "AC-3"
    "audio/eac3" -> "E-AC-3"
    "audio/eac3-joc" -> "E-AC-3 Atmos"
    "audio/ac4" -> "AC-4"
    "audio/true-hd" -> "TrueHD"
    "audio/vnd.dts" -> "DTS"
    "audio/vnd.dts.hd" -> "DTS-HD"
    "audio/opus" -> "Opus"
    "audio/vorbis" -> "Vorbis"
    "audio/flac" -> "FLAC"
    "audio/alac" -> "ALAC"
    "audio/mpeg" -> "MP3"
    "audio/raw" -> "PCM"
    else -> mime.substringAfter('/').uppercase()
}

private fun channelLayout(channels: Int): String = when (channels) {
    1 -> "1.0"
    2 -> "2.0"
    6 -> "5.1"
    8 -> "7.1"
    else -> "$channels ch"
}

private fun fpsText(fps: Float): String? =
    fps.takeIf { it > 0f }?.let { String.format(AppLocale, "%.3f", it).trimEnd('0').trimEnd('.', ',') }

@Composable
private fun StatsCard(start: PlaybackStart, watch: PlayerWatch, method: String, duration: Double) {
    val video = watch.videoFormat
    val audio = watch.audioFormat
    val size = watch.videoSize
    val preset = start.qualities.firstOrNull { it.id == start.quality }
    val rows = buildList {
        add(stringResource(R.string.tv_player_stats_method) to (method + (preset?.let { " · ${it.height}p" } ?: "")))
        (start.item.container ?: if (start.hls) "HLS" else null)?.let { add(stringResource(R.string.tv_player_stats_container) to it.uppercase()) }
        if (size.width > 0 && size.height > 0) {
            add(stringResource(R.string.tv_player_stats_resolution) to listOfNotNull("${size.width}×${size.height}", video?.frameRate?.let(::fpsText)?.let { "$it fps" }).joinToString(" @ "))
        }
        val videoCodec = codecName(video?.sampleMimeType)
        if (videoCodec != null) {
            val range = start.item.probe?.video?.dynamicRange?.takeIf { preset == null && it != "SDR" }
            add(stringResource(R.string.tv_player_stats_video) to listOfNotNull(videoCodec, range).joinToString(" · "))
        }
        val audioCodec = codecName(audio?.sampleMimeType)
        if (audio != null && audioCodec != null) {
            add(
                stringResource(R.string.tv_player_stats_audio) to listOfNotNull(
                    audioCodec,
                    audio.channelCount.takeIf { it > 0 }?.let(::channelLayout),
                    audio.sampleRate.takeIf { it > 0 }?.let { "${it / 1000} kHz" },
                ).joinToString(" · "),
            )
        }
        val bitrate = video?.bitrate?.takeIf { it > 0 }?.toLong() ?: preset?.bitrate?.takeIf { it > 0 }
        if (bitrate != null) add(stringResource(R.string.tv_player_stats_bitrate) to String.format(AppLocale, "%.1f Mbps", bitrate / 1_000_000.0))
        add(stringResource(R.string.tv_player_stats_buffer) to String.format(AppLocale, "%.1f s", (watch.buffered - watch.position).coerceAtLeast(0.0)))
        add(stringResource(R.string.tv_player_stats_dropped) to watch.dropped.toString())
    }
    val mono = MaterialTheme.typography.bodySmall.copy(fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 19.sp)
    val shape = RoundedCornerShape(12.dp)
    Column(
        Modifier.width(340.dp)
            .clip(shape)
            .background(Color.Black.copy(alpha = .74f))
            .border(1.dp, Color.White.copy(alpha = .12f), shape)
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Text(stringResource(R.string.tv_player_stats), style = MaterialTheme.typography.labelLarge, color = Color.White, modifier = Modifier.padding(bottom = 8.dp))
        rows.forEach { (label, value) ->
            Row(Modifier.fillMaxWidth()) {
                Text(label, style = mono, color = Color.White.copy(alpha = .6f), maxLines = 1, modifier = Modifier.width(120.dp))
                Text(value, style = mono, color = Color.White, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Text(
            formatTime(watch.position.roundToInt()) + " / " + formatTime(duration.roundToInt()),
            style = mono,
            color = Color.White.copy(alpha = .6f),
            modifier = Modifier.padding(top = 6.dp),
        )
    }
}

// ---- Prompts and notes ----

@Composable
private fun SkipPill(label: String, focusRequester: FocusRequester, onKey: (KeyEvent) -> Boolean, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.focusRequester(focusRequester).onPreviewKeyEvent(onKey),
        shape = ButtonDefaults.shape(Pill),
        colors = ButtonDefaults.colors(
            containerColor = Color.Black.copy(alpha = .62f),
            contentColor = Color.White,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black,
        ),
        border = ButtonDefaults.border(border = Border(BorderStroke(1.5.dp, Color.White.copy(alpha = .7f)), shape = Pill)),
        scale = ButtonDefaults.scale(focusedScale = 1.08f),
        contentPadding = PaddingValues(horizontal = 22.dp, vertical = 12.dp),
    ) {
        Icon(Icons.Filled.SkipNext, contentDescription = null, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(8.dp))
        Text(label, style = MaterialTheme.typography.titleMedium)
    }
}

/** The next episode over the credits: its still, its name, a countdown, Play now (focused) and Cancel. */
@Composable
private fun UpNextCard(
    next: MediaItem,
    countdown: Int?,
    playFocus: FocusRequester,
    onPlay: () -> Unit,
    onCancel: () -> Unit,
    onUp: () -> Unit,
) {
    val shape = RoundedCornerShape(18.dp)
    val name = next.episode?.name?.takeIf { it.isNotBlank() } ?: next.label?.title ?: next.title.name
    val progress by animateFloatAsState(
        targetValue = (countdown ?: UP_NEXT_COUNTDOWN).toFloat() / UP_NEXT_COUNTDOWN,
        animationSpec = tween(950, easing = LinearEasing),
        label = "upNextCountdown",
    )
    Row(
        Modifier.width(520.dp)
            .clip(shape)
            .background(Brush.verticalGradient(listOf(Color(0xF21C1C20), Color(0xF20B0B0D))))
            .border(1.dp, Color.White.copy(alpha = .1f), shape)
            .onPreviewKeyEvent {
                if (it.key == Key.DirectionUp && it.type == KeyEventType.KeyDown) {
                    onUp()
                    true
                } else {
                    false
                }
            }
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(192.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(10.dp))) {
            ArtImage(next.episode?.still ?: next.title.images.backdrop, Modifier.fillMaxSize(), size = "medium")
            if (countdown != null) {
                Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(4.dp).background(Color.Black.copy(alpha = .5f))) {
                    Box(Modifier.fillMaxWidth(progress).height(4.dp).background(MaterialTheme.colorScheme.primary))
                }
            }
        }
        Column(Modifier.weight(1f).padding(start = 16.dp)) {
            Text(
                stringResource(R.string.tv_player_up_next).uppercase(),
                style = MaterialTheme.typography.labelMedium.copy(letterSpacing = 1.4.sp),
                color = MaterialTheme.colorScheme.primary,
            )
            Text(
                listOfNotNull(episodeCode(next), name).joinToString(" · "),
                style = MaterialTheme.typography.titleMedium,
                color = Color.White,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 4.dp),
            )
            if (countdown != null) {
                Text(
                    stringResource(R.string.tv_player_up_next_in, countdown),
                    style = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = Tabular),
                    color = Color.White.copy(alpha = .7f),
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
            Row(Modifier.padding(top = 12.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(onClick = onPlay, modifier = Modifier.focusRequester(playFocus)) {
                    Icon(Icons.Filled.PlayArrow, contentDescription = null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(stringResource(R.string.tv_player_play_now))
                }
                OutlinedButton(onClick = onCancel) { Text(stringResource(R.string.tv_player_cancel)) }
            }
        }
    }
}

/** Play or pause, for a moment in the middle, after the remote's key. */
@Composable
private fun BoxScope.CenterFlash(flash: Flash?) {
    val shown = remember { mutableStateOf(Icons.Filled.PlayArrow) }
    if (flash != null) shown.value = flash.icon
    AnimatedVisibility(
        visible = flash != null,
        modifier = Modifier.align(Alignment.Center),
        enter = fadeIn(tween(120)) + scaleIn(tween(160), initialScale = .7f),
        exit = fadeOut(tween(380)) + scaleOut(tween(380), targetScale = 1.25f),
    ) {
        Box(Modifier.size(112.dp).clip(CircleShape).background(Color.Black.copy(alpha = .5f)), contentAlignment = Alignment.Center) {
            Icon(shown.value, contentDescription = null, tint = Color.White, modifier = Modifier.size(56.dp))
        }
    }
}

/** The remote's rewind or fast-forward, added up while the presses keep coming, on its side of the picture. */
@Composable
private fun BoxScope.SkipNotes(note: SkipNote?) {
    val shown = remember { mutableStateOf(SkipNote(true, 0, 0)) }
    if (note != null) shown.value = note
    listOf(false, true).forEach { forward ->
        AnimatedVisibility(
            visible = note != null && note.forward == forward,
            modifier = Modifier.align(if (forward) Alignment.CenterEnd else Alignment.CenterStart).padding(horizontal = 120.dp),
            enter = fadeIn(tween(120)) + scaleIn(tween(160), initialScale = .85f),
            exit = fadeOut(tween(320)),
        ) {
            Column(
                Modifier.size(132.dp).clip(CircleShape).background(Color.Black.copy(alpha = .5f)),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(
                    if (forward) Icons.Filled.FastForward else Icons.Filled.FastRewind,
                    contentDescription = null,
                    tint = Color.White,
                    modifier = Modifier.size(40.dp),
                )
                Text(
                    deltaText(shown.value.seconds),
                    style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = Tabular, fontWeight = FontWeight.SemiBold),
                    color = Color.White,
                )
            }
        }
    }
}

/** A short note at the top for a setting just changed, like the picture filling the screen. */
@Composable
private fun StatusNote(note: Note?, modifier: Modifier) {
    val shown = remember { mutableStateOf<Note?>(null) }
    if (note != null) shown.value = note
    AnimatedVisibility(
        visible = note != null,
        modifier = modifier,
        enter = fadeIn(tween(160)) + slideInVertically(tween(220)) { -it / 2 },
        exit = fadeOut(tween(240)),
    ) {
        val n = shown.value ?: return@AnimatedVisibility
        Row(
            Modifier.clip(Pill).background(Color.Black.copy(alpha = .72f)).border(1.dp, Color.White.copy(alpha = .12f), Pill)
                .padding(horizontal = 22.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(n.icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(24.dp))
            Text(n.title, style = MaterialTheme.typography.titleSmall, color = Color.White)
        }
    }
}

@Composable
private fun PlayerError(message: String, onRetry: () -> Unit, onBack: () -> Unit) {
    val active = LocalTvPageActive.current
    BackHandler(enabled = active, onBack = onBack)
    val retry = remember { FocusRequester() }
    LaunchedEffect(active) {
        if (!active) return@LaunchedEffect
        repeat(20) {
            awaitFrame()
            if (retry.ask()) return@LaunchedEffect
        }
    }
    Box(
        Modifier.fillMaxSize().background(
            Brush.radialGradient(listOf(Color.Black.copy(alpha = .8f), Color.Black.copy(alpha = .95f)), radius = 1_600f),
        ),
        contentAlignment = Alignment.Center,
    ) {
        Column(Modifier.widthIn(max = 640.dp).padding(horizontal = OsdSide), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier.size(72.dp).clip(CircleShape).background(MatineePalette.SurfaceContainerHigh),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.ErrorOutline, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(36.dp))
            }
            Text(
                stringResource(R.string.tv_player_error),
                style = MaterialTheme.typography.headlineSmall,
                color = Color.White,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 20.dp),
            )
            Text(
                message.ifBlank { stringResource(CoreR.string.player_failed) },
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                maxLines = 4,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = 8.dp),
            )
            Row(Modifier.padding(top = 28.dp), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Button(onClick = onRetry, modifier = Modifier.focusRequester(retry)) {
                    Icon(Icons.Filled.Replay, contentDescription = null, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.tv_player_retry))
                }
                OutlinedButton(onClick = onBack) { Text(stringResource(CoreR.string.common_back)) }
            }
        }
    }
}

// ---- Drawers ----

/**
 * A panel that slides in from the right. Focus stays inside it while
 * [trapped] says it's open; Back closes it (the player's BackHandler).
 */
@Composable
private fun SideDrawer(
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
                    if (thumbs != null && thumbAt != null) {
                        TrickplayFrame(
                            thumbs.first,
                            thumbs.second,
                            thumbAt,
                            Modifier.width(96.dp).aspectRatio(thumbs.second.width.toFloat() / thumbs.second.height.coerceAtLeast(1))
                                .clip(RoundedCornerShape(6.dp)),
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
private fun ColumnScope.TracksDrawer(
    start: PlaybackStart,
    serverSubtitle: String?,
    serverAudio: Int?,
    onChoose: (TrackChoice) -> Unit,
) {
    var tab by remember { mutableIntStateOf(0) }
    var touched by remember { mutableStateOf(false) }
    val current = currentChoice(start)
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
                detail = listOfNotNull(t.format?.uppercase(), forcedLabel.takeIf { t.forced }).joinToString(" · ").ifEmpty { null },
                selected = start.subtitle?.id == t.id,
                badge = defaultLabel.takeIf { serverSubtitle == t.id },
                onPick = { onChoose(current.copy(subtitleId = t.id, subtitlesOff = false)) },
            )
        }
    } else {
        start.audioTracks.map { t ->
            Choice(
                key = "a:${t.index}",
                title = t.label,
                detail = isoLanguageName(t.language)?.takeIf { !t.label.contains(it, ignoreCase = true) },
                selected = start.audio?.index == t.index,
                badge = defaultLabel.takeIf { serverAudio == t.index },
                onPick = { onChoose(current.copy(audio = t.index)) },
            )
        }
    }
    key(tab) { ChoiceList(choices, autoFocus = !touched) }
}

/** The file as it is, or one of the server's encodes for a slower connection. */
@Composable
private fun ColumnScope.QualityDrawer(start: PlaybackStart, onChoose: (TrackChoice) -> Unit) {
    val current = currentChoice(start)
    val video = start.item.probe?.video
    val original = video?.let { v ->
        listOfNotNull(v.resolution?.let(::resolutionName), dynamicRanges(v).firstOrNull(), v.format).joinToString(" · ").ifEmpty { null }
    }
    val choices = listOf(
        Choice(
            key = "original",
            title = stringResource(R.string.tv_player_original),
            detail = original,
            selected = start.qualities.none { it.id == start.quality },
            onPick = { onChoose(current.copy(quality = "original")) },
        ),
    ) + start.qualities.map { q ->
        Choice(
            key = q.id,
            title = "${q.height}p",
            detail = q.bitrate.takeIf { it > 0 }?.let { String.format(AppLocale, "%.0f Mbps", it / 1_000_000.0) },
            selected = start.quality == q.id,
            onPick = { onChoose(current.copy(quality = q.id)) },
        )
    }
    ChoiceList(choices, autoFocus = true)
}

@Composable
private fun ColumnScope.SpeedDrawer(speed: Float, onSpeed: (Float) -> Unit) {
    val normal = stringResource(R.string.tv_player_speed_normal)
    val choices = SPEEDS.map { s ->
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
private fun ColumnScope.ChaptersDrawer(
    itemId: String,
    chapters: List<Chapter>,
    trickplay: TrickplayImages?,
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
    ChoiceList(choices, autoFocus = true, thumbs = trickplay?.let { itemId to it })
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
private fun ColumnScope.EpisodesDrawer(start: PlaybackStart, onPlay: (String) -> Unit) {
    val titleId = start.item.title.id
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
            detail.specials?.let { add(it.number to seasonName(it.name, it.number)) }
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
            items(seasons, key = { it.first }) { (number, label) ->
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
    val minutes = episode.episode?.runtimeMinutes ?: episode.durationSeconds?.div(60)?.toInt()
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
                ArtImage(episode.episode?.still ?: episode.title.images.backdrop, Modifier.fillMaxSize(), size = "small")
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
