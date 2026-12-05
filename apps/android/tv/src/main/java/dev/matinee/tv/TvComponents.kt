package dev.matinee.tv

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusGroup
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.focusRestorer
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.DialogWindowProvider
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.Card
import androidx.tv.material3.CardBorder
import androidx.tv.material3.CardDefaults
import androidx.tv.material3.CardScale
import androidx.tv.material3.ClickableSurfaceBorder
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.ClickableSurfaceScale
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.FilterChipDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.OutlinedButton
import androidx.tv.material3.Surface
import androidx.tv.material3.SurfaceDefaults
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import dev.matinee.core.AppText
import dev.matinee.core.ArtImage
import dev.matinee.core.Artwork
import dev.matinee.core.Brand
import dev.matinee.core.Display
import dev.matinee.core.MatineePalette
import dev.matinee.core.MatineeWordmark
import dev.matinee.core.Probe
import dev.matinee.core.Server
import dev.matinee.core.dynamicRanges
import dev.matinee.core.isoLanguageName
import dev.matinee.core.oneDecimal
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import dev.matinee.core.R as CoreR

/*
 * The pieces every TV screen is built from, so the screens look like one
 * app from the sofa: overscan-safe spacing, focus that scales and rings
 * what it lands on, and states (loading, error, empty) that always leave
 * something to press.
 */

// ---- Spacing: TV overscan and rhythm ----

/** The page's side margin, inside the overscan area of most TVs. Rows scroll under it, cards start at it. */
val TvHorizontalPadding = 28.dp

/** The page's top and bottom margin. */
val TvVerticalPadding = 18.dp

/** Between cards in a row. */
val TvRowSpacing = 14.dp

/** Between rows and sections. */
val TvSectionSpacing = 16.dp

/** Posters, stills, and backdrops. */
val TvCardShape: Shape = RoundedCornerShape(8.dp)

/** Pills: badges, chips, the toast. */
val TvPillShape: Shape = RoundedCornerShape(50)

/** A button with an icon, a little tighter than TV Material's, to match the type scale. It keeps TV Material's 40 dp minimum height. */
val TvButtonWithIconPadding = PaddingValues(start = 12.dp, top = 8.dp, end = 16.dp, bottom = 8.dp)

/** A button's icon beside [TvButtonWithIconPadding]. */
val TvButtonIconSize = 18.dp

// ---- Pages: whether one shows, and where focus goes back to ----

/**
 * True on the page that shows. The shell keeps a page that something
 * covers composed, so its focus and scroll are still there when you come
 * back to it. Gate a [androidx.activity.compose.BackHandler], a timer, or
 * playback on it, so a covered page doesn't take Back or keep playing.
 */
val LocalTvPageActive = compositionLocalOf { true }

/**
 * The element that last had focus on one page. The shell gives each page
 * one and sends focus back to it when the page shows again, or when focus
 * comes back from the navigation drawer.
 */
@Stable
class TvFocusMemory {
    internal var last: FocusRequester? = null

    /** Focuses the remembered element; false when there's none, or it has left the screen. */
    fun restore(): Boolean = last?.let { runCatching { it.requestFocus() }.getOrDefault(false) } ?: false
}

val LocalTvFocusMemory = staticCompositionLocalOf<TvFocusMemory?> { null }

/**
 * Remembers this element when it takes focus, so Back to its page, or Right
 * from the drawer, lands on it again. Put it before the element's own focus
 * target (a Card's or Button's modifier). The cards here already do.
 */
@Composable
fun Modifier.tvFocusMemory(): Modifier {
    val memory = LocalTvFocusMemory.current ?: return this
    val requester = remember { FocusRequester() }
    return focusRequester(requester).onFocusChanged { if (it.isFocused) memory.last = requester }
}

/**
 * For a row of cards: focus coming in from above or below lands on the card
 * it last left from, or on [first] (put it on the row's first card) the first
 * time, rather than on whichever card sits under the element it came from.
 */
fun Modifier.tvRowFocusEntry(first: FocusRequester): Modifier = focusRestorer(first).focusGroup()

/** Runs [action] when the remote's Play or Play/Pause key is pressed while this element has focus. */
fun Modifier.onPlayKey(action: () -> Unit): Modifier = onKeyEvent { event ->
    if (event.key != Key.MediaPlay && event.key != Key.MediaPlayPause) return@onKeyEvent false
    if (event.type == KeyEventType.KeyDown) action()
    true
}

private fun Modifier.cardFocus(onFocused: (() -> Unit)?, onPlayKey: (() -> Unit)?): Modifier =
    (if (onFocused != null) onFocusChanged { if (it.isFocused) onFocused() } else this)
        .let { if (onPlayKey != null) it.onPlayKey(onPlayKey) else it }

// ---- Focus look ----

/** A card's focus ring: [focusedWidth] of near-white, nothing at rest. */
@Composable
fun TvCardBorder(focusedWidth: Dp = 2.dp, shape: Shape = TvCardShape): CardBorder =
    CardDefaults.border(focusedBorder = Border(BorderStroke(focusedWidth, MaterialTheme.colorScheme.border), shape = shape))

/** How much a card grows under focus. */
fun TvCardScale(focused: Float = 1.04f): CardScale = CardDefaults.scale(focusedScale = focused)

/** [TvCardBorder] for a clickable Surface. */
@Composable
fun TvSurfaceBorder(focusedWidth: Dp = 2.dp, shape: Shape = TvCardShape): ClickableSurfaceBorder =
    ClickableSurfaceDefaults.border(focusedBorder = Border(BorderStroke(focusedWidth, MaterialTheme.colorScheme.border), shape = shape))

/** [TvCardScale] for a clickable Surface. */
fun TvSurfaceScale(focused: Float = 1.04f): ClickableSurfaceScale = ClickableSurfaceDefaults.scale(focusedScale = focused)

/** Borderless filter chips: soft filled pills at rest, crisp solid white under focus. */
@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun TvChipBorder() = FilterChipDefaults.border(
    border = Border.None,
    focusedBorder = Border.None,
    pressedBorder = Border.None,
    selectedBorder = Border.None,
    focusedSelectedBorder = Border.None,
    pressedSelectedBorder = Border.None,
)

@OptIn(ExperimentalTvMaterial3Api::class)
@Composable
fun TvChipColors() = FilterChipDefaults.colors(
    containerColor = MatineePalette.SurfaceContainerHigh,
    contentColor = MaterialTheme.colorScheme.onSurfaceVariant,
    focusedContainerColor = MaterialTheme.colorScheme.onSurface,
    focusedContentColor = MaterialTheme.colorScheme.surface,
    selectedContainerColor = MaterialTheme.colorScheme.primaryContainer,
    selectedContentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    focusedSelectedContainerColor = MaterialTheme.colorScheme.onSurface,
    focusedSelectedContentColor = MaterialTheme.colorScheme.surface,
)

// ---- Toast ----

/** One toast's content. [id] tells two toasts with the same words apart. */
class TvToastMessage internal constructor(
    val id: Long,
    val message: String,
    val action: String?,
    internal val onAction: (suspend () -> Unit)?,
    internal val durationMs: Long,
)

/**
 * The app's one toast, at the bottom of the page that shows, for a message
 * that should outlive what it came from, like a request's undo. It never
 * takes focus: with an action, Down from the page reaches its button, and
 * it stays while focused. A new message replaces the one showing.
 */
@Stable
class TvToast(private val scope: CoroutineScope) {
    var current by mutableStateOf<TvToastMessage?>(null)
        private set
    private var nextId = 0L
    private var running: Job? = null

    fun show(
        message: String,
        action: String? = null,
        durationMs: Long = if (action != null) 8_000 else 3_500,
        onAction: (suspend () -> Unit)? = null,
    ) {
        current = TvToastMessage(nextId++, message, action, onAction, durationMs)
    }

    fun dismiss() {
        current = null
    }

    internal fun act(message: TvToastMessage) {
        if (current?.id == message.id) current = null
        message.onAction?.let { running?.cancel(); running = scope.launch { it() } }
    }
}

val LocalTvToast = staticCompositionLocalOf<TvToast> { error("No TvToast") }

/** Shows [toast]'s message at the bottom of its box. The shell puts one on the page that shows. */
@Composable
fun TvToastHost(toast: TvToast, modifier: Modifier = Modifier) {
    val message = toast.current
    var focused by remember { mutableStateOf(false) }
    if (message != null) {
        LaunchedEffect(message.id, focused) {
            if (focused) return@LaunchedEffect
            delay(message.durationMs)
            if (toast.current?.id == message.id) toast.dismiss()
        }
    }
    AnimatedVisibility(
        visible = message != null,
        modifier = modifier.padding(bottom = TvVerticalPadding),
        enter = fadeIn(tween(180)) + slideInVertically(tween(220)) { it / 2 },
        exit = fadeOut(tween(160)) + slideOutVertically(tween(200)) { it / 2 },
    ) {
        // The last message stays drawn while it slides away.
        val shown = remember { mutableStateOf(message) }
        if (message != null) shown.value = message
        val m = shown.value ?: return@AnimatedVisibility
        Row(
            Modifier.widthIn(max = 600.dp)
                .clip(TvPillShape)
                .background(MatineePalette.SurfaceContainerHighest)
                .border(1.dp, MatineePalette.OutlineVariant, TvPillShape)
                .padding(start = 22.dp, end = if (m.action != null) 8.dp else 22.dp, top = 6.dp, bottom = 6.dp)
                .onFocusChanged { focused = it.hasFocus },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(20.dp),
        ) {
            Text(
                m.message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(vertical = 8.dp).weight(1f, fill = false),
            )
            if (m.action != null) {
                Button(onClick = { toast.act(m) }) { Text(m.action) }
            }
        }
    }
}

// ---- Brand ----

/** The "matinee" wordmark from :core, sized by height (6:1). */
@Composable
fun TvWordmark(modifier: Modifier = Modifier.height(20.dp), color: Color = MaterialTheme.colorScheme.onSurface) {
    MatineeWordmark(modifier = modifier, color = color)
}

// ---- Cards ----

/** The small round tick on a watched poster. */
@Composable
private fun WatchedTick(modifier: Modifier = Modifier) {
    Box(
        modifier.size(20.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primary),
        contentAlignment = Alignment.Center,
    ) {
        Icon(Icons.Filled.Check, contentDescription = stringResource(R.string.tv_watched), tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(13.dp))
    }
}

/** A short word over artwork: "New", "Requested", "S2". [strong] fills it with the brand blue. */
@Composable
private fun ArtBadge(text: String, strong: Boolean, modifier: Modifier = Modifier) {
    Text(
        text,
        style = MaterialTheme.typography.labelSmall,
        color = if (strong) MaterialTheme.colorScheme.onPrimary else Color.White,
        maxLines = 1,
        modifier = modifier
            .clip(TvPillShape)
            .background(if (strong) MaterialTheme.colorScheme.primary else Color.Black.copy(alpha = .62f))
            .padding(horizontal = 7.dp, vertical = 2.dp),
    )
}

/** A card's caption: the title brightens while the card has focus. */
@Composable
private fun CardCaption(title: String, subtitle: String?, focused: Boolean, center: Boolean = false) {
    val align = if (center) TextAlign.Center else TextAlign.Start
    Text(
        title,
        style = MaterialTheme.typography.titleSmall,
        color = if (focused) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurface.copy(alpha = .86f),
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
        textAlign = align,
        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
    )
    if (subtitle != null) {
        Text(
            subtitle,
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = align,
            modifier = Modifier.fillMaxWidth().padding(top = 1.dp),
        )
    }
}

/**
 * A 2:3 poster with its title under it. [badge] sits on the artwork's top
 * left ([badgeStrong] in the brand blue), and a watched title gets a tick.
 * [onFocused] runs as focus lands, for a backdrop that follows focus, and
 * [onPlayKey] answers the remote's Play key.
 */
@Composable
fun TvPosterCard(
    title: String,
    subtitle: String?,
    artwork: Artwork?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp = 118.dp,
    watched: Boolean = false,
    badge: String? = null,
    badgeStrong: Boolean = false,
    focusRequester: FocusRequester? = null,
    onFocused: (() -> Unit)? = null,
    onPlayKey: (() -> Unit)? = null,
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    Column(modifier.width(width)) {
        Card(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth().aspectRatio(2f / 3f)
                .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
                .tvFocusMemory()
                .cardFocus(onFocused, onPlayKey),
            shape = CardDefaults.shape(TvCardShape),
            colors = CardDefaults.colors(containerColor = MatineePalette.SurfaceContainerHigh),
            scale = TvCardScale(),
            border = TvCardBorder(),
            interactionSource = interaction,
        ) {
            Box(Modifier.fillMaxSize()) {
                ArtImage(artwork, Modifier.fillMaxSize(), size = "small", contentDescription = title)
                if (badge != null) ArtBadge(badge, badgeStrong, Modifier.align(Alignment.TopStart).padding(6.dp))
                if (watched) WatchedTick(Modifier.align(Alignment.TopEnd).padding(6.dp))
            }
        }
        CardCaption(title, subtitle, focused)
    }
}

/**
 * A 16:9 still or backdrop with its title under it, for Continue watching,
 * Next up, and episodes. [progress] (0 to 1) draws a bar along its bottom.
 */
@Composable
fun TvWideCard(
    title: String,
    subtitle: String?,
    artwork: Artwork?,
    progress: Float?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp = 216.dp,
    badge: String? = null,
    onFocused: (() -> Unit)? = null,
    onPlayKey: (() -> Unit)? = null,
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    Column(modifier.width(width)) {
        Card(
            onClick = onClick,
            modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f).tvFocusMemory().cardFocus(onFocused, onPlayKey),
            shape = CardDefaults.shape(TvCardShape),
            colors = CardDefaults.colors(containerColor = MatineePalette.SurfaceContainerHigh),
            scale = TvCardScale(),
            border = TvCardBorder(),
            interactionSource = interaction,
        ) {
            Box(Modifier.fillMaxSize()) {
                ArtImage(artwork, Modifier.fillMaxSize(), size = "medium", contentDescription = title)
                if (progress != null) {
                    Box(
                        Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(28.dp)
                            .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = .6f)))),
                    )
                    TvWatchProgress(progress, Modifier.align(Alignment.BottomCenter).padding(horizontal = 8.dp, vertical = 6.dp))
                }
                if (badge != null) ArtBadge(badge, strong = false, modifier = Modifier.align(Alignment.TopStart).padding(6.dp))
            }
        }
        CardCaption(title, subtitle, focused)
    }
}

/** Your own avatar: your picture when there is one, over your initial on the sunset. */
@Composable
fun TvAvatar(initial: String, size: Dp, imageUrl: String?, modifier: Modifier = Modifier) {
    Box(
        modifier.size(size).clip(CircleShape).background(Brush.linearGradient(listOf(Brand.Sun, Brand.Dusk, Brand.Horizon))),
        contentAlignment = Alignment.Center,
    ) {
        Text(initial, fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontSize = (size.value * .42f).sp, color = Color(0xFF1B1030))
        if (imageUrl != null) {
            AsyncImage(
                model = Server.url(imageUrl),
                contentDescription = stringResource(CoreR.string.common_your_profile),
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize(),
            )
        }
    }
}

/** A cast or crew member: a round photo (or their initials) with the name and role under it. */
@Composable
fun TvPersonCard(name: String, role: String?, photo: Artwork?, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    Column(modifier.width(104.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Surface(
            onClick = onClick,
            modifier = Modifier.size(88.dp).tvFocusMemory(),
            shape = ClickableSurfaceDefaults.shape(CircleShape),
            colors = ClickableSurfaceDefaults.colors(
                containerColor = MatineePalette.SurfaceContainerHigh,
                focusedContainerColor = MatineePalette.SurfaceContainerHigh,
            ),
            scale = TvSurfaceScale(1.06f),
            border = TvSurfaceBorder(shape = CircleShape),
            interactionSource = interaction,
        ) {
            if (photo != null) {
                ArtImage(photo, Modifier.fillMaxSize(), size = "small", contentDescription = name)
            } else {
                Text(
                    initials(name),
                    style = MaterialTheme.typography.titleLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.align(Alignment.Center),
                )
            }
        }
        CardCaption(name, role, focused, center = true)
    }
}

private fun initials(name: String): String =
    name.split(' ').filter { it.isNotBlank() }.let { words ->
        (words.firstOrNull()?.take(1).orEmpty() + (if (words.size > 1) words.last().take(1) else "")).uppercase()
    }

// ---- Text and badges ----

/**
 * A row's heading, inset to the page margin. [overline] puts a small line
 * above, so a long name like "Because you watched …" keeps the name whole.
 */
@Composable
fun TvSectionHeader(title: String, modifier: Modifier = Modifier, overline: String? = null) {
    Column(modifier.fillMaxWidth().padding(horizontal = TvHorizontalPadding, vertical = 2.dp)) {
        if (overline != null) {
            Text(
                overline.uppercase(),
                style = MaterialTheme.typography.labelMedium.copy(letterSpacing = 1.2.sp),
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
        Text(
            title,
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Watch progress: a flat bar in the brand blue on a translucent track. */
@Composable
fun TvWatchProgress(progress: Float, modifier: Modifier = Modifier) {
    val fraction = progress.coerceIn(0f, 1f)
    Box(modifier.fillMaxWidth().height(3.dp).clip(TvPillShape).background(Color.White.copy(alpha = .28f))) {
        Box(Modifier.fillMaxWidth(fraction).height(3.dp).clip(TvPillShape).background(MaterialTheme.colorScheme.primary))
    }
}

/**
 * A title's facts on one line: [parts] ("2024", "2h 15m", "Drama") with
 * dots between, then its [contentRating] in a box and its [rating] with a star.
 */
@Composable
fun TvMetaLine(parts: List<String>, contentRating: String?, rating: Double?, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        val text = parts.filter { it.isNotBlank() }.joinToString("  ·  ")
        if (text.isNotEmpty()) {
            Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (!contentRating.isNullOrBlank()) TvTechBadge(contentRating)
        if (rating != null && rating > 0) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Icon(Icons.Filled.Star, contentDescription = null, tint = Brand.Sun, modifier = Modifier.size(15.dp))
                Text(oneDecimal(rating), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

/** A crisp pill for what a file is: "4K", "Dolby Vision", "Atmos". [accent] fills it. */
@Composable
fun TvTechBadge(text: String, accent: Boolean = false) {
    val shape = RoundedCornerShape(5.dp)
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = if (accent) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurface.copy(alpha = .9f),
        maxLines = 1,
        modifier = Modifier
            .clip(shape)
            .then(
                if (accent) Modifier.background(MaterialTheme.colorScheme.onSurface.copy(alpha = .92f))
                else Modifier.border(1.dp, MaterialTheme.colorScheme.onSurface.copy(alpha = .45f), shape),
            )
            .padding(horizontal = 6.dp, vertical = 1.dp),
    )
}

/**
 * What a file holds, read from across the room: badges for the picture
 * (resolution, HDR formats) and the main audio track, then the audio and
 * subtitle languages.
 */
@Composable
fun TvTrackSummaryLine(probe: Probe, modifier: Modifier = Modifier) {
    val video = probe.video
    val mainAudio = probe.audio.firstOrNull { it.default } ?: probe.audio.firstOrNull()
    val badges = buildList {
        video?.resolution?.let { add(it to false) }
        video?.let { v -> dynamicRanges(v).forEachIndexed { i, range -> add(range to (i == 0)) } }
        mainAudio?.let { a -> listOfNotNull(a.format, a.layout).joinToString(" ").takeIf { it.isNotBlank() }?.let { add(it to false) } }
    }
    val audio = languages(probe.audio.map { it.language })
    val subtitles = languages(probe.subtitles.map { it.language })
    fun summary(names: List<String>): String =
        if (names.size <= 2) names.joinToString(", ")
        else names.take(2).joinToString(", ") + " " + AppText.get(R.string.tv_title_tracks_more, names.size - 2)
    val words = buildList {
        if (audio.isNotEmpty()) add(stringResource(R.string.tv_title_track_audio) + " " + summary(audio))
        if (subtitles.isNotEmpty()) add(stringResource(R.string.tv_title_track_subtitles) + " " + summary(subtitles))
    }
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        badges.forEach { (text, accent) -> TvTechBadge(text, accent) }
        if (words.isNotEmpty()) {
            if (badges.isNotEmpty()) Spacer(Modifier.width(4.dp))
            Text(
                words.joinToString("   ·   "),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Each language once, in the app's language, in the file's order. */
private fun languages(codes: List<String?>): List<String> = codes.mapNotNull { isoLanguageName(it) }.distinct()

// ---- States ----

/** A spinner in the brand blue, centred in its box. */
@Composable
fun TvLoading(modifier: Modifier = Modifier) {
    val turn by rememberInfiniteTransition(label = "loading").animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(tween(1_000, easing = LinearEasing), RepeatMode.Restart),
        label = "turn",
    )
    val color = MaterialTheme.colorScheme.primary
    val track = MaterialTheme.colorScheme.onSurface.copy(alpha = .12f)
    Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Canvas(Modifier.size(44.dp)) {
            val stroke = Stroke(width = 4.dp.toPx(), cap = StrokeCap.Round)
            drawArc(track, 0f, 360f, useCenter = false, style = stroke)
            drawArc(color, turn - 90f, 100f, useCenter = false, style = stroke)
        }
    }
}

/**
 * Takes focus once it shows on the page that shows, so a state that
 * replaces the content never leaves the remote with nothing to move.
 */
@Composable
private fun Modifier.focusOnShow(): Modifier {
    val requester = remember { FocusRequester() }
    val active = LocalTvPageActive.current
    LaunchedEffect(active) {
        if (!active) return@LaunchedEffect
        awaitFrame()
        runCatching { requester.requestFocus() }
    }
    return focusRequester(requester)
}

/** Something didn't load: what went wrong and a focused way to try again. */
@Composable
fun TvErrorState(message: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    TvEmptyState(
        icon = Icons.Outlined.CloudOff,
        title = message,
        actionLabel = stringResource(CoreR.string.common_try_again),
        onAction = onRetry,
        modifier = modifier,
    )
}

/** Nothing here (yet): an icon, a line or two, and a focused action when there's something to do. */
@Composable
fun TvEmptyState(
    icon: ImageVector,
    title: String,
    subtitle: String? = null,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Box(modifier.fillMaxSize().padding(horizontal = TvHorizontalPadding, vertical = TvVerticalPadding), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 560.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier.size(60.dp).clip(CircleShape).background(MatineePalette.SurfaceContainerHigh),
                contentAlignment = Alignment.Center,
            ) {
                Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(28.dp))
            }
            Text(
                title,
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onSurface,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(top = 16.dp),
            )
            if (subtitle != null) {
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
            if (actionLabel != null && onAction != null) {
                Button(onClick = onAction, modifier = Modifier.padding(top = 20.dp).focusOnShow()) { Text(actionLabel) }
            }
        }
    }
}

// ---- Dialog ----

/**
 * A modal over the page: dims everything behind it, keeps focus inside
 * until it closes, and closes on Back. Its first focusable element takes
 * focus when it opens. Put its actions in [content]; [TvDialogButtons]
 * lays out a row of them.
 */
@Composable
fun TvModalDialog(
    onDismiss: () -> Unit,
    title: String,
    subtitle: String? = null,
    maxWidth: Dp = 560.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        // The dialog draws its own dim, so the window's goes.
        val window = (LocalView.current.parent as? DialogWindowProvider)?.window
        SideEffect { window?.setDimAmount(0f) }
        val first = remember { FocusRequester() }
        LaunchedEffect(Unit) {
            awaitFrame()
            runCatching { first.requestFocus() }
        }
        Box(
            Modifier.fillMaxSize().background(
                Brush.radialGradient(listOf(Color.Black.copy(alpha = .62f), Color.Black.copy(alpha = .82f)), radius = 1_600f),
            ),
            contentAlignment = Alignment.Center,
        ) {
            Surface(
                modifier = Modifier.widthIn(max = maxWidth).fillMaxWidth().padding(horizontal = TvHorizontalPadding),
                shape = RoundedCornerShape(24.dp),
                colors = SurfaceDefaults.colors(containerColor = MatineePalette.SurfaceContainer),
                border = Border(BorderStroke(1.dp, MatineePalette.OutlineVariant), shape = RoundedCornerShape(24.dp)),
            ) {
                Column(Modifier.padding(24.dp)) {
                    Text(title, style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.onSurface)
                    if (subtitle != null) {
                        Text(
                            subtitle,
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                    Spacer(Modifier.height(18.dp))
                    Column(Modifier.focusRequester(first).focusGroup(), content = content)
                }
            }
        }
    }
}

/**
 * A dialog's actions, right-aligned: [confirm] filled, [dismiss] outlined
 * before it. Focus starts on whichever comes first, [dismiss] when given, so
 * a stray press of OK never confirms something destructive.
 */
@Composable
fun TvDialogButtons(
    confirmLabel: String,
    onConfirm: () -> Unit,
    dismissLabel: String? = null,
    onDismiss: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp, Alignment.End)) {
        if (dismissLabel != null && onDismiss != null) OutlinedButton(onClick = onDismiss) { Text(dismissLabel) }
        Button(onClick = onConfirm) { Text(confirmLabel) }
    }
}
