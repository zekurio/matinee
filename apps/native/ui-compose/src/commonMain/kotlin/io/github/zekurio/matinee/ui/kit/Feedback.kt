package io.github.zekurio.matinee.ui.kit

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.core.ToastEntry
import io.github.zekurio.matinee.core.ToastKind
import kotlinx.coroutines.delay
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

@Composable
fun KitBadge(
    label: String,
    modifier: Modifier = Modifier,
    icon: LucideIcon? = null,
    outlined: Boolean = false,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(4.dp)
    Row(
        modifier = modifier
            .clip(shape)
            .background(if (outlined) Color.Transparent else colors.foreground.copy(alpha = 0.12f), shape)
            .then(if (outlined) Modifier.border(1.dp, colors.foreground.copy(alpha = 0.30f), shape) else Modifier)
            .padding(horizontal = 6.dp, vertical = 1.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (icon != null) {
            KitIcon(icon = icon, tint = colors.foreground.copy(alpha = 0.85f), size = 11.dp)
        }
        BasicText(
            text = label,
            style = text.xs.copy(fontWeight = FontWeight.Medium, color = colors.foreground.copy(alpha = 0.85f)),
            maxLines = 1,
        )
    }
}

@Composable
fun FilledBadge(
    label: String,
    fill: Color,
    ink: Color,
    modifier: Modifier = Modifier,
    icon: LucideIcon? = null,
    borderColor: Color? = null,
) {
    val text = MatineeTheme.text
    Row(
        modifier = modifier
            .height(22.dp)
            .clip(CircleShape)
            .background(fill, CircleShape)
            .then(if (borderColor != null) Modifier.border(1.dp, borderColor, CircleShape) else Modifier)
            .padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (icon != null) {
            KitIcon(icon = icon, tint = ink, size = 12.dp)
        }
        BasicText(
            text = label,
            style = text.xs.copy(fontWeight = FontWeight.SemiBold, color = ink),
            maxLines = 1,
        )
    }
}

@Composable
fun WatchedBadge(
    modifier: Modifier = Modifier,
    size: Dp = 20.dp,
) {
    val colors = MatineeTheme.colors
    Box(
        modifier = modifier
            .size(size)
            .clip(CircleShape)
            .background(colors.accent, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        KitIcon(icon = Lucide.check, tint = colors.accentForeground, size = size * 0.6f, strokeWidth = 2.6f)
    }
}

@Composable
fun WatchProgressBar(
    progress: Float,
    modifier: Modifier = Modifier,
    height: Dp = 4.dp,
) {
    val colors = MatineeTheme.colors
    val clamped = progress.coerceIn(0f, 1f)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(CircleShape)
            .background(Color(0x73000000)),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(clamped)
                .height(height)
                .clip(CircleShape)
                .background(colors.accent),
        )
    }
}

@Composable
fun Spinner(
    modifier: Modifier = Modifier,
    size: Dp = 16.dp,
    color: Color = MatineeTheme.colors.accent,
) {
    val reduced = LocalReducedMotion.current
    val angle = if (reduced) {
        0f
    } else {
        val transition = rememberInfiniteTransition()
        val animated by transition.animateFloat(
            initialValue = 0f,
            targetValue = 360f,
            animationSpec = infiniteRepeatable(
                animation = tween(1000, easing = LinearEasing),
                repeatMode = RepeatMode.Restart,
            ),
        )
        animated
    }
    KitIcon(
        icon = Lucide.loaderCircle,
        tint = color,
        size = size,
        modifier = modifier.rotate(angle),
    )
}

@Composable
fun ProgressRing(
    progress: Float?,
    modifier: Modifier = Modifier,
    size: Dp = 20.dp,
    color: Color = MatineeTheme.colors.accent,
) {
    val track = MatineeTheme.colors.foreground.copy(alpha = 0.20f)
    Canvas(modifier = modifier.size(size)) {
        val stroke = (2.5f / 24f) * this.size.minDimension
        val inset = stroke / 2f
        val arcSize = Size(this.size.width - stroke, this.size.height - stroke)
        if (progress != null) {
            drawArc(track, 0f, 360f, false, topLeft = Offset(inset, inset), size = arcSize, style = Stroke(stroke))
            drawArc(
                color = color,
                startAngle = -90f,
                sweepAngle = 360f * progress.coerceIn(0f, 1f),
                useCenter = false,
                topLeft = Offset(inset, inset),
                size = arcSize,
                style = Stroke(stroke, cap = StrokeCap.Round),
            )
        } else {
            val r = (this.size.minDimension - stroke) / 2f
            val center = Offset(this.size.width / 2f, this.size.height / 2f)
            for (i in 0 until 12) {
                val theta = (i * 30.0) * PI / 180.0
                val pt = Offset(center.x + (r * cos(theta)).toFloat(), center.y + (r * sin(theta)).toFloat())
                drawCircle(color = color.copy(alpha = 0.25f + 0.75f * (i / 11f)), radius = stroke * 0.55f, center = pt)
            }
        }
    }
}

@Composable
fun PageDots(
    count: Int,
    current: Int,
    modifier: Modifier = Modifier,
    onSelected: ((Int) -> Unit)? = null,
) {
    if (count < 2) return
    val colors = MatineeTheme.colors
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        for (i in 0 until count) {
            val selected = i == current
            val width by animateDpAsState(
                targetValue = if (selected) 20.dp else 6.dp,
                animationSpec = tween(KitMotion.enterMs, easing = KitMotion.easing),
            )
            Box(
                modifier = Modifier
                    .then(if (onSelected != null) Modifier.clickable { onSelected(i) }.padding(vertical = 8.dp) else Modifier)
                    .size(width = width, height = 6.dp)
                    .clip(CircleShape)
                    .background(colors.foreground.copy(alpha = if (selected) 1f else 0.40f)),
            )
        }
    }
}

@Composable
fun SkeletonBox(
    modifier: Modifier = Modifier,
    radius: Dp = KitRadius.md,
) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(radius))
            .background(MatineeTheme.colors.secondary),
    )
}

@Composable
fun LoadingState(modifier: Modifier = Modifier) {
    var visible by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        delay(400L)
        visible = true
    }
    Box(modifier = modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        AnimatedVisibility(visible = visible, enter = fadeIn(tween(KitMotion.enterMs))) {
            Spinner(size = 32.dp, color = MatineeTheme.colors.accent)
        }
    }
}

@Composable
fun EmptyState(
    icon: LucideIcon,
    title: String,
    modifier: Modifier = Modifier,
    message: String? = null,
    action: (@Composable () -> Unit)? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Box(modifier = modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 48.dp), contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier.widthIn(max = 360.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            KitIcon(icon = icon, tint = colors.mutedForeground, size = 32.dp)
            BasicText(
                text = title,
                style = text.base.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground, textAlign = TextAlign.Center),
            )
            if (!message.isNullOrBlank()) {
                BasicText(
                    text = message,
                    style = text.sm.copy(color = colors.mutedForeground, textAlign = TextAlign.Center),
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (action != null) {
                Spacer(Modifier.height(4.dp))
                action()
            }
        }
    }
}

@Composable
fun ErrorState(
    message: String?,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    disconnected: Boolean = false,
    onHome: (() -> Unit)? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    Box(modifier = modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 48.dp), contentAlignment = Alignment.Center) {
        Column(
            modifier = Modifier.widthIn(max = 360.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            KitIcon(
                icon = if (disconnected) Lucide.cloudOff else Lucide.circleAlert,
                tint = colors.mutedForeground,
                size = 32.dp,
            )
            if (!disconnected && !message.isNullOrBlank()) {
                BasicText(
                    text = message,
                    style = text.sm.copy(color = colors.mutedForeground, textAlign = TextAlign.Center),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MatineeButton(onClick = onRetry, label = strings.commonRetry, look = ButtonLook.OUTLINE)
                if (onHome != null) {
                    MatineeButton(onClick = onHome, label = strings.commonBackHome, look = ButtonLook.GHOST)
                }
            }
        }
    }
}

enum class SaveBarStatus { UNSAVED, SAVING, SAVED, FAILED }

@Composable
fun SaveBar(
    status: SaveBarStatus,
    onReset: () -> Unit,
    onSave: () -> Unit,
    modifier: Modifier = Modifier,
    failureMessage: String? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings
    val shape = RoundedCornerShape(KitRadius.panel)
    val statusText = when (status) {
        SaveBarStatus.UNSAVED -> strings.webCommonSaveBarUnsaved
        SaveBarStatus.SAVING -> strings.webCommonSaveBarSaving
        SaveBarStatus.SAVED -> strings.webCommonSaveBarSaved
        SaveBarStatus.FAILED -> failureMessage ?: strings.webCommonSaveBarFailed
    }

    Row(
        modifier = modifier
            .fillMaxWidth()
            .shadow(12.dp, shape)
            .clip(shape)
            .background(colors.surfaceRaised, shape)
            .border(1.dp, colors.border, shape)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        BasicText(
            text = statusText,
            style = text.sm.copy(color = if (status == SaveBarStatus.FAILED) colors.danger else colors.foreground),
            modifier = Modifier.weight(1f),
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        if (status == SaveBarStatus.SAVING) {
            Spinner(size = 18.dp, color = colors.accent)
        } else {
            MatineeButton(onClick = onReset, label = strings.webCommonSaveBarReset, look = ButtonLook.GHOST, size = ButtonSize.SM)
            MatineeButton(onClick = onSave, label = strings.webCommonSaveBarSave, look = ButtonLook.PRIMARY, size = ButtonSize.SM)
        }
    }
}

@Composable
fun ToastHost(
    toast: ToastEntry?,
    onAction: (Long) -> Unit,
    onDismiss: (Long) -> Unit,
    isTv: Boolean,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text

    Box(
        modifier = modifier.fillMaxSize().padding(20.dp),
        contentAlignment = if (isTv) Alignment.BottomCenter else Alignment.BottomCenter,
    ) {
        AnimatedVisibility(
            visible = toast != null,
            enter = fadeIn(tween(KitMotion.enterMs)),
            exit = fadeOut(tween(KitMotion.exitMs)),
        ) {
            if (toast != null) {
                if (isTv) {
                    val shape = RoundedCornerShape(16.dp)
                    Row(
                        modifier = Modifier
                            .widthIn(max = 560.dp)
                            .clip(shape)
                            .background(colors.surfaceRaised, shape)
                            .border(1.dp, colors.border, shape)
                            .padding(horizontal = 24.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        ToastIcon(toast.kind)
                        Column {
                            BasicText(toast.message, style = text.tvBody.copy(color = colors.foreground))
                            toast.description?.let { desc ->
                                BasicText(desc, style = text.tvCaption.copy(color = colors.mutedForeground))
                            }
                        }
                    }
                } else {
                    val shape = RoundedCornerShape(KitRadius.panel)
                    Row(
                        modifier = Modifier
                            .widthIn(max = 380.dp)
                            .fillMaxWidth()
                            .shadow(16.dp, shape)
                            .clip(shape)
                            .background(colors.popover, shape)
                            .border(1.dp, colors.border, shape)
                            .clickable { onDismiss(toast.id) }
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        ToastIcon(toast.kind)
                        Column(modifier = Modifier.weight(1f)) {
                            BasicText(
                                text = toast.message,
                                style = text.sm.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            toast.description?.let { desc ->
                                BasicText(
                                    text = desc,
                                    style = text.px13.copy(color = colors.mutedForeground),
                                    maxLines = 2,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        if (!toast.actionLabel.isNullOrBlank()) {
                            MatineeButton(
                                onClick = { onAction(toast.id) },
                                label = toast.actionLabel,
                                look = ButtonLook.PRIMARY,
                                size = ButtonSize.SM,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ToastIcon(kind: ToastKind) {
    val colors = MatineeTheme.colors
    when (kind) {
        ToastKind.LOADING -> Spinner(size = 18.dp, color = colors.accent)
        ToastKind.SUCCESS -> KitIcon(Lucide.circleCheck, tint = colors.success, size = 16.dp)
        ToastKind.INFO -> KitIcon(Lucide.info, tint = colors.info, size = 16.dp)
        ToastKind.WARNING -> KitIcon(Lucide.triangleAlert, tint = colors.warning, size = 16.dp)
        ToastKind.ERROR -> KitIcon(Lucide.octagonX, tint = colors.danger, size = 16.dp)
        ToastKind.MESSAGE -> Unit
    }
}
