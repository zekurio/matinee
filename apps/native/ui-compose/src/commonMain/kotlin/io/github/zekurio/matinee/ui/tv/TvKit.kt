package io.github.zekurio.matinee.ui.tv

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.navigation.TvDestination
import io.github.zekurio.matinee.platform.currentTimeMillis
import io.github.zekurio.matinee.ui.kit.KitIcon
import io.github.zekurio.matinee.ui.kit.KitMotion
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.LucideIcon
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import kotlinx.coroutines.delay

object TvMetrics {
    val frame: Dp = 28.dp
    val railCollapsedWidth: Dp = 60.dp
    val railExpandedWidth: Dp = 228.dp
    val posterWidth: Dp = 128.dp
    val wideCardWidth: Dp = 216.dp
    val sidePanelWidth: Dp = 360.dp
    const val focusScale: Float = 1.04f
}

/**
 * Shared D-pad / Siri Remote focusable container used across TV screens.
 * Draws a crisp solid focus halo, applies subtle scale, and fires [onActivate] on
 * D-pad Center, Enter, Space, or click.
 */
@Composable
fun TvFocusSurface(
    onActivate: () -> Unit,
    modifier: Modifier = Modifier,
    shape: RoundedCornerShape = RoundedCornerShape(KitRadius.panel),
    backgroundColor: Color = MatineeTheme.colors.card,
    focusedBackgroundColor: Color = MatineeTheme.colors.surfaceRaised,
    borderColor: Color = MatineeTheme.colors.borderSubtle,
    focusedBorderColor: Color = MatineeTheme.colors.accent,
    scaleOnFocus: Float = TvMetrics.focusScale,
    focusRequester: FocusRequester? = null,
    onFocused: (() -> Unit)? = null,
    content: @Composable BoxScope.(focused: Boolean) -> Unit,
) {
    val interactionSource = remember { MutableInteractionSource() }
    val focused by interactionSource.collectIsFocusedAsState()
    val scale by animateFloatAsState(if (focused) scaleOnFocus else 1f, tween(KitMotion.pressMs))
    val bg by animateColorAsState(if (focused) focusedBackgroundColor else backgroundColor, tween(KitMotion.colorMs))
    val border by animateColorAsState(if (focused) focusedBorderColor else borderColor, tween(KitMotion.colorMs))

    Box(
        modifier = modifier
            .scale(scale)
            .clip(shape)
            .background(bg, shape)
            .border(if (focused) 2.dp else 1.dp, border, shape)
            .then(if (focusRequester != null) Modifier.focusRequester(focusRequester) else Modifier)
            .onFocusChanged { if (it.isFocused) onFocused?.invoke() }
            .onPreviewKeyEvent { ev ->
                if (ev.type == KeyEventType.KeyUp &&
                    (ev.key == Key.DirectionCenter || ev.key == Key.Enter || ev.key == Key.NumPadEnter)
                ) {
                    onActivate()
                    true
                } else {
                    false
                }
            }
            .clickable(interactionSource = interactionSource, indication = null, onClick = onActivate)
            .focusable(interactionSource = interactionSource),
    ) {
        content(focused)
    }
}

@Composable
fun TvButton(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: LucideIcon? = null,
    primary: Boolean = false,
    destructive: Boolean = false,
    enabled: Boolean = true,
    focusRequester: FocusRequester? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val bg = when {
        primary -> colors.accent
        destructive -> colors.danger.copy(alpha = 0.22f)
        else -> colors.surfaceRaised
    }
    val focusedBg = when {
        primary -> colors.accentHover
        destructive -> colors.danger
        else -> colors.foreground
    }
    val border = when {
        primary -> colors.accent
        destructive -> colors.danger.copy(alpha = 0.5f)
        else -> colors.border
    }

    TvFocusSurface(
        onActivate = { if (enabled) onClick() },
        modifier = modifier.height(42.dp),
        shape = RoundedCornerShape(KitRadius.pill),
        backgroundColor = bg,
        focusedBackgroundColor = focusedBg,
        borderColor = border,
        focusedBorderColor = if (destructive) colors.danger else colors.accent,
        focusRequester = focusRequester,
    ) { focused ->
        val ink = when {
            focused && primary -> colors.accentForeground
            focused && destructive -> Color.White
            focused -> colors.background
            primary -> colors.accentForeground
            destructive -> colors.danger
            else -> colors.foreground
        }
        Row(
            modifier = Modifier.padding(horizontal = 18.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (icon != null) {
                KitIcon(icon = icon, tint = ink, size = 16.dp)
            }
            BasicText(
                text = label,
                style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = ink),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun TvSeeAllCard(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    aspectRatio: Float = 2f / 3f,
    width: Dp = TvMetrics.posterWidth,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    TvFocusSurface(
        onActivate = onClick,
        modifier = modifier.width(width).aspectRatio(aspectRatio),
        shape = RoundedCornerShape(KitRadius.panel),
        backgroundColor = colors.surface,
        focusedBackgroundColor = colors.surfaceRaised,
    ) { focused ->
        Column(
            modifier = Modifier.fillMaxSize().padding(12.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterVertically),
        ) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .background(if (focused) colors.accent else colors.secondary),
                contentAlignment = Alignment.Center,
            ) {
                KitIcon(
                    icon = Lucide.chevronRight,
                    tint = if (focused) colors.accentForeground else colors.foreground,
                    size = 18.dp,
                )
            }
            BasicText(
                text = label,
                style = text.sm.copy(
                    fontWeight = FontWeight.SemiBold,
                    color = if (focused) colors.foreground else colors.mutedForeground,
                ),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/**
 * Collapsible left-edge TV navigation rail (60.dp collapsed -> 228.dp expanded).
 */
@Composable
fun TvDrawer(
    expanded: Boolean,
    active: TvDestination,
    showDiscover: Boolean,
    userName: String?,
    onSelect: (TvDestination) -> Unit,
    onExpandChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val width by animateDpAsState(
        targetValue = if (expanded) TvMetrics.railExpandedWidth else TvMetrics.railCollapsedWidth,
        animationSpec = tween(KitMotion.enterMs),
    )

    val items = buildList {
        add(Triple(TvDestination.PROFILE, userName ?: strings.tabProfile, Lucide.userRound))
        add(Triple(TvDestination.SEARCH, strings.searchTitle, Lucide.search))
        add(Triple(TvDestination.HOME, strings.tabHome, Lucide.house))
        add(Triple(TvDestination.FAVORITES, strings.favoritesTitle, Lucide.heart))
        if (showDiscover) {
            add(Triple(TvDestination.DISCOVER, strings.tabExplore, Lucide.compass))
        }
        add(Triple(TvDestination.MOVIES, strings.favoritesMovies, Lucide.film))
        add(Triple(TvDestination.SHOWS, strings.favoritesShows, Lucide.tv))
        add(Triple(TvDestination.SETTINGS, strings.webSettingsTitle, Lucide.settings))
    }

    Column(
        modifier = modifier
            .width(width)
            .fillMaxHeight()
            .background(colors.background.copy(alpha = if (expanded) 0.96f else 0.88f))
            .border(width = 1.dp, color = colors.borderSubtle)
            .onFocusChanged { state ->
                if (state.hasFocus && !expanded) onExpandChange(true)
            }
            .onPreviewKeyEvent { ev ->
                if (expanded && ev.type == KeyEventType.KeyDown && ev.key == Key.DirectionRight) {
                    onExpandChange(false)
                    false
                } else {
                    false
                }
            }
            .padding(vertical = 20.dp, horizontal = 8.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        for ((dest, label, icon) in items) {
            val isSelected = dest == active
            TvFocusSurface(
                onActivate = { onSelect(dest) },
                modifier = Modifier.fillMaxWidth().height(44.dp),
                shape = RoundedCornerShape(KitRadius.control),
                backgroundColor = if (isSelected) colors.accentSurface else Color.Transparent,
                focusedBackgroundColor = colors.accent,
                borderColor = Color.Transparent,
                focusedBorderColor = colors.accent,
                scaleOnFocus = 1.0f,
            ) { focused ->
                val ink = when {
                    focused -> colors.accentForeground
                    isSelected -> colors.accent
                    else -> colors.mutedForeground
                }
                Row(
                    modifier = Modifier.fillMaxSize().padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    KitIcon(icon = icon, tint = ink, size = 18.dp)
                    if (expanded) {
                        BasicText(
                            text = label,
                            style = text.sm.copy(
                                fontWeight = if (isSelected || focused) FontWeight.SemiBold else FontWeight.Medium,
                                color = ink,
                            ),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun TvClock(
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    var nowMs by remember { mutableLongStateOf(currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            nowMs = currentTimeMillis()
            delay(15_000L)
        }
    }
    val totalMin = ((nowMs / 60_000L) % 1440L).toInt()
    val hh = (totalMin / 60).toString().padStart(2, '0')
    val mm = (totalMin % 60).toString().padStart(2, '0')
    BasicText(
        text = "$hh:$mm",
        style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.mutedForeground),
        modifier = modifier,
    )
}

@Composable
fun TvBackdropScrim(
    modifier: Modifier = Modifier,
) {
    val bg = MatineeTheme.colors.background
    Box(
        modifier = modifier
            .fillMaxSize()
            .background(
                Brush.horizontalGradient(
                    0f to bg,
                    0.35f to bg.copy(alpha = 0.85f),
                    0.7f to bg.copy(alpha = 0.45f),
                    1f to bg.copy(alpha = 0.25f),
                ),
            )
            .background(
                Brush.verticalGradient(
                    0f to bg.copy(alpha = 0.15f),
                    0.55f to bg.copy(alpha = 0.55f),
                    1f to bg,
                ),
            ),
    )
}

@Composable
fun TvSidePanel(
    visible: Boolean,
    title: String,
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    AnimatedVisibility(
        visible = visible,
        enter = fadeIn(tween(KitMotion.colorMs)) + slideInHorizontally(tween(KitMotion.enterMs)) { it / 2 },
        exit = fadeOut(tween(KitMotion.colorMs)) + slideOutHorizontally(tween(KitMotion.exitMs)) { it / 2 },
        modifier = modifier.fillMaxSize(),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.55f))
                .onPreviewKeyEvent { ev ->
                    if (ev.type == KeyEventType.KeyUp && (ev.key == Key.Back || ev.key == Key.Escape)) {
                        onDismiss()
                        true
                    } else {
                        false
                    }
                },
            contentAlignment = Alignment.CenterEnd,
        ) {
            Column(
                modifier = Modifier
                    .width(TvMetrics.sidePanelWidth)
                    .fillMaxHeight()
                    .background(colors.popover)
                    .border(1.dp, colors.border)
                    .padding(24.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                BasicText(
                    text = title,
                    style = text.lg.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!subtitle.isNullOrBlank()) {
                    BasicText(
                        text = subtitle,
                        style = text.xs.copy(color = colors.mutedForeground),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    content = content,
                )
            }
        }
    }
}

/**
 * TV confirmation panel where Cancel takes initial focus (never the destructive or commit action).
 */
@Composable
fun TvConfirmPanel(
    visible: Boolean,
    title: String,
    message: String?,
    confirmLabel: String,
    cancelLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = false,
) {
    val cancelFocus = remember { FocusRequester() }
    LaunchedEffect(visible) {
        if (visible) {
            runCatching { cancelFocus.requestFocus() }
        }
    }
    TvSidePanel(visible = visible, title = title, subtitle = message, onDismiss = onDismiss) {
        Spacer(Modifier.height(8.dp))
        TvButton(
            label = cancelLabel,
            onClick = onDismiss,
            modifier = Modifier.fillMaxWidth(),
            focusRequester = cancelFocus,
        )
        TvButton(
            label = confirmLabel,
            onClick = {
                onDismiss()
                onConfirm()
            },
            modifier = Modifier.fillMaxWidth(),
            primary = !destructive,
            destructive = destructive,
        )
    }
}
