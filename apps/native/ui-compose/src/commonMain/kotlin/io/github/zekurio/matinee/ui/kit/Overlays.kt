package io.github.zekurio.matinee.ui.kit

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

@Composable
fun KitDialog(
    onDismiss: () -> Unit,
    title: String,
    modifier: Modifier = Modifier,
    description: String? = null,
    maxWidth: Dp = 440.dp,
    actions: @Composable () -> Unit = {},
    content: @Composable ColumnScope.() -> Unit = {},
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(KitRadius.xl)
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.60f))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onDismiss,
                )
                .padding(20.dp),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                modifier = modifier
                    .widthIn(max = maxWidth)
                    .fillMaxWidth()
                    .shadow(20.dp, shape)
                    .clip(shape)
                    .background(colors.popover, shape)
                    .border(1.dp, colors.border, shape)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = {},
                    )
                    .padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                BasicText(
                    text = title,
                    style = text.lg.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                )
                if (!description.isNullOrBlank()) {
                    BasicText(
                        text = description,
                        style = text.sm.copy(color = colors.mutedForeground),
                    )
                }
                content()
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    actions()
                }
            }
        }
    }
}

@Composable
fun ConfirmDialog(
    title: String,
    message: String?,
    confirmLabel: String,
    cancelLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
    destructive: Boolean = false,
    busy: Boolean = false,
) {
    KitDialog(
        onDismiss = onDismiss,
        title = title,
        description = message,
        actions = {
            MatineeButton(
                onClick = onDismiss,
                label = cancelLabel,
                look = ButtonLook.GHOST,
                enabled = !busy,
            )
            MatineeButton(
                onClick = onConfirm,
                label = confirmLabel,
                look = if (destructive) ButtonLook.DESTRUCTIVE else ButtonLook.PRIMARY,
                loading = busy,
            )
        },
    )
}

@Composable
fun KitSheet(
    onDismiss: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    subtitle: String? = null,
    scrollable: Boolean = true,
    maxHeight: Dp = 640.dp,
    headerTrailing: @Composable (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(topStart = KitRadius.xl, topEnd = KitRadius.xl)
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.56f))
                .clickable(
                    interactionSource = remember { MutableInteractionSource() },
                    indication = null,
                    onClick = onDismiss,
                ),
            contentAlignment = Alignment.BottomCenter,
        ) {
            Column(
                modifier = modifier
                    .widthIn(max = 560.dp)
                    .fillMaxWidth()
                    .heightIn(max = maxHeight)
                    .shadow(24.dp, shape)
                    .clip(shape)
                    .background(colors.popover, shape)
                    .border(1.dp, colors.border, shape)
                    .clickable(
                        interactionSource = remember { MutableInteractionSource() },
                        indication = null,
                        onClick = {},
                    )
                    .padding(bottom = 16.dp),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 10.dp, bottom = 6.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier = Modifier
                            .width(36.dp)
                            .height(4.dp)
                            .clip(CircleShape)
                            .background(colors.borderStrong),
                    )
                }
                if (title != null || headerTrailing != null) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 20.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            if (title != null) {
                                BasicText(
                                    text = title,
                                    style = text.base.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                            if (!subtitle.isNullOrBlank()) {
                                BasicText(
                                    text = subtitle,
                                    style = text.xs.copy(color = colors.mutedForeground),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                        if (headerTrailing != null) {
                            headerTrailing()
                        }
                    }
                    HorizontalRule()
                }
                val bodyMod = if (scrollable) {
                    Modifier
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp, vertical = 12.dp)
                } else {
                    Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp)
                }
                Column(modifier = bodyMod, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    content()
                }
            }
        }
    }
}

data class ActionSheetItem(
    val label: String,
    val icon: LucideIcon? = null,
    val subtitle: String? = null,
    val destructive: Boolean = false,
    val selected: Boolean = false,
    val enabled: Boolean = true,
    val onClick: () -> Unit,
)

@Composable
fun ActionSheet(
    title: String?,
    items: List<ActionSheetItem>,
    onDismiss: () -> Unit,
    subtitle: String? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    KitSheet(onDismiss = onDismiss, title = title, subtitle = subtitle) {
        for (item in items) {
            val shape = RoundedCornerShape(KitRadius.control)
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(shape)
                    .background(if (item.selected) colors.accentSurface else Color.Transparent, shape)
                    .clickable(enabled = item.enabled) {
                        onDismiss()
                        item.onClick()
                    }
                    .padding(horizontal = 12.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                val ink = when {
                    !item.enabled -> colors.mutedForeground.copy(alpha = 0.5f)
                    item.destructive -> colors.danger
                    item.selected -> colors.accent
                    else -> colors.foreground
                }
                if (item.icon != null) {
                    KitIcon(icon = item.icon, tint = ink, size = 18.dp)
                }
                Column(modifier = Modifier.weight(1f)) {
                    BasicText(
                        text = item.label,
                        style = text.sm.copy(fontWeight = FontWeight.Medium, color = ink),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (!item.subtitle.isNullOrBlank()) {
                        BasicText(
                            text = item.subtitle,
                            style = text.xs.copy(color = colors.mutedForeground),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                if (item.selected) {
                    KitIcon(icon = Lucide.check, tint = colors.accent, size = 16.dp)
                }
            }
        }
    }
}

@Composable
fun KitSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    valueRange: ClosedFloatingPointRange<Float> = 0f..1f,
    enabled: Boolean = true,
    onValueChangeFinished: (() -> Unit)? = null,
    trackColor: Color = MatineeTheme.colors.secondary,
    activeColor: Color = MatineeTheme.colors.accent,
) {
    var widthPx by remember { mutableIntStateOf(1) }
    val span = (valueRange.endInclusive - valueRange.start).coerceAtLeast(0.0001f)
    val fraction = ((value - valueRange.start) / span).coerceIn(0f, 1f)

    fun updateAt(x: Float) {
        if (!enabled) return
        val nextFraction = (x / widthPx.coerceAtLeast(1)).coerceIn(0f, 1f)
        onValueChange(valueRange.start + nextFraction * span)
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(28.dp)
            .onSizeChanged { widthPx = it.width }
            .pointerInput(enabled, valueRange) {
                detectTapGestures { offset ->
                    updateAt(offset.x)
                    onValueChangeFinished?.invoke()
                }
            }
            .pointerInput(enabled, valueRange) {
                detectHorizontalDragGestures(
                    onDragEnd = { onValueChangeFinished?.invoke() },
                    onDragCancel = { onValueChangeFinished?.invoke() },
                ) { change, _ ->
                    change.consume()
                    updateAt(change.position.x)
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxWidth().height(16.dp)) {
            val cy = size.height / 2f
            val trackH = 4.dp.toPx()
            val radius = CornerRadius(trackH / 2f, trackH / 2f)
            drawRoundRect(
                color = trackColor,
                topLeft = Offset(0f, cy - trackH / 2f),
                size = Size(size.width, trackH),
                cornerRadius = radius,
            )
            val fillW = size.width * fraction
            if (fillW > 0f) {
                drawRoundRect(
                    color = activeColor,
                    topLeft = Offset(0f, cy - trackH / 2f),
                    size = Size(fillW, trackH),
                    cornerRadius = radius,
                )
            }
            val thumbR = 7.dp.toPx()
            drawCircle(
                color = Color.White,
                radius = thumbR,
                center = Offset(fillW.coerceIn(thumbR, (size.width - thumbR).coerceAtLeast(thumbR)), cy),
            )
        }
    }
}

class QrMatrix(
    val size: Int,
    private val bits: BooleanArray,
) {
    fun get(x: Int, y: Int): Boolean = bits[y * size + x]
}

expect fun encodeQrMatrix(data: String): QrMatrix?

@Composable
fun QrCodeView(
    data: String,
    modifier: Modifier = Modifier,
    size: Dp = 180.dp,
    foreground: Color = Color(0xFF0E0E10),
    background: Color = Color.White,
) {
    val matrix = remember(data) { encodeQrMatrix(data) }
    val shape = RoundedCornerShape(KitRadius.panel)
    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(background, shape)
            .padding(12.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (matrix != null && matrix.size > 0) {
            Canvas(modifier = Modifier.fillMaxSize()) {
                val cell = minOf(this.size.width, this.size.height) / matrix.size
                val ox = (this.size.width - cell * matrix.size) / 2f
                val oy = (this.size.height - cell * matrix.size) / 2f
                for (y in 0 until matrix.size) {
                    for (x in 0 until matrix.size) {
                        if (matrix.get(x, y)) {
                            drawRect(
                                color = foreground,
                                topLeft = Offset(ox + x * cell, oy + y * cell),
                                size = Size(cell + 0.5f, cell + 0.5f),
                            )
                        }
                    }
                }
            }
        }
    }
}
