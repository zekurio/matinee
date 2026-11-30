package io.github.zekurio.matinee.ui.kit

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.core.foldSearchText
import kotlin.math.roundToInt

@Composable
fun MatineeTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    placeholder: String? = null,
    error: String? = null,
    leadingIcon: LucideIcon? = null,
    trailing: (@Composable () -> Unit)? = null,
    enabled: Boolean = true,
    singleLine: Boolean = true,
    maxLines: Int = if (singleLine) 1 else 6,
    obscureText: Boolean = false,
    onSubmit: (() -> Unit)? = null,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = if (onSubmit != null) {
        KeyboardActions(onDone = { onSubmit() }, onSearch = { onSubmit() }, onGo = { onSubmit() }, onSend = { onSubmit() })
    } else {
        KeyboardActions.Default
    },
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val interactionSource = remember { MutableInteractionSource() }
    val focused by interactionSource.collectIsFocusedAsState()
    val hasError = !error.isNullOrBlank()
    val shape = RoundedCornerShape(KitRadius.control)
    val borderColor = when {
        hasError -> colors.danger.copy(alpha = 0.6f)
        focused -> colors.accent
        else -> colors.inputBorder
    }
    val ringColor = when {
        hasError -> colors.danger.copy(alpha = 0.20f)
        focused -> colors.accent.copy(alpha = 0.20f)
        else -> Color.Transparent
    }

    Column(modifier = modifier.alpha(if (enabled) 1f else 0.5f)) {
        if (!label.isNullOrBlank()) {
            BasicText(
                text = label,
                style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
                modifier = Modifier.padding(bottom = 8.dp),
            )
        }
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .then(
                    if (ringColor != Color.Transparent) {
                        Modifier.border(3.dp, ringColor, RoundedCornerShape(KitRadius.control + 2.dp)).padding(2.dp)
                    } else {
                        Modifier
                    },
                )
                .defaultMinSize(minHeight = 44.dp)
                .clip(shape)
                .background(colors.field, shape)
                .border(1.dp, borderColor, shape)
                .padding(horizontal = 12.dp, vertical = if (singleLine) 10.dp else 8.dp),
            contentAlignment = if (singleLine) Alignment.CenterStart else Alignment.TopStart,
        ) {
            Row(
                verticalAlignment = if (singleLine) Alignment.CenterVertically else Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (leadingIcon != null) {
                    KitIcon(icon = leadingIcon, tint = colors.mutedForeground, size = 18.dp)
                }
                Box(modifier = Modifier.weight(1f)) {
                    if (value.isEmpty() && !placeholder.isNullOrEmpty()) {
                        BasicText(
                            text = placeholder,
                            style = text.base.copy(color = colors.mutedForeground),
                            maxLines = if (singleLine) 1 else maxLines,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    BasicTextField(
                        value = value,
                        onValueChange = onValueChange,
                        enabled = enabled,
                        singleLine = singleLine,
                        minLines = if (singleLine) 1 else 2,
                        maxLines = maxLines,
                        textStyle = text.base.copy(color = colors.foreground),
                        cursorBrush = SolidColor(colors.accent),
                        visualTransformation = if (obscureText) PasswordVisualTransformation() else VisualTransformation.None,
                        keyboardOptions = keyboardOptions,
                        keyboardActions = keyboardActions,
                        interactionSource = interactionSource,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                if (trailing != null) {
                    trailing()
                }
            }
        }
        if (hasError) {
            BasicText(
                text = error.orEmpty(),
                style = text.xs.copy(color = colors.danger),
                modifier = Modifier.padding(top = 6.dp),
            )
        }
    }
}

@Composable
fun SearchPill(
    value: String,
    onValueChange: (String) -> Unit,
    placeholder: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
    onSubmit: () -> Unit = {},
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(KitRadius.pill)
    val fill = colors.foreground.copy(alpha = 0.06f)
    val border = colors.foreground.copy(alpha = 0.12f)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .height(44.dp)
            .clip(shape)
            .background(fill, shape)
            .border(1.dp, border, shape)
            .padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(36.dp)
                .clip(CircleShape)
                .clickable(onClick = onBack, role = Role.Button),
            contentAlignment = Alignment.Center,
        ) {
            KitIcon(icon = Lucide.arrowLeft, tint = colors.foreground, size = 18.dp)
        }
        Box(
            modifier = Modifier.weight(1f).padding(horizontal = 4.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            if (value.isEmpty()) {
                BasicText(
                    text = placeholder,
                    style = text.base.copy(color = colors.mutedForeground),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = text.base.copy(color = colors.foreground),
                cursorBrush = SolidColor(colors.accent),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { onSubmit() }),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (value.isNotEmpty()) {
            Box(
                modifier = Modifier
                    .size(36.dp)
                    .clip(CircleShape)
                    .clickable(onClick = { onValueChange("") }, role = Role.Button),
                contentAlignment = Alignment.Center,
            ) {
                KitIcon(icon = Lucide.x, tint = colors.mutedForeground, size = 16.dp)
            }
        }
    }
}

@Composable
fun MatineeSwitch(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val colors = MatineeTheme.colors
    val trackColor by animateColorAsState(
        targetValue = if (checked) colors.accent else colors.inputHover,
        animationSpec = tween(KitMotion.colorMs),
    )
    val thumbColor by animateColorAsState(
        targetValue = if (checked) colors.accentForeground else colors.foreground,
        animationSpec = tween(KitMotion.colorMs),
    )
    val thumbOffset by animateDpAsState(
        targetValue = if (checked) 20.dp else 0.dp,
        animationSpec = tween(KitMotion.enterMs, easing = KitMotion.easing),
    )

    Box(
        modifier = modifier
            .alpha(if (enabled) 1f else 0.5f)
            .size(width = 64.dp, height = 48.dp)
            .clickable(enabled = enabled, role = Role.Switch) { onCheckedChange(!checked) },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(width = 52.dp, height = 32.dp)
                .clip(CircleShape)
                .background(trackColor, CircleShape)
                .padding(horizontal = 4.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            Box(
                modifier = Modifier
                    .offset(x = thumbOffset)
                    .size(24.dp)
                    .clip(CircleShape)
                    .background(thumbColor, CircleShape),
            )
        }
    }
}

@Composable
fun MatineeCheckbox(
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val colors = MatineeTheme.colors
    val shape = RoundedCornerShape(5.dp)
    Box(
        modifier = modifier
            .alpha(if (enabled) 1f else 0.5f)
            .size(38.dp)
            .clickable(enabled = enabled, role = Role.Checkbox) { onCheckedChange(!checked) },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(18.dp)
                .clip(shape)
                .background(if (checked) colors.accent else Color.Transparent, shape)
                .border(1.5.dp, if (checked) colors.accent else colors.inputHover, shape),
            contentAlignment = Alignment.Center,
        ) {
            if (checked) {
                KitIcon(icon = Lucide.check, tint = colors.accentForeground, size = 14.dp, strokeWidth = 3f)
            }
        }
    }
}

@Composable
fun RadioRow(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    detail: String? = null,
    enabled: Boolean = true,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val shape = RoundedCornerShape(KitRadius.control)

    Row(
        modifier = modifier
            .fillMaxWidth()
            .defaultMinSize(minHeight = 48.dp)
            .clip(shape)
            .background(if (pressed) colors.foreground.copy(alpha = 0.10f) else Color.Transparent)
            .clickable(enabled = enabled, interactionSource = interactionSource, indication = null, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 10.dp)
            .alpha(if (enabled) 1f else 0.5f),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(18.dp)
                .border(if (selected) 1.5.dp else 1.dp, if (selected) colors.accent else colors.inputHover, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            if (selected) {
                Box(modifier = Modifier.size(9.dp).clip(CircleShape).background(colors.accent))
            }
        }
        Column(modifier = Modifier.weight(1f)) {
            BasicText(text = label, style = text.base.copy(color = colors.foreground))
            if (!detail.isNullOrBlank()) {
                BasicText(text = detail, style = text.sm.copy(color = colors.mutedForeground))
            }
        }
    }
}

@Composable
fun ChoiceChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    count: Int? = null,
    enabled: Boolean = true,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = CircleShape
    val bg = if (selected) colors.foreground else Color.Transparent
    val ink = if (selected) colors.background else colors.foreground.copy(alpha = 0.85f)
    val borderColor = if (selected) colors.foreground else colors.foreground.copy(alpha = 0.15f)

    Row(
        modifier = modifier
            .defaultMinSize(minHeight = 40.dp)
            .alpha(if (enabled) 1f else 0.5f)
            .clip(shape)
            .background(bg, shape)
            .border(1.dp, borderColor, shape)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        BasicText(
            text = label,
            style = text.px13.copy(fontWeight = FontWeight.Medium, color = ink),
            maxLines = 1,
        )
        if (count != null) {
            BasicText(
                text = count.toString(),
                style = text.xs.copy(color = ink.copy(alpha = 0.7f)),
                maxLines = 1,
            )
        }
    }
}

@Composable
fun MatineeSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    modifier: Modifier = Modifier,
    valueRange: ClosedFloatingPointRange<Float> = 0f..1f,
    onValueChangeFinished: () -> Unit = {},
) {
    val colors = MatineeTheme.colors
    var widthPx by remember { mutableFloatStateOf(1f) }
    val span = (valueRange.endInclusive - valueRange.start).coerceAtLeast(0.0001f)
    val fraction = ((value - valueRange.start) / span).coerceIn(0f, 1f)

    fun setFromX(x: Float) {
        val f = (x / widthPx).coerceIn(0f, 1f)
        onValueChange(valueRange.start + f * span)
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(36.dp)
            .onSizeChanged { widthPx = it.width.toFloat().coerceAtLeast(1f) }
            .pointerInput(valueRange) {
                detectTapGestures { offset ->
                    setFromX(offset.x)
                    onValueChangeFinished()
                }
            }
            .pointerInput(valueRange) {
                detectHorizontalDragGestures(
                    onDragEnd = onValueChangeFinished,
                    onDragCancel = onValueChangeFinished,
                ) { change, _ ->
                    change.consume()
                    setFromX(change.position.x)
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(modifier = Modifier.fillMaxWidth().height(24.dp)) {
            val cy = size.height / 2f
            val thumbR = 10.dp.toPx()
            val trackH = 4.dp.toPx()
            val startX = thumbR
            val endX = (size.width - thumbR).coerceAtLeast(startX)
            val thumbX = startX + (endX - startX) * fraction
            drawLine(colors.muted, Offset(0f, cy), Offset(size.width, cy), strokeWidth = trackH, cap = StrokeCap.Round)
            drawLine(colors.accent, Offset(0f, cy), Offset(thumbX, cy), strokeWidth = trackH, cap = StrokeCap.Round)
            drawCircle(Color.White, radius = thumbR, center = Offset(thumbX, cy))
            drawCircle(colors.accent, radius = thumbR, center = Offset(thumbX, cy), style = androidx.compose.ui.graphics.drawscope.Stroke(width = 1.5.dp.toPx()))
        }
    }
}

data class MultiSelectOption(
    val id: String,
    val label: String,
    val count: Int? = null,
)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MultiSelect(
    options: List<MultiSelectOption>,
    selected: Set<String>,
    onToggle: (String) -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    var query by remember { mutableStateOf("") }
    var expanded by remember { mutableStateOf(false) }

    val filtered = remember(options, query) {
        if (query.isBlank()) options
        else {
            val needle = foldSearchText(query)
            options.filter { foldSearchText(it.label).contains(needle) }
        }
    }

    Column(modifier = modifier.fillMaxWidth()) {
        val shape = RoundedCornerShape(KitRadius.control)
        FlowRow(
            modifier = Modifier
                .fillMaxWidth()
                .defaultMinSize(minHeight = 44.dp)
                .clip(shape)
                .background(colors.field, shape)
                .border(1.dp, if (expanded) colors.accent else colors.inputBorder, shape)
                .clickable { expanded = !expanded }
                .padding(horizontal = 8.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            for (opt in options.filter { it.id in selected }) {
                Row(
                    modifier = Modifier
                        .height(28.dp)
                        .clip(RoundedCornerShape(6.dp))
                        .background(colors.secondary)
                        .padding(start = 8.dp, end = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    BasicText(opt.label, style = text.px13.copy(fontWeight = FontWeight.Medium, color = colors.foreground))
                    Box(
                        modifier = Modifier
                            .size(22.dp)
                            .clip(CircleShape)
                            .clickable { onToggle(opt.id) },
                        contentAlignment = Alignment.Center,
                    ) {
                        KitIcon(Lucide.x, size = 12.dp, tint = colors.mutedForeground)
                    }
                }
            }
            Box(
                modifier = Modifier.weight(1f, fill = false).height(28.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (query.isEmpty() && selected.isEmpty()) {
                    BasicText(placeholder, style = text.sm.copy(color = colors.mutedForeground))
                }
                BasicTextField(
                    value = query,
                    onValueChange = {
                        query = it
                        expanded = true
                    },
                    singleLine = true,
                    textStyle = text.sm.copy(color = colors.foreground),
                    cursorBrush = SolidColor(colors.accent),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        if (expanded) {
            Spacer(Modifier.height(6.dp))
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 220.dp)
                    .clip(RoundedCornerShape(KitRadius.panel))
                    .background(colors.popover)
                    .border(1.dp, colors.hairline, RoundedCornerShape(KitRadius.panel))
                    .verticalScroll(rememberScrollState())
                    .padding(4.dp),
            ) {
                for (opt in filtered) {
                    val isSel = opt.id in selected
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .clickable { onToggle(opt.id) }
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        BasicText(
                            text = opt.label,
                            style = text.sm.copy(color = colors.foreground),
                            modifier = Modifier.weight(1f),
                        )
                        if (opt.count != null) {
                            BasicText(opt.count.toString(), style = text.xs.copy(color = colors.mutedForeground))
                        }
                        if (isSel) {
                            KitIcon(Lucide.check, tint = colors.accent, size = 16.dp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun IntRangeSelector(
    label: String,
    minValue: Int,
    maxValue: Int,
    selectedMin: Int?,
    selectedMax: Int?,
    onChange: (Int?, Int?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val curMin = (selectedMin ?: minValue).coerceIn(minValue, maxValue)
    val curMax = (selectedMax ?: maxValue).coerceIn(curMin, maxValue)
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            BasicText(label, style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground))
            BasicText("$curMin – $curMax", style = text.px13.copy(color = colors.mutedForeground))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            MatineeSlider(
                value = curMin.toFloat(),
                onValueChange = { v ->
                    val nextMin = v.roundToInt().coerceIn(minValue, curMax)
                    onChange(if (nextMin == minValue) null else nextMin, selectedMax)
                },
                valueRange = minValue.toFloat()..maxValue.toFloat(),
                modifier = Modifier.weight(1f),
            )
            MatineeSlider(
                value = curMax.toFloat(),
                onValueChange = { v ->
                    val nextMax = v.roundToInt().coerceIn(curMin, maxValue)
                    onChange(selectedMin, if (nextMax == maxValue) null else nextMax)
                },
                valueRange = minValue.toFloat()..maxValue.toFloat(),
                modifier = Modifier.weight(1f),
            )
        }
    }
}
