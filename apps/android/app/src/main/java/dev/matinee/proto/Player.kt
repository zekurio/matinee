package dev.matinee.proto

import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import android.app.Activity
import android.app.PictureInPictureParams
import android.content.Context
import android.content.ContextWrapper
import android.media.AudioManager
import android.os.Build
import android.provider.Settings as AndroidSettings
import android.graphics.Typeface
import android.util.TypedValue
import android.view.accessibility.CaptioningManager
import android.util.Rational
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn as AndroidOptIn
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.ui.draw.blur
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.foundation.layout.systemGestures
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.material.icons.automirrored.filled.VolumeOff
import androidx.compose.material.icons.outlined.FitScreen
import androidx.compose.material.icons.outlined.Fullscreen
import androidx.compose.material.icons.outlined.LightMode
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.BrightnessMedium
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.FastForward
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.outlined.AspectRatio
import androidx.compose.material.icons.outlined.ClosedCaption
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PictureInPictureAlt
import androidx.compose.material.icons.outlined.HighQuality
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material.icons.outlined.VideoLibrary
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.ToggleButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.SliderState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.ToggleButton
import androidx.compose.material3.rememberSliderState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.PointerId
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.CaptionStyleCompat
import androidx.media3.ui.SubtitleView
import androidx.media3.ui.compose.ContentFrame
import coil3.SingletonImageLoader
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.toBitmap
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.roundToInt
import kotlin.math.sin
import androidx.compose.animation.core.Animatable
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.PathOperation
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.LayoutDirection

/** The speeds the sheet offers as one-press presets. The slider goes finer, by 0.05. */
private val SPEED_PRESETS = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f)
private const val MIN_SPEED = .25f
private const val MAX_SPEED = 2f

/** "1×", "1.25×", "0.5×": the speed with no trailing zeros. */
private fun speedLabel(speed: Float): String {
    val hundredths = (speed * 100).roundToInt()
    val whole = hundredths / 100
    val fraction = hundredths % 100
    val point = java.text.DecimalFormatSymbols.getInstance(AppLocale).decimalSeparator
    val decimal = when {
        fraction == 0 -> ""
        fraction % 10 == 0 -> "$point${fraction / 10}"
        else -> "$point${fraction.toString().padStart(2, '0')}"
    }
    return "$whole$decimal×"
}

/** The part of the video's height a swipe crosses to go from nothing to full. */
private const val SwipeFullRange = .66f

/** Seconds a sideways swipe moves the video for each dp the finger travels. */
private const val SwipeSecondsPerDp = .25

/** A brightness or volume level that started at [start] after the finger moved [dy] px down a [height] px video. Up raises it. */
private fun swipeLevel(start: Float, dy: Float, height: Float): Float =
    if (height <= 0f) start else (start - dy / (height * SwipeFullRange)).coerceIn(0f, 1f)

/** Some screens turn their backlight off at 0, so the lowest brightness stays just above. */
private const val MinBrightness = .01f

// A window's brightness is the backlight's power, and the eye goes by ratios, so equal
// steps of it look huge near the bottom and like nothing near the top. A swipe's level
// goes through the curve the system's own slider uses, the hybrid log-gamma one in
// Android's BrightnessUtils, so each bit of the swipe looks like the same step.
private const val HlgR = .5f
private const val HlgA = .17883277f
private const val HlgB = .28466892f
private const val HlgC = .55991073f

/** The window brightness, from [MinBrightness] to 1, for a swipe level from 0 to 1. */
private fun brightnessOfLevel(level: Float): Float {
    val at = level.coerceIn(0f, 1f)
    val power = if (at <= HlgR) (at / HlgR).let { it * it } else kotlin.math.exp((at - HlgC) / HlgA) + HlgB
    return (MinBrightness + (1 - MinBrightness) * power / 12f).coerceIn(MinBrightness, 1f)
}

/** The swipe level, from 0 to 1, that gives a window brightness. */
private fun levelOfBrightness(brightness: Float): Float {
    val power = (brightness.coerceIn(MinBrightness, 1f) - MinBrightness) / (1 - MinBrightness) * 12f
    val level = if (power <= 1f) kotlin.math.sqrt(power) * HlgR else HlgA * kotlin.math.ln(power - HlgB) + HlgC
    return level.coerceIn(0f, 1f)
}

private fun formatTime(totalSeconds: Int): String {
    val safe = totalSeconds.coerceAtLeast(0)
    val h = safe / 3600
    val m = (safe % 3600) / 60
    val s = (safe % 60).toString().padStart(2, '0')
    return if (h > 0) "$h:${m.toString().padStart(2, '0')}:$s" else "$m:$s"
}

private fun deltaText(seconds: Int): String = (if (seconds < 0) "-" else "+") + formatTime(abs(seconds))

private fun chapterAt(start: PlaybackStart, seconds: Double): String? =
    start.chapters.lastOrNull { seconds >= it.startSeconds }?.title

/** The picture's shape for the PiP window, at most 2.39:1 either way, 16:9 until the first frame. */
private fun pipRatio(size: VideoSize): Rational {
    if (size.width <= 0 || size.height <= 0) return Rational(16, 9)
    val ratio = size.width.toFloat() / size.height
    return when {
        ratio > 2.39f -> Rational(239, 100)
        ratio < 1f / 2.39f -> Rational(100, 239)
        else -> Rational(size.width, size.height)
    }
}

private fun pipParams(ratio: Rational, autoEnter: Boolean): PictureInPictureParams {
    val builder = PictureInPictureParams.Builder().setAspectRatio(ratio)
    if (Build.VERSION.SDK_INT >= 31) builder.setAutoEnterEnabled(autoEnter)
    return builder.build()
}

/** Which side sheet is up. [Tracks] opens on its tab: 0 subtitles, 1 audio, 2 quality. */
private sealed interface Sheet {
    data class Tracks(val tab: Int) : Sheet
    data object Speed : Sheet
    data object Episodes : Sheet
}

@AndroidOptIn(UnstableApi::class)
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun PlayerScreen(itemId: String, onBack: () -> Unit, local: DownloadEntry? = null) {
    val context = LocalContext.current
    val controller = remember(itemId) { PlaybackController(context.applicationContext, itemId, local) }
    DisposableEffect(controller) { onDispose { controller.release() } }
    val view = LocalView.current
    DisposableEffect(Unit) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }

    // Picture-in-picture: the activity says when the window is down to the picture.
    val host = remember(context) { context.activityOrNull() as? ComponentActivity }
    var inPip by remember { mutableStateOf(host?.isInPictureInPictureMode == true) }
    DisposableEffect(host) {
        if (host == null) return@DisposableEffect onDispose { }
        val listener = Consumer<PictureInPictureModeChangedInfo> { info -> inPip = info.isInPictureInPictureMode }
        host.addOnPictureInPictureModeChangedListener(listener)
        onDispose { host.removeOnPictureInPictureModeChangedListener(listener) }
    }

    // Going home while it plays drops into the corner by itself, on Android 12 and up.
    var playing by remember { mutableStateOf(false) }
    var ratio by remember { mutableStateOf(Rational(16, 9)) }
    LaunchedEffect(controller) {
        while (true) {
            playing = controller.player.isPlaying
            ratio = pipRatio(controller.player.videoSize)
            delay(250)
        }
    }
    LaunchedEffect(host, playing, ratio) {
        if (Build.VERSION.SDK_INT >= 31) {
            runCatching { host?.setPictureInPictureParams(pipParams(ratio, autoEnter = playing)) }
        }
    }
    val latestRatio by rememberUpdatedState(ratio)
    DisposableEffect(host) {
        onDispose {
            if (Build.VERSION.SDK_INT >= 31) {
                runCatching { host?.setPictureInPictureParams(pipParams(latestRatio, autoEnter = false)) }
            }
        }
    }

    val start = controller.start
    // Subtitles move up while the controls show, so the seek bar never sits on a line of dialogue.
    var chromeUp by remember { mutableStateOf(false) }
    // Fill crops the picture to the screen; the pinch and the action row both set it.
    var fill by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().background(Color.Black)) {
        ContentFrame(
            player = controller.player,
            modifier = Modifier.fillMaxSize(),
            contentScale = if (fill) ContentScale.Crop else ContentScale.Fit,
        )
        val chromeShown = chromeUp && start != null && !inPip
        AnimatedVisibility(
            visible = chromeShown,
            enter = fadeIn(MaterialTheme.motionScheme.fastEffectsSpec()),
            exit = fadeOut(MaterialTheme.motionScheme.fastEffectsSpec()),
        ) {
            ChromeScrims()
        }
        Subtitles(controller.player, lifted = chromeShown)
        when {
            start != null -> PlayerChrome(
                controller = controller,
                start = start,
                download = local,
                inPip = inPip,
                fill = fill,
                onFill = { fill = it },
                onBack = onBack,
                onChrome = { chromeUp = it },
            )
            // In PiP the picture and its subtitles are all that's left.
            inPip -> Unit
            else -> {
                BackHandler(onBack = onBack)
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    val error = controller.error
                    if (error != null) {
                        Text(error, color = Color.White, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.padding(48.dp))
                    } else {
                        LoadingIndicator()
                    }
                }
                IconButton(onClick = onBack, modifier = Modifier.padding(start = 24.dp, top = 16.dp)) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.common_back), tint = Color.White)
                }
            }
        }
    }
}

/** Media3 draws cues, PGS pictures included, through its SubtitleView. */
@AndroidOptIn(UnstableApi::class)
@Composable
private fun Subtitles(player: Player, lifted: Boolean) {
    val context = LocalContext.current
    // Android's caption preferences win where someone set them; the rest comes from Matinee's style.
    val captioning = remember(context) { context.getSystemService(CaptioningManager::class.java) }
    val style = remember(captioning) { subtitleStyle(captioning) }
    val fontScale = captioning?.takeIf { it.isEnabled }?.fontScale ?: 1f
    var subtitleView by remember { mutableStateOf<SubtitleView?>(null) }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        // Cues often carry their own line, which SubtitleView's bottom padding fraction ignores, so the
        // view itself gets a bottom inset: a margin over the edge, or room for the controls under it.
        val rest = maxHeight * .05f
        val inset by animateDpAsState(
            targetValue = if (lifted) SubtitleLiftedInset else rest,
            animationSpec = MaterialTheme.motionScheme.defaultSpatialSpec(),
            label = "subtitleInset",
        )
        // Sized against the whole screen rather than the inset view, so a line keeps its size when it lifts.
        val textPx = with(LocalDensity.current) { maxHeight.toPx() } * SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * 1.1f * fontScale
        AndroidView(
            factory = { SubtitleView(it).apply { setBottomPaddingFraction(0f) }.also { v -> subtitleView = v } },
            update = { v ->
                v.setFixedTextSize(TypedValue.COMPLEX_UNIT_PX, textPx)
                v.setStyle(style)
            },
            // The spring overshoots on its way down, and padding can't go below zero.
            modifier = Modifier.fillMaxSize().padding(bottom = inset.coerceAtLeast(0.dp)),
        )
    }
    DisposableEffect(player, subtitleView) {
        val listener = object : Player.Listener {
            override fun onCues(cueGroup: CueGroup) {
                subtitleView?.setCues(cueGroup.cues)
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }
}

/** The labelled actions along the bottom edge: speed, lock, episodes, audio and subtitles. */
private val ActionRowHeight = 40.dp
private val ActionRowBottom = 4.dp

/** The seek bar, the full width, over the action row. */
private val SeekBarHeight = 40.dp
private val SeekBarBottom = ActionRowBottom + ActionRowHeight
private val SeekBarSide = 20.dp

/** Where a skip button sits over the bottom edge while the chrome is hidden. */
private val HiddenSkipBottom = 24.dp

/** Each control in the middle row gets this much width, so their centres sit evenly apart. */
private val ControlSlot = 112.dp

/** The times row sits on the seek bar. */
private val TimesRowBottom = SeekBarBottom + SeekBarHeight - 6.dp

/** Where the times row over the seek bar ends, from the bottom: its padding and a 20 dp line. */
private val BottomChromeHeight = TimesRowBottom + 20.dp

/** The top bar's height: 12 dp of padding, the title and the line under it. */
private val TopChromeHeight = 72.dp

/** While the controls show, a cue's last line sits just over the times row. */
private val SubtitleLiftedInset = BottomChromeHeight + 8.dp

/** White text with a dark outline instead of a black box, so a line reads on any frame and covers less of it. */
@AndroidOptIn(UnstableApi::class)
private val SubtitleStyle = CaptionStyleCompat(
    android.graphics.Color.WHITE,
    android.graphics.Color.TRANSPARENT,
    android.graphics.Color.TRANSPARENT,
    CaptionStyleCompat.EDGE_TYPE_OUTLINE,
    android.graphics.Color.BLACK,
    Typeface.create(Typeface.DEFAULT, 500, false),
)

/**
 * Turning captions on in Android's settings leaves every colour "unspecified" until someone picks
 * one, and Media3 reads unspecified as its black box. Only what was set overrides Matinee's style.
 */
@AndroidOptIn(UnstableApi::class)
private fun subtitleStyle(captioning: CaptioningManager?): CaptionStyleCompat {
    val user = captioning?.takeIf { it.isEnabled }?.userStyle ?: return SubtitleStyle
    val base = SubtitleStyle
    return CaptionStyleCompat(
        if (user.hasForegroundColor()) user.foregroundColor else base.foregroundColor,
        if (user.hasBackgroundColor()) user.backgroundColor else base.backgroundColor,
        if (user.hasWindowColor()) user.windowColor else base.windowColor,
        if (user.hasEdgeType()) user.edgeType else base.edgeType,
        if (user.hasEdgeColor()) user.edgeColor else base.edgeColor,
        user.typeface ?: base.typeface,
    )
}

/** So the copy and the icons read on a bright scene: a quiet veil, and scrims at both ends. */
@Composable
private fun ChromeScrims() {
    Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .35f))) {
        Box(
            Modifier.align(Alignment.TopCenter).fillMaxWidth().height(160.dp)
                .background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = .75f), Color.Transparent))),
        )
        Box(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(160.dp)
                .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .85f)))),
        )
    }
}

/** One skip or a burst of them on one side of the picture, and how far they add up to. */
private data class SkipFeedback(val left: Boolean, val seconds: Int)

/** Brightness or volume while a drag changes it. */
private data class LevelFeedback(val left: Boolean, val value: Float)

@AndroidOptIn(UnstableApi::class)
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun PlayerChrome(
    controller: PlaybackController,
    start: PlaybackStart,
    download: DownloadEntry?,
    inPip: Boolean,
    fill: Boolean,
    onFill: (Boolean) -> Unit,
    onBack: () -> Unit,
    onChrome: (Boolean) -> Unit,
) {
    val context = LocalContext.current
    val offline = download != null
    val activity = remember(context) { context.activityOrNull() }
    val audio = remember(context) { context.getSystemService(AudioManager::class.java) }
    val duration = controller.duration.toFloat().coerceAtLeast(1f)
    var controlsVisible by remember { mutableStateOf(true) }
    var sheet by remember { mutableStateOf<Sheet?>(null) }
    // The sheet that slid out last, so its exit animation still has something to draw.
    var lastSheet by remember { mutableStateOf<Sheet>(Sheet.Speed) }
    var locked by remember { mutableStateOf(false) }
    var unlockShown by remember { mutableStateOf(false) }
    var unlockTick by remember { mutableIntStateOf(0) }
    var playing by remember { mutableStateOf(true) }
    var buffering by remember { mutableStateOf(false) }
    var touched by remember { mutableIntStateOf(0) }
    var speed by remember { mutableFloatStateOf(1f) }
    var holding by remember { mutableStateOf(false) }
    var speedBeforeHold by remember { mutableFloatStateOf(1f) }
    var skipFeedback by remember { mutableStateOf(SkipFeedback(left = false, seconds = 10)) }
    var skipShown by remember { mutableStateOf(false) }
    var skipTick by remember { mutableIntStateOf(0) }
    var lastSkipAt by remember { mutableLongStateOf(0L) }
    var levelFeedback by remember { mutableStateOf(LevelFeedback(left = true, value = .5f)) }
    var levelShown by remember { mutableStateOf(false) }
    var levelDragging by remember { mutableStateOf(false) }
    var levelLeft by remember { mutableStateOf(true) }
    var levelBase by remember { mutableFloatStateOf(.5f) }
    var levelTick by remember { mutableIntStateOf(0) }
    var swipeSeek by remember { mutableStateOf<SwipeSeek?>(null) }
    var fillNoteShown by remember { mutableStateOf(false) }
    var fillNoteTick by remember { mutableIntStateOf(0) }
    // A new episode is a new scale: the bar is rebuilt for the item that's playing.
    val sliderState = remember(start.item.id) {
        SliderState(controller.filePosition.toFloat().coerceIn(0f, duration), 0, 0f..duration)
    }
    val seekInteraction = remember { MutableInteractionSource() }
    val scrubbing by seekInteraction.collectIsDraggedAsState()
    val isScrubbing by rememberUpdatedState(scrubbing)
    var dragStart by remember { mutableFloatStateOf(0f) }
    val motion = MaterialTheme.motionScheme
    val sheetOpen = sheet != null && !inPip

    // Follow the player while nobody holds the bar.
    LaunchedEffect(controller) {
        while (true) {
            if (!isScrubbing) sliderState.value = controller.filePosition.toFloat().coerceIn(0f, duration)
            playing = controller.player.playWhenReady
            buffering = controller.player.playbackState == Player.STATE_BUFFERING
            delay(250)
        }
    }
    LaunchedEffect(scrubbing) { if (scrubbing) dragStart = sliderState.value }
    // Hide the chrome after a few quiet seconds of playing.
    LaunchedEffect(controlsVisible, scrubbing) { onChrome(controlsVisible || scrubbing) }
    LaunchedEffect(controlsVisible, playing, sheet, touched, locked, inPip) {
        if (controlsVisible && playing && sheet == null && !locked && !inPip) {
            delay(4_000)
            controlsVisible = false
        }
    }
    // Bursts of double taps fade away a moment after the last one.
    LaunchedEffect(skipTick) {
        if (skipShown) {
            delay(700)
            skipShown = false
        }
    }
    LaunchedEffect(levelTick, levelDragging) {
        if (levelShown && !levelDragging) {
            delay(800)
            levelShown = false
        }
    }
    LaunchedEffect(fillNoteTick) {
        if (fillNoteShown) {
            delay(900)
            fillNoteShown = false
        }
    }
    // The unlock button goes away on its own after a few seconds.
    LaunchedEffect(unlockTick) {
        if (unlockShown) {
            delay(3_000)
            unlockShown = false
        }
    }
    // Nothing of the chrome belongs in the corner.
    LaunchedEffect(inPip) {
        if (inPip) {
            sheet = null
            unlockShown = false
        }
    }
    // Leaving the player puts the screen's own brightness and the 1x speed back.
    DisposableEffect(Unit) {
        onDispose {
            runCatching { controller.player.setPlaybackSpeed(1f) }
            activity?.window?.let { window ->
                val params = window.attributes
                params.screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
                window.attributes = params
            }
        }
    }
    BackHandler { if (sheet != null) sheet = null else onBack() }

    fun openSheet(next: Sheet) {
        lastSheet = next
        sheet = next
        touched++
    }

    fun enterPip() {
        touched++
        runCatching {
            activity?.enterPictureInPictureMode(pipParams(pipRatio(controller.player.videoSize), autoEnter = false))
        }
    }

    fun skipSide(left: Boolean) {
        val now = System.currentTimeMillis()
        val step = skipSeconds(back = left)
        skipFeedback = if (skipFeedback.left == left && skipShown && now - lastSkipAt <= 700) {
            skipFeedback.copy(seconds = skipFeedback.seconds + step)
        } else {
            SkipFeedback(left, step)
        }
        lastSkipAt = now
        skipShown = true
        skipTick++
        controller.skip(if (left) -step.toDouble() else step.toDouble())
        touched++
    }

    /** The brightness as a swipe level, or the volume, from 0 to 1. */
    fun readLevel(left: Boolean): Float {
        if (left) {
            val window = activity?.window ?: return .5f
            val set = window.attributes.screenBrightness
            val brightness = if (set >= 0f) {
                set
            } else {
                runCatching {
                    AndroidSettings.System.getInt(context.contentResolver, AndroidSettings.System.SCREEN_BRIGHTNESS, 128)
                }.getOrDefault(128) / 255f
            }
            return levelOfBrightness(brightness)
        }
        val manager = audio ?: return .5f
        val max = manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        return manager.getStreamVolume(AudioManager.STREAM_MUSIC).toFloat() / max
    }

    /** Sets the brightness to a swipe level, or the volume to the step nearest it, and says where it is now. */
    fun writeLevel(left: Boolean, level: Float): Float {
        if (left) {
            val window = activity?.window ?: return level
            val params = window.attributes
            params.screenBrightness = brightnessOfLevel(level)
            window.attributes = params
            return level
        }
        val manager = audio ?: return level
        val max = manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val step = (level * max).roundToInt().coerceIn(0, max)
        runCatching {
            // The 0 flag keeps Android's own volume panel off the picture.
            manager.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0)
        }
        return step.toFloat() / max
    }

    fun startHold() {
        speedBeforeHold = controller.player.playbackParameters.speed
        runCatching { controller.player.setPlaybackSpeed(2f) }
        holding = true
        touched++
    }

    fun endHold() {
        if (!holding) return
        runCatching { controller.player.setPlaybackSpeed(speedBeforeHold) }
        holding = false
    }

    val position = sliderState.value.toDouble()
    val segment = start.segments.firstOrNull { it.kind in setOf("intro", "recap") && position >= it.start && position < it.end - 1 }
    val credits = start.next != null && start.segments.any { it.kind == "credits" && position >= it.start }
    val showEpisodes = !offline && (start.item.episode != null || start.item.title.kind == "show")

    BoxWithConstraints(Modifier.fillMaxSize()) {
        // Gestures over the picture: a tap for the chrome, a double tap to skip, a hold for 2x,
        // a drag on either half for brightness or volume, and a pinch for fill. While locked only
        // the tap is left, and it wakes the unlock button. In PiP the touches belong to the system.
        val gestureEdges = systemGestureEdges()
        Box(
            Modifier.fillMaxSize().pointerInput(sheetOpen, locked, inPip, fill, gestureEdges) {
                if (sheetOpen || inPip) return@pointerInput
                if (locked) {
                    lockedGestures(onTap = {
                        unlockShown = true
                        unlockTick++
                        touched++
                    })
                    return@pointerInput
                }
                playerGestures(
                    onTap = {
                        controlsVisible = !controlsVisible
                        touched++
                    },
                    onSkip = { left -> skipSide(left) },
                    onHoldStart = { startHold() },
                    onHoldEnd = { endHold() },
                    onLevelStart = { left ->
                        levelLeft = left
                        levelBase = readLevel(left)
                        levelFeedback = LevelFeedback(left, levelBase)
                        levelDragging = true
                        levelShown = true
                        levelTick++
                    },
                    onLevelDrag = { dy, height ->
                        val reached = writeLevel(levelLeft, swipeLevel(levelBase, dy, height))
                        levelFeedback = LevelFeedback(levelLeft, reached)
                        levelTick++
                    },
                    onLevelEnd = {
                        levelDragging = false
                        levelTick++
                    },
                    onSeekStart = {
                        val from = controller.filePosition
                        swipeSeek = SwipeSeek(from, from)
                    },
                    onSeekDrag = { dx ->
                        swipeSeek = swipeSeek?.let { it.copy(to = (it.from + dx * SwipeSecondsPerDp).coerceIn(0.0, duration.toDouble())) }
                    },
                    onSeekEnd = { lifted ->
                        val landed = swipeSeek
                        swipeSeek = null
                        if (lifted && landed != null) {
                            controller.seekTo(landed.to)
                            sliderState.value = landed.to.toFloat().coerceIn(0f, duration)
                        }
                        touched++
                    },
                    onPinch = { out ->
                        if (fill != out) {
                            onFill(out)
                            fillNoteShown = true
                            fillNoteTick++
                        }
                        touched++
                    },
                    edges = gestureEdges,
                )
            },
        )

        if (buffering && !inPip && !locked && !(controlsVisible && !scrubbing)) {
            LoadingIndicator(Modifier.align(Alignment.Center))
        }

        // A side sheet takes the screen's attention, so the controls step back under it.
        AnimatedVisibility(
            visible = controlsVisible && !scrubbing && swipeSeek == null && !locked && !inPip && !sheetOpen,
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            ControlsLayer(
                start = start,
                playing = playing,
                buffering = buffering,
                position = position,
                duration = duration.toDouble(),
                speed = speed,
                onBack = onBack,
                onPip = { enterPip() },
                onTogglePlay = {
                    controller.player.playWhenReady = !controller.player.playWhenReady
                    touched++
                },
                onSkip = { by ->
                    controller.skip(by)
                    touched++
                },
                onSpeed = { openSheet(Sheet.Speed) },
                onLock = {
                    locked = true
                    controlsVisible = false
                    unlockShown = false
                    touched++
                },
                onEpisodes = if (showEpisodes) {
                    { openSheet(Sheet.Episodes) }
                } else {
                    null
                },
                onAudioSubtitles = { openSheet(Sheet.Tracks(0)) },
                onPrevious = if (start.previous != null) {
                    {
                        controller.playPrevious()
                        touched++
                    }
                } else {
                    null
                },
                onNext = if (start.next != null) {
                    {
                        controller.playNext()
                        touched++
                    }
                } else {
                    null
                },
            )
        }

        AnimatedVisibility(
            visible = skipShown && !inPip,
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            SkipSideFeedback(skipFeedback)
        }

        AnimatedVisibility(
            visible = levelShown && !inPip,
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            LevelGauge(levelFeedback)
        }

        AnimatedVisibility(
            visible = holding && !inPip,
            modifier = Modifier.align(Alignment.TopCenter).padding(top = 84.dp),
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            HoldPill()
        }

        AnimatedVisibility(
            visible = fillNoteShown && !inPip,
            modifier = Modifier.align(Alignment.TopCenter).padding(top = 84.dp),
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            NotePill(
                if (fill) Icons.Outlined.Fullscreen else Icons.Outlined.FitScreen,
                stringResource(if (fill) R.string.player_fill else R.string.player_fit),
            )
        }

        // Where a sideways swipe lands, with its frame, while the finger is down.
        swipeSeek?.let { seek ->
            if (!inPip) SeekNote(start.item.id, controller.trickplay, seek, duration.toDouble(), Modifier.align(Alignment.Center))
        }

        // Skip buttons stay up even while the chrome is hidden, as the server's segments say.
        val skipLabel = when {
            segment?.kind == "intro" -> stringResource(R.string.player_skip_intro)
            segment?.kind == "recap" -> stringResource(R.string.player_skip_recap)
            credits -> stringResource(R.string.player_next_episode)
            else -> null
        }
        // Just over the times row while the controls show, at the bottom edge while they don't,
        // and in line with the seek bar's end either way.
        val skipBottom by animateDpAsState(
            if (controlsVisible) BottomChromeHeight + 8.dp else HiddenSkipBottom,
            animationSpec = motion.defaultSpatialSpec(),
            label = "skip",
        )
        AnimatedVisibility(
            visible = skipLabel != null && !scrubbing && !sheetOpen && !locked && !inPip,
            modifier = Modifier.align(Alignment.BottomEnd)
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                .padding(end = SeekBarSide, bottom = skipBottom),
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            val scheme = MaterialTheme.colorScheme
            Button(
                onClick = { if (segment != null) controller.seekTo(segment.end) else controller.playNext() },
                colors = ButtonDefaults.buttonColors(containerColor = scheme.tertiaryContainer, contentColor = scheme.onTertiaryContainer),
            ) {
                Icon(Icons.Filled.SkipNext, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(6.dp))
                Text(skipLabel ?: "")
            }
        }

        // The one thing a locked screen answers: a button that lets go.
        AnimatedVisibility(
            visible = locked && unlockShown && !inPip,
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            // Top centre, where no control of the unlocked chrome sits, so a quick second tap
            // can't land on play or the seek bar as they come back.
            Box(Modifier.fillMaxSize().padding(top = 20.dp), contentAlignment = Alignment.TopCenter) {
                FilledTonalButton(
                    onClick = {
                        locked = false
                        unlockShown = false
                        controlsVisible = true
                        touched++
                    },
                ) {
                    Icon(Icons.Filled.Lock, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text(stringResource(R.string.player_tap_to_unlock))
                }
            }
        }

        AnimatedVisibility(
            visible = scrubbing && !inPip,
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            ScrubOverlay(
                start = start,
                trickplay = controller.trickplay,
                seconds = sliderState.value,
                dragStart = dragStart,
                duration = duration,
                screenWidth = maxWidth,
            )
        }

        AnimatedVisibility(
            visible = (controlsVisible || scrubbing) && !locked && !inPip && !sheetOpen,
            modifier = Modifier.align(Alignment.BottomCenter),
            enter = fadeIn(motion.fastEffectsSpec()),
            exit = fadeOut(motion.fastEffectsSpec()),
        ) {
            PlayerSeekBar(
                sliderState = sliderState,
                interactionSource = seekInteraction,
                scrubbing = scrubbing,
                playing = playing && !buffering,
                chapters = start.chapters.map { (it.startSeconds / duration).toFloat() }.filter { it in 0.01f..0.99f },
                onSeek = {
                    controller.seekTo(sliderState.value.toDouble())
                    touched++
                },
                modifier = Modifier.fillMaxWidth()
                    .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                    .padding(horizontal = SeekBarSide - 4.dp).padding(bottom = SeekBarBottom).height(SeekBarHeight),
            )
        }

        AnimatedVisibility(visible = sheetOpen, enter = fadeIn(motion.fastEffectsSpec()), exit = fadeOut(motion.fastEffectsSpec())) {
            Box(
                Modifier.fillMaxSize().background(Color.Black.copy(alpha = .5f))
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { sheet = null },
            )
        }
        AnimatedVisibility(
            visible = sheetOpen,
            modifier = Modifier.align(Alignment.CenterEnd),
            enter = slideInHorizontally(motion.defaultSpatialSpec()) { it } + fadeIn(),
            exit = slideOutHorizontally(motion.defaultSpatialSpec()) { it } + fadeOut(),
        ) {
            when (val open = sheet ?: lastSheet) {
                is Sheet.Tracks -> TrackSheet(
                    start = start,
                    serverSubtitle = controller.serverSubtitle,
                    serverAudio = controller.serverAudio,
                    initialTab = open.tab,
                    // A download plays the file it saved; there's no other quality to ask the server for.
                    withQuality = !offline,
                    onChoose = { choice ->
                        controller.choose(choice)
                        sheet = null
                    },
                    onClose = { sheet = null },
                )
                Sheet.Speed -> SpeedSheet(
                    speed = speed,
                    onSpeed = { picked ->
                        speed = picked
                        runCatching { controller.player.setPlaybackSpeed(picked) }
                    },
                    onClose = { sheet = null },
                )
                Sheet.Episodes -> EpisodesSheet(
                    start = start,
                    onPlay = { id ->
                        controller.playItem(id)
                        sheet = null
                    },
                    onClose = { sheet = null },
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ControlsLayer(
    start: PlaybackStart,
    playing: Boolean,
    buffering: Boolean,
    position: Double,
    duration: Double,
    speed: Float,
    onBack: () -> Unit,
    onPip: () -> Unit,
    onTogglePlay: () -> Unit,
    onSkip: (Double) -> Unit,
    onSpeed: () -> Unit,
    onLock: () -> Unit,
    onEpisodes: (() -> Unit)?,
    onAudioSubtitles: () -> Unit,
    onPrevious: (() -> Unit)?,
    onNext: (() -> Unit)?,
) {
    val item = start.item
    val code = if (item.seasonNumber != null && item.episodeNumber != null) seasonEpisode(item.seasonNumber, item.episodeNumber) else null
    val episode = item.episode?.name?.takeIf { it.isNotBlank() } ?: item.label?.title?.takeIf { it.isNotBlank() }
    // An episode leads with its own name, the code and show under it;
    // a movie with its name, the year under it. A download only kept its line ("S1 E1 · name"),
    // so that goes under the show's name.
    val title = if (code != null && episode != null) episode else item.title.name
    val subtitle = when {
        code != null && episode != null -> "$code · ${item.title.name}"
        code != null -> code
        episode != null -> episode
        else -> item.title.year?.toString()
    }

    Box(Modifier.fillMaxSize()) {
        // The top: back, what's playing, and picture in picture. Everything else sits along the bottom.
        Row(
            Modifier.align(Alignment.TopCenter).fillMaxWidth()
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MenuButton(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.common_back), onBack)
            Spacer(Modifier.width(8.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    title,
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.SemiBold, letterSpacing = (-.5).sp),
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (subtitle != null) {
                    Text(
                        subtitle,
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color.White.copy(alpha = .75f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            MenuButton(Icons.Outlined.PictureInPictureAlt, stringResource(R.string.player_pip), onPip)
        }

        // The middle: skip back, play or pause, skip ahead, and in a show the episodes either
        // side, all bare over the dimmed picture. Each takes the same width, so their centres
        // are even and play stays in the middle; the first or last episode dims the side it lacks.
        Row(
            Modifier.align(Alignment.Center).padding(top = TopChromeHeight, bottom = BottomChromeHeight),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val episodes = onPrevious != null || onNext != null
            if (episodes) ControlSlot {
                EpisodeStepButton(Icons.Filled.SkipPrevious, stringResource(R.string.player_previous_episode), onPrevious)
            }
            val back = skipSeconds(back = true)
            ControlSlot {
                SkipButton(back = true, seconds = back, description = stringResource(R.string.player_skip_back, back)) { onSkip(-back.toDouble()) }
            }
            ControlSlot { PlayPauseButton(playing = playing, buffering = buffering, onToggle = onTogglePlay) }
            val ahead = skipSeconds(back = false)
            ControlSlot {
                SkipButton(back = false, seconds = ahead, description = stringResource(R.string.player_skip_forward, ahead)) { onSkip(ahead.toDouble()) }
            }
            if (episodes) ControlSlot {
                EpisodeStepButton(Icons.Filled.SkipNext, stringResource(R.string.player_next_episode), onNext)
            }
        }

        // Over the seek bar: the time played, the chapter if the file has them, and the full length.
        Row(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                .padding(start = SeekBarSide, end = SeekBarSide, bottom = TimesRowBottom),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val numbers = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = "tnum")
            Text(formatTime(position.roundToInt()), style = numbers, color = Color.White, maxLines = 1)
            Text(
                chapterAt(start, position).orEmpty(),
                style = MaterialTheme.typography.bodyMedium,
                color = Color.White.copy(alpha = .75f),
                textAlign = TextAlign.Center,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(horizontal = 12.dp),
            )
            Text(formatTime(duration.roundToInt()), style = numbers, color = Color.White, maxLines = 1)
        }

        // Under the seek bar, named so they need no guessing: speed, lock, episodes, audio and subtitles.
        Row(
            Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Horizontal))
                .padding(start = SeekBarSide, end = SeekBarSide, bottom = ActionRowBottom)
                .height(ActionRowHeight),
            horizontalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ActionButton(Icons.Outlined.Speed, stringResource(R.string.player_speed_button, speedLabel(speed)), onSpeed)
            ActionButton(Icons.Outlined.Lock, stringResource(R.string.player_lock), onLock)
            onEpisodes?.let { ActionButton(Icons.Outlined.VideoLibrary, stringResource(R.string.player_episodes), it) }
            ActionButton(Icons.Outlined.ClosedCaption, stringResource(R.string.player_audio_subtitles), onAudioSubtitles)
        }
    }
}

private val MenuButtonSize = 52.dp

/** One of the top bar's buttons: back, or picture in picture. */
@Composable
private fun MenuButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    BareButton(label, size = MenuButtonSize, onClick = onClick) {
        Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(26.dp))
    }
}

/** One of the labelled actions under the seek bar: its icon and its name, white, with a pill-shaped ripple. */
@Composable
private fun ActionButton(icon: ImageVector, label: String, onClick: () -> Unit) {
    Row(
        Modifier.height(ActionRowHeight).clip(CircleShape)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(8.dp))
        Text(label, style = MaterialTheme.typography.labelLarge, color = Color.White, maxLines = 1)
    }
}

/** One place in the middle row, as wide as every other, with its control in the middle. */
@Composable
private fun ControlSlot(content: @Composable BoxScope.() -> Unit) {
    Box(Modifier.width(ControlSlot), contentAlignment = Alignment.Center, content = content)
}

/** The previous or next episode; dimmed and inert at the show's first or last. */
@Composable
private fun EpisodeStepButton(icon: ImageVector, label: String, onClick: (() -> Unit)?) {
    BareButton(label, size = 64.dp, enabled = onClick != null, onClick = { onClick?.invoke() }) {
        ShadowedIcon(icon, 30.dp, Modifier.graphicsLayer { alpha = if (onClick != null) 1f else .38f })
    }
}

/** A round button with nothing behind it but a ripple, named by [label] for TalkBack. */
@Composable
private fun BareButton(label: String, size: Dp, onClick: () -> Unit, enabled: Boolean = true, content: @Composable BoxScope.() -> Unit) {
    Box(
        Modifier.size(size).clip(CircleShape)
            .clickable(enabled = enabled, onClickLabel = null, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
        content = content,
    )
}

/** An icon with a soft shadow under it, so it reads over a bright frame without a circle behind it. */
@Composable
private fun ShadowedIcon(icon: ImageVector, size: Dp, modifier: Modifier = Modifier) {
    Box(modifier, contentAlignment = Alignment.Center) {
        Icon(icon, contentDescription = null, tint = Color.Black.copy(alpha = .6f), modifier = Modifier.size(size).offset(y = 2.dp).blur(10.dp))
        Icon(icon, contentDescription = null, tint = Color.White, modifier = Modifier.size(size))
    }
}

/** How far a skip moves, as the account set it in Settings. */
private fun skipSeconds(back: Boolean): Int =
    Account.me?.playback?.let { if (back) it.skipBackSeconds else it.skipForwardSeconds } ?: 10

/** Skips back or forward, bare, with how far in the middle of its arrow. */
@Composable
private fun SkipButton(back: Boolean, seconds: Int, description: String, onClick: () -> Unit) {
    BareButton(description, size = 72.dp, onClick = onClick) {
        SkipGlyph(back, seconds, Modifier.size(40.dp))
    }
}

/**
 * The round arrow with the step's seconds inside, drawn for any step, so the
 * two skips always match (Material's icons only come in 5, 10, and 30).
 */
@Composable
private fun SkipGlyph(back: Boolean, seconds: Int, modifier: Modifier = Modifier) {
    Box(contentAlignment = Alignment.Center) {
        ShadowedIcon(Icons.Filled.Replay, 40.dp, modifier.graphicsLayer { scaleX = if (back) 1f else -1f })
        Text(
            seconds.toString(),
            color = Color.White,
            fontSize = 11.sp,
            lineHeight = 11.sp,
            fontWeight = FontWeight.Bold,
            // The ring's centre is below the icon's, and the arrowhead reaches into
            // it from above, so the number sits low, as in Material's replay_10.
            modifier = Modifier.padding(top = 7.dp),
        )
    }
}

/** The quality picked: the file's own, or the height of the encode. */
private fun qualityLabel(start: PlaybackStart): String =
    start.qualities.firstOrNull { it.id == start.quality }?.let { "${it.height}p" } ?: AppText.get(R.string.player_original)


/** Play or pause, bare like the skips beside it and bigger to lead without a circle; the loading shape while it buffers. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun PlayPauseButton(playing: Boolean, buffering: Boolean, onToggle: () -> Unit) {
    BareButton(stringResource(if (playing) R.string.player_pause else R.string.player_play), size = 96.dp, onClick = onToggle) {
        if (buffering) {
            LoadingIndicator(color = Color.White, modifier = Modifier.size(48.dp))
        } else {
            ShadowedIcon(if (playing) Icons.Filled.Pause else Icons.Filled.PlayArrow, 48.dp)
        }
    }
}

/**
 * A tap toggles the chrome, a double tap skips, a hold plays at 2x, a drag sets the level, and a
 * pinch fills the screen. A pinch never counts as any of the others.
 */
private enum class TouchMode { Pending, Level, Seek, Hold, Ignored }

/** Where the system takes its own swipes, as px from each side: the back gesture, the shade, home. */
private data class GestureEdges(val left: Float, val top: Float, val right: Float, val bottom: Float)

/** At least 24 dp at the sides and 48 dp at the top and bottom, or the system's own gesture insets when wider. */
@Composable
private fun systemGestureEdges(): GestureEdges {
    val density = LocalDensity.current
    val insets = WindowInsets.systemGestures
    val direction = androidx.compose.ui.platform.LocalLayoutDirection.current
    return with(density) {
        GestureEdges(
            left = maxOf(insets.getLeft(this, direction).toFloat(), 24.dp.toPx()),
            top = maxOf(insets.getTop(this).toFloat(), 48.dp.toPx()),
            right = maxOf(insets.getRight(this, direction).toFloat(), 24.dp.toPx()),
            bottom = maxOf(insets.getBottom(this).toFloat(), 48.dp.toPx()),
        )
    }
}

/** A sideways swipe's seek: where it started and where it lands if the finger lifts now, in seconds. */
private data class SwipeSeek(val from: Double, val to: Double)

private suspend fun PointerInputScope.playerGestures(
    onTap: () -> Unit,
    onSkip: (left: Boolean) -> Unit,
    onHoldStart: () -> Unit,
    onHoldEnd: () -> Unit,
    onLevelStart: (left: Boolean) -> Unit,
    onLevelDrag: (dy: Float, height: Float) -> Unit,
    onLevelEnd: () -> Unit,
    onSeekStart: () -> Unit,
    onSeekDrag: (dxDp: Float) -> Unit,
    onSeekEnd: (lifted: Boolean) -> Unit,
    onPinch: (out: Boolean) -> Unit,
    edges: GestureEdges,
) {
    val slop = viewConfiguration.touchSlop
    val holdMillis = viewConfiguration.longPressTimeoutMillis
    val doubleTapMillis = viewConfiguration.doubleTapTimeoutMillis
    var lastSkipAt = 0L

    awaitEachGesture {
        val down = awaitFirstDown()
        val origin = down.position
        val left = origin.x < size.width / 2f
        // A touch where the system takes its own swipes only taps.
        val inEdge = origin.x < edges.left || origin.x > size.width - edges.right ||
            origin.y < edges.top || origin.y > size.height - edges.bottom
        var mode = TouchMode.Pending
        var cancelled = false
        var released = false
        var releasedAt = down.uptimeMillis
        var releasedOffset = origin
        var lastUptime = down.uptimeMillis
        var pinched = false
        var pinchFrom = 0f
        var pinchDecided = false

        while (!released && !cancelled) {
            // While the finger is still deciding, wait only as long as the hold needs.
            val wait = if (mode == TouchMode.Pending) (down.uptimeMillis + holdMillis - lastUptime).coerceAtLeast(0L) else Long.MAX_VALUE
            val event = withTimeoutOrNull(wait) { awaitPointerEvent() }
            if (event == null) {
                // The finger may have lifted just as the hold began: then it was a tap after all.
                val latest = currentEvent.changes.firstOrNull { it.id == down.id }
                if (latest != null && !latest.pressed) {
                    released = true
                    releasedAt = latest.uptimeMillis
                    releasedOffset = latest.position
                    break
                }
                mode = TouchMode.Hold
                onHoldStart()
                continue
            }

            // Two fingers are a pinch: it takes over from whatever the first one was doing.
            val pressed = event.changes.filter { it.pressed }
            if (pressed.size >= 2) {
                if (!pinched) {
                    pinched = true
                    when (mode) {
                        TouchMode.Hold -> onHoldEnd()
                        TouchMode.Level -> onLevelEnd()
                        // The pinch takes over; the seek stops where it was, without landing.
                        TouchMode.Seek -> onSeekEnd(false)
                        else -> Unit
                    }
                    mode = TouchMode.Ignored
                    pinchFrom = (pressed[0].position - pressed[1].position).getDistance()
                } else if (!pinchDecided && pinchFrom > 0f) {
                    val span = (pressed[0].position - pressed[1].position).getDistance()
                    val spread = span / pinchFrom
                    when {
                        spread > 1.15f -> {
                            pinchDecided = true
                            onPinch(true)
                        }
                        spread < .87f -> {
                            pinchDecided = true
                            onPinch(false)
                        }
                    }
                }
            }

            val change = event.changes.firstOrNull { it.id == down.id } ?: break
            lastUptime = change.uptimeMillis
            if (!change.pressed) {
                released = true
                releasedAt = change.uptimeMillis
                releasedOffset = change.position
                break
            }
            if (change.isConsumed) {
                cancelled = true
                break
            }
            val dx = change.position.x - origin.x
            val dy = change.position.y - origin.y
            when (mode) {
                // Which swipe it is goes by the way the finger first moves: up or down sets the
                // brightness on the left half and the volume on the right, sideways seeks.
                TouchMode.Pending -> when {
                    inEdge && (abs(dy) > slop || abs(dx) > slop) -> mode = TouchMode.Ignored
                    abs(dy) > slop && abs(dy) >= abs(dx) -> {
                        mode = TouchMode.Level
                        change.consume()
                        onLevelStart(left)
                        onLevelDrag(dy, size.height.toFloat())
                    }
                    abs(dx) > slop -> {
                        mode = TouchMode.Seek
                        change.consume()
                        onSeekStart()
                        onSeekDrag(dx.toDp().value)
                    }
                }
                TouchMode.Level -> {
                    change.consume()
                    onLevelDrag(dy, size.height.toFloat())
                }
                TouchMode.Seek -> {
                    change.consume()
                    onSeekDrag(dx.toDp().value)
                }
                else -> Unit
            }
        }

        when (mode) {
            TouchMode.Hold -> onHoldEnd()
            TouchMode.Level -> onLevelEnd()
            // A seek lands only where a finger lifted.
            TouchMode.Seek -> onSeekEnd(released)
            else -> Unit
        }
        if (cancelled || mode != TouchMode.Pending || !released) return@awaitEachGesture
        if (abs(releasedOffset.x - origin.x) > slop || abs(releasedOffset.y - origin.y) > slop) return@awaitEachGesture

        // A tap. A second one straight after it is a skip, and the taps keep on counting.
        if (releasedAt - lastSkipAt <= doubleTapMillis) {
            onSkip(left)
            lastSkipAt = releasedAt
            return@awaitEachGesture
        }
        val second = withTimeoutOrNull(doubleTapMillis) { awaitFirstDown(requireUnconsumed = false) }
        if (second == null) {
            onTap()
            return@awaitEachGesture
        }
        onSkip(left)
        lastSkipAt = awaitUp(second.id, doubleTapMillis) ?: second.uptimeMillis
    }
}

/** While locked, a single tap (and nothing else) wakes the unlock button. */
private suspend fun PointerInputScope.lockedGestures(onTap: () -> Unit) {
    val slop = viewConfiguration.touchSlop
    awaitEachGesture {
        val down = awaitFirstDown()
        val origin = down.position
        val edge = 32.dp.toPx()
        if (origin.y < edge || origin.y > size.height - edge) return@awaitEachGesture
        var up: Offset? = null
        var cancelled = false
        while (up == null && !cancelled) {
            val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
            if (change.isConsumed) {
                cancelled = true
            } else if (!change.pressed) {
                up = change.position
            }
        }
        val end = up
        if (!cancelled && end != null && (end - origin).getDistance() <= slop) onTap()
    }
}

private suspend fun AwaitPointerEventScope.awaitUp(id: PointerId, timeoutMillis: Long): Long? =
    withTimeoutOrNull(timeoutMillis) {
        var up: Long? = null
        while (up == null) {
            val change = awaitPointerEvent().changes.firstOrNull { it.id == id } ?: break
            if (!change.pressed) up = change.uptimeMillis
        }
        up
    }

/** Where the skip went: a half moon on that side with the icon and how far it adds up to. */
@Composable
private fun SkipSideFeedback(feedback: SkipFeedback) {
    val left = feedback.left
    val side = if (left) Alignment.CenterStart else Alignment.CenterEnd
    // Each tap sends a wave across the three chevrons, outward from the middle of the picture.
    val wave = remember { Animatable(0f) }
    LaunchedEffect(feedback) {
        wave.snapTo(0f)
        wave.animateTo(1f, tween(durationMillis = 650, easing = LinearEasing))
    }
    Box(Modifier.fillMaxSize()) {
        Box(
            Modifier.align(side).fillMaxHeight().fillMaxWidth(SkipWashWidth)
                .clip(SideWashShape(left))
                .background(Color.White.copy(alpha = .12f)),
        )
        Column(
            Modifier.align(side).fillMaxWidth(SkipWashWidth),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy((-6).dp)) {
                repeat(3) { index ->
                    // The chevron nearest the middle lights first.
                    val order = if (left) 2 - index else index
                    Icon(
                        Icons.Filled.PlayArrow,
                        contentDescription = null,
                        tint = Color.White,
                        modifier = Modifier.size(28.dp).graphicsLayer {
                            scaleX = if (left) -1f else 1f
                            val t = wave.value * 3f - order
                            alpha = .35f + .65f * (1f - abs(t - .5f) * 2f).coerceIn(0f, 1f)
                        },
                    )
                }
            }
            Spacer(Modifier.height(6.dp))
            Text(
                stringResource(R.string.player_skip_seconds, feedback.seconds),
                style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"),
                color = Color.White,
            )
        }
    }
}

/** How much of the picture's width the double-tap wash covers, from its side. */
private const val SkipWashWidth = .36f

/**
 * The double-tap wash: its side of the picture, its inner edge the curve of a tall
 * ellipse that reaches past the top and bottom, so it bows gently instead of
 * ending in a circle.
 */
private class SideWashShape(private val left: Boolean) : Shape {
    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline {
        val reach = size.height * .3f
        val oval = if (left) {
            Rect(-size.width, -reach, size.width, size.height + reach)
        } else {
            Rect(0f, -reach, size.width * 2f, size.height + reach)
        }
        val lens = Path().apply { addOval(oval) }
        val bounds = Path().apply { addRect(Rect(0f, 0f, size.width, size.height)) }
        return Outline.Generic(Path.combine(PathOperation.Intersect, lens, bounds))
    }
}

/**
 * A brightness or volume, on the side the swipe started: how much as a
 * number, as a thin bar filling up in the accent, and which one.
 */
@Composable
private fun LevelGauge(level: LevelFeedback) {
    val left = level.left
    val value = level.value.coerceIn(0f, 1f)
    val percent = remember(AppLocale) { java.text.NumberFormat.getPercentInstance(AppLocale) }
    val style = MaterialTheme.typography.labelLarge
    Box(Modifier.fillMaxSize()) {
        Column(
            Modifier.align(if (left) Alignment.CenterStart else Alignment.CenterEnd)
                .padding(horizontal = 32.dp)
                .background(Color.Black.copy(alpha = .6f), RoundedCornerShape(16.dp))
                .padding(horizontal = 12.dp, vertical = 14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            // As wide as the fullest level, so the box and its bar hold still.
            Box(contentAlignment = Alignment.Center) {
                Text(percent.format(1), style = style, color = Color.Transparent)
                Text(percent.format(value), style = style, color = Color.White)
            }
            Spacer(Modifier.height(10.dp))
            Box(
                Modifier.width(6.dp).height(120.dp).clip(CircleShape).background(Color.White.copy(alpha = .25f)),
                contentAlignment = Alignment.BottomCenter,
            ) {
                Box(Modifier.fillMaxWidth().fillMaxHeight(value).background(MaterialTheme.colorScheme.primary))
            }
            Spacer(Modifier.height(10.dp))
            Icon(
                when {
                    left -> Icons.Outlined.LightMode
                    value <= 0f -> Icons.AutoMirrored.Filled.VolumeOff
                    else -> Icons.AutoMirrored.Filled.VolumeUp
                },
                contentDescription = stringResource(if (left) R.string.player_brightness else R.string.player_volume),
                modifier = Modifier.size(20.dp),
                tint = Color.White,
            )
        }
    }
}

/** Where a sideways swipe lands: its trickplay frame, how far it moves, and the time it lands at. */
@Composable
private fun SeekNote(itemId: String, trickplay: TrickplayImages?, seek: SwipeSeek, duration: Double, modifier: Modifier = Modifier) {
    val delta = (seek.to - seek.from).roundToInt()
    val numbers = MaterialTheme.typography.headlineSmall.copy(fontWeight = FontWeight.SemiBold, fontFeatureSettings = "tnum")
    val small = MaterialTheme.typography.bodyMedium.copy(fontFeatureSettings = "tnum")
    Column(
        modifier.background(Color.Black.copy(alpha = .6f), RoundedCornerShape(12.dp)).padding(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        if (trickplay != null) {
            TrickplayFrame(
                itemId,
                trickplay,
                seek.to,
                Modifier.width(200.dp).aspectRatio(trickplay.width.toFloat() / trickplay.height).clip(RoundedCornerShape(6.dp)),
            )
            Spacer(Modifier.height(8.dp))
        }
        Text(deltaText(delta), style = numbers, color = Color.White)
        Text(
            formatTime(seek.to.roundToInt()) + " / " + formatTime(duration.roundToInt()),
            style = small,
            color = Color.White.copy(alpha = .75f),
        )
    }
}

/** A short note at the top while something changes by gesture, like the picture filling the screen. */
@Composable
private fun NotePill(icon: ImageVector, label: String) {
    Row(
        Modifier.height(36.dp).background(Color.Black.copy(alpha = .6f), RoundedCornerShape(50)).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Icon(icon, contentDescription = null, modifier = Modifier.size(20.dp), tint = Color.White)
        Text(label, style = MaterialTheme.typography.titleSmall, color = Color.White)
    }
}

@Composable
private fun HoldPill() {
    Row(
        Modifier.height(36.dp).background(Color.Black.copy(alpha = .6f), RoundedCornerShape(50)).padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("2×", style = MaterialTheme.typography.titleSmall, color = Color.White)
        Icon(Icons.Filled.FastForward, contentDescription = null, modifier = Modifier.size(20.dp), tint = Color.White)
    }
}

/** The activity behind a theme-wrapped context, for the window's brightness. */
private fun Context.activityOrNull(): Activity? {
    var cursor: Context = this
    while (cursor is ContextWrapper) {
        if (cursor is Activity) return cursor
        cursor = cursor.baseContext
    }
    return null
}

/** The system's own output switcher when it has one, else the cast settings screen. Never throws. */

/**
 * The seek bar. The played part waves while the video plays, like the system's own media controls,
 * and lies flat and thickens while a finger holds it.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PlayerSeekBar(
    sliderState: SliderState,
    interactionSource: MutableInteractionSource,
    scrubbing: Boolean,
    playing: Boolean,
    chapters: List<Float>,
    onSeek: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val motion = MaterialTheme.motionScheme
    val stroke by animateDpAsState(if (scrubbing) 10.dp else 5.dp, motion.defaultSpatialSpec(), label = "stroke")
    val amplitude by animateDpAsState(if (playing && !scrubbing) 3.dp else 0.dp, motion.slowSpatialSpec(), label = "amplitude")
    val thumbHeight by animateDpAsState(if (scrubbing) 40.dp else 24.dp, motion.defaultSpatialSpec(), label = "thumbHeight")
    val phase by rememberInfiniteTransition(label = "wave").animateFloat(
        initialValue = 0f,
        targetValue = (2 * PI).toFloat(),
        animationSpec = infiniteRepeatable(tween(1600, easing = LinearEasing)),
        label = "phase",
    )
    val active = scheme.primary
    val inactive = Color.White.copy(alpha = .3f)
    val colors = SliderDefaults.colors(thumbColor = active, activeTrackColor = active, inactiveTrackColor = inactive)
    Slider(
        state = sliderState,
        onValueChange = { sliderState.value = it },
        onValueChangeFinished = onSeek,
        modifier = modifier,
        colors = colors,
        interactionSource = interactionSource,
        thumb = {
            SliderDefaults.Thumb(interactionSource = interactionSource, colors = colors, thumbSize = DpSize(4.dp, thumbHeight))
        },
        track = { state ->
            val fraction = state.coercedValueAsFraction
            Canvas(Modifier.fillMaxWidth().height(24.dp)) {
                val y = size.height / 2f
                val width = stroke.toPx()
                val gap = 6.dp.toPx() + width / 2f
                val x = size.width * fraction
                if (x + gap < size.width) {
                    drawLine(inactive, Offset(x + gap, y), Offset(size.width, y), width, StrokeCap.Round)
                }
                val end = x - gap
                if (end > 0f) {
                    val amp = amplitude.toPx()
                    if (amp < .5f) {
                        drawLine(active, Offset(0f, y), Offset(end, y), width, StrokeCap.Round)
                    } else {
                        val wavelength = 28.dp.toPx()
                        val path = Path()
                        var px = 0f
                        path.moveTo(0f, y + amp * sin(phase))
                        while (px < end) {
                            px = (px + 2f).coerceAtMost(end)
                            path.lineTo(px, y + amp * sin(px / wavelength * 2f * PI.toFloat() - phase))
                        }
                        drawPath(path, active, style = Stroke(width = width, cap = StrokeCap.Round))
                    }
                }
                chapters.forEach { at ->
                    val cx = size.width * at
                    if (abs(cx - x) > gap) drawCircle(Color.Black.copy(alpha = .6f), width / 3f, Offset(cx, y))
                }
            }
        },
    )
}

@Composable
private fun ScrubOverlay(
    start: PlaybackStart,
    trickplay: TrickplayImages?,
    seconds: Float,
    dragStart: Float,
    duration: Float,
    screenWidth: Dp,
) {
    val delta = (seconds - dragStart).roundToInt()
    val ratio = trickplay?.let { it.width.toFloat() / it.height } ?: (16f / 9f)

    BoxWithConstraints(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .55f)))
        // Centred above the seek bar, as big as the space allows: about half the width, and short
        // enough that the still, the time and the chapter clear the bar (its top is ~92 dp up).
        val above = 24.dp
        val below = 104.dp
        val caption = 72.dp
        val fitHeight = (maxHeight - above - below - caption).coerceAtLeast(96.dp) * ratio
        val cardWidth = minOf(maxWidth * .46f, fitHeight, screenWidth)
        Column(
            Modifier.fillMaxSize().padding(top = above, bottom = below),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Box(
                Modifier.width(cardWidth).aspectRatio(ratio)
                    .clip(RoundedCornerShape(20.dp))
                    .border(2.dp, Color.White.copy(alpha = .9f), RoundedCornerShape(20.dp)),
            ) {
                if (trickplay != null) {
                    TrickplayFrame(start.item.id, trickplay, seconds.toDouble(), Modifier.fillMaxSize())
                } else {
                    ArtImage(start.item.episode?.still ?: start.item.title.images.backdrop, Modifier.fillMaxSize())
                }
            }
            Spacer(Modifier.height(10.dp))
            Row(verticalAlignment = Alignment.Bottom) {
                Text(
                    formatTime(seconds.roundToInt()),
                    style = MaterialTheme.typography.displaySmall.copy(
                        fontFamily = Display,
                        fontWeight = FontWeight.Bold,
                        fontSize = 30.sp,
                        lineHeight = 36.sp,
                        fontFeatureSettings = "tnum",
                    ),
                    color = Color.White,
                )
                Spacer(Modifier.width(10.dp))
                Text(
                    deltaText(delta),
                    style = MaterialTheme.typography.titleSmall.copy(fontFeatureSettings = "tnum"),
                    color = Color.White.copy(alpha = .75f),
                    modifier = Modifier.padding(bottom = 4.dp),
                )
            }
            chapterAt(start, seconds.toDouble())?.let {
                Text(it, style = MaterialTheme.typography.bodyMedium, color = Color.White.copy(alpha = .75f), maxLines = 1)
            }
        }
        Text(
            "-${formatTime((duration - seconds).roundToInt())}",
            style = MaterialTheme.typography.bodySmall,
            color = Color.White.copy(alpha = .7f),
            modifier = Modifier.align(Alignment.BottomEnd).padding(end = 24.dp, bottom = 38.dp),
        )
    }
}

/** One thumbnail cut from the server's trickplay tiles. Tiles are kept once loaded. */
@Composable
private fun TrickplayFrame(itemId: String, images: TrickplayImages, seconds: Double, modifier: Modifier) {
    val context = LocalContext.current
    val perTile = images.columns * images.rows
    val n = (seconds / images.intervalSeconds).toInt().coerceIn(0, images.count - 1)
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
            // The stills are small; drawn this big they need the smooth filter, not the blocky one.
            filterQuality = FilterQuality.High,
        )
    }
}

private data class SheetRow(val label: String, val detail: String?, val selected: Boolean, val serverPick: Boolean, val choice: TrackChoice)

/** The sheet that slides in from the right. Tracks, speed and episodes all share its frame. */
@Composable
private fun SideSheet(title: String, onClose: () -> Unit, content: @Composable ColumnScope.() -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Column(
        Modifier.fillMaxHeight().width(340.dp)
            .background(scheme.surfaceContainerLow, RoundedCornerShape(topStart = 28.dp, bottomStart = 28.dp))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {}
            .padding(horizontal = 20.dp, vertical = 12.dp),
    ) {
        // The title takes what the close button leaves and wraps, hyphenated, when it runs long.
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(title, style = MaterialTheme.typography.titleLarge.forNames(), modifier = Modifier.weight(1f))
            IconButton(onClick = onClose) { Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.common_close)) }
        }
        content()
    }
}

/** Subtitles and audio as the server offers them. A pick asks the server again from here. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TrackSheet(
    start: PlaybackStart,
    serverSubtitle: String?,
    serverAudio: Int?,
    initialTab: Int,
    withQuality: Boolean,
    onChoose: (TrackChoice) -> Unit,
    onClose: () -> Unit,
) {
    var tab by remember(initialTab) { mutableIntStateOf(initialTab) }
    val tabs = listOfNotNull(
        stringResource(R.string.player_subtitles),
        stringResource(R.string.player_audio),
        if (withQuality) stringResource(R.string.player_quality) else null,
    )
    val current = TrackChoice(
        audio = start.audio?.index,
        subtitleId = start.subtitle?.id,
        subtitlesOff = start.subtitle == null,
        quality = start.quality,
    )

    val rows = when (tab) {
        0 -> listOf(SheetRow(stringResource(R.string.player_off), stringResource(R.string.player_no_subtitles), start.subtitle == null, serverSubtitle == null, current.copy(subtitleId = null, subtitlesOff = true))) +
            start.subtitleTracks.map { t ->
                SheetRow(
                    t.label,
                    listOfNotNull(t.format, if (t.forced) stringResource(R.string.player_forced) else null).joinToString(" · ").ifEmpty { null },
                    start.subtitle?.id == t.id,
                    serverSubtitle == t.id,
                    current.copy(subtitleId = t.id, subtitlesOff = false),
                )
            }
        1 -> start.audioTracks.map { t ->
            SheetRow(t.label, t.language, start.audio?.index == t.index, serverAudio == t.index, current.copy(audio = t.index))
        }
        else -> qualityRows(start, current)
    }

    SideSheet(stringResource(R.string.player_audio_subtitles), onClose) {
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(ButtonGroupDefaults.ConnectedSpaceBetween)) {
            tabs.forEachIndexed { index, label ->
                ToggleButton(
                    checked = tab == index,
                    onCheckedChange = { tab = index },
                    shapes = when (index) {
                        0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                        tabs.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                        else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                    },
                    contentPadding = PaddingValues(horizontal = 8.dp),
                    modifier = Modifier.weight(1f),
                ) { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
            }
        }
        Spacer(Modifier.height(8.dp))
        ChoiceRows(rows, onChoose)
    }
}

/** The file as it is, or one of the encodes the server offers for a slow connection. */
@Composable
private fun qualityRows(start: PlaybackStart, current: TrackChoice): List<SheetRow> {
    val video = start.item.probe?.video
    val fileAsIs = stringResource(R.string.player_file_as_is)
    val original = listOfNotNull(
        video?.resolution?.let { if (it == "2160p") "4K" else it },
        video?.dynamicRange?.takeIf { it != "SDR" },
        video?.format,
    ).joinToString(" · ").ifEmpty { fileAsIs }
    return listOf(SheetRow(stringResource(R.string.player_original), original, start.quality == "original", false, current.copy(quality = "original"))) +
        start.qualities.map { q ->
            SheetRow("${q.height}p", "%.0f Mbps".format(q.bitrate / 1_000_000.0), start.quality == q.id, false, current.copy(quality = q.id))
        }
}

/** One radio row per choice; picking the one that's on does nothing. */
@Composable
private fun ColumnScope.ChoiceRows(rows: List<SheetRow>, onChoose: (TrackChoice) -> Unit) {
    val scheme = MaterialTheme.colorScheme
    Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
        rows.forEach { row ->
            Row(
                Modifier.fillMaxWidth()
                    .clickable { if (!row.selected) onChoose(row.choice) }
                    .padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = row.selected, onClick = null)
                Spacer(Modifier.width(8.dp))
                // The sheet scrolls, so a long track name wraps rather than losing its end.
                Column(Modifier.weight(1f)) {
                    Text(row.label, style = MaterialTheme.typography.bodyMedium)
                    row.detail?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = scheme.onSurfaceVariant)
                    }
                }
                if (row.serverPick) {
                    Box(Modifier.background(scheme.secondaryContainer, RoundedCornerShape(6.dp)).padding(horizontal = 8.dp, vertical = 2.dp)) {
                        Text(stringResource(R.string.player_default), style = MaterialTheme.typography.labelSmall, color = scheme.onSecondaryContainer)
                    }
                }
            }
        }
    }
}

/** Speed as a dial: the big number, a fine slider, and the usual presets in one button group. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class, ExperimentalMaterial3Api::class)
@Composable
private fun SpeedSheet(speed: Float, onSpeed: (Float) -> Unit, onClose: () -> Unit) {
    var current by remember { mutableFloatStateOf(speed) }
    val sliderState = rememberSliderState(value = speed, steps = 34, trackRange = MIN_SPEED..MAX_SPEED)

    SideSheet(stringResource(R.string.player_speed), onClose) {
        Spacer(Modifier.height(16.dp))
        Text(speedLabel(current), style = MaterialTheme.typography.displaySmall)
        Spacer(Modifier.height(8.dp))
        Slider(
            state = sliderState,
            onValueChange = { value ->
                // The steps are 0.05 apart; land on them exactly so the label never reads 1.2500001.
                val snapped = (value * 20f).roundToInt() / 20f
                sliderState.value = snapped
                if (snapped != current) {
                    current = snapped
                    onSpeed(snapped)
                }
            },
            modifier = Modifier.fillMaxWidth(),
            // 34 steps make a row of dots; the presets below already mark the usual speeds.
            track = { state -> SliderDefaults.Track(sliderState = state, drawTick = { _, _ -> }) },
        )
        Spacer(Modifier.height(16.dp))
        // One row of six when "0.75×" fits a sixth of the sheet; with a large font, two rows of three.
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val gap = ButtonGroupDefaults.ConnectedSpaceBetween
            val padding = 4.dp
            val measurer = androidx.compose.ui.text.rememberTextMeasurer()
            val labelStyle = MaterialTheme.typography.labelLarge
            val density = LocalDensity.current
            val widest = remember(labelStyle, density) {
                with(density) { SPEED_PRESETS.maxOf { measurer.measure(speedLabel(it), labelStyle, softWrap = false).size.width }.toDp() }
            }
            val perRow = if (widest + padding * 2 <= (maxWidth - gap * (SPEED_PRESETS.size - 1)) / SPEED_PRESETS.size) SPEED_PRESETS.size else 3
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SPEED_PRESETS.chunked(perRow).forEach { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                        row.forEachIndexed { index, preset ->
                            ToggleButton(
                                checked = abs(current - preset) < .001f,
                                onCheckedChange = { checked ->
                                    if (checked) {
                                        current = preset
                                        sliderState.value = preset
                                        onSpeed(preset)
                                    }
                                },
                                shapes = when (index) {
                                    0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                                    row.lastIndex -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                                    else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
                                },
                                contentPadding = PaddingValues(horizontal = padding),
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
}

private data class SeasonPick(val number: Int, val label: String)

/** The show's episodes, a season at a time, with the one playing in reach. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun EpisodesSheet(start: PlaybackStart, onPlay: (String) -> Unit, onClose: () -> Unit) {
    val scheme = MaterialTheme.colorScheme
    val titleId = start.item.title.id
    var attempt by remember { mutableIntStateOf(0) }
    val loaded by load(titleId to attempt) { Api.title(titleId) }
    val result = loaded

    SideSheet(stringResource(R.string.player_episodes), onClose) {
        Spacer(Modifier.height(6.dp))
        when {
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
                Button(onClick = { attempt++ }) { Text(stringResource(R.string.common_try_again)) }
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

    // One season has nothing to pick, so it's named instead of offered as a chip.
    if (seasons.size == 1) {
        Text(season.label, style = MaterialTheme.typography.labelLarge, color = scheme.onSurfaceVariant)
    } else {
        LazyRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(seasons, key = { it.number }) { choice ->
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
            Button(onClick = { episodeAttempt++ }) { Text(stringResource(R.string.common_try_again)) }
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
    val minutes = episode.episode?.runtimeMinutes ?: episode.durationSeconds?.div(60)?.toInt()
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
