package io.github.zekurio.matinee.ui.kit

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsHoveredAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

enum class ButtonLook {
    PRIMARY,
    OUTLINE,
    SECONDARY,
    GHOST,
    DESTRUCTIVE,
    LINK,
    TINTED,
    SCRIM,
    INVERSE,
}

enum class ButtonSize(
    val height: Dp,
    val horizontalPadding: Dp,
    val iconPadding: Dp,
    val gap: Dp,
    val iconSize: Dp,
    val radius: Dp,
    val isIconOnly: Boolean = false,
) {
    STANDARD(36.dp, 12.dp, 10.dp, 6.dp, 16.dp, KitRadius.control),
    SM(32.dp, 10.dp, 6.dp, 4.dp, 14.dp, KitRadius.md),
    LG(40.dp, 16.dp, 12.dp, 8.dp, 16.dp, KitRadius.control),
    XL(44.dp, 16.dp, 12.dp, 8.dp, 16.dp, KitRadius.control),
    ICON(36.dp, 0.dp, 0.dp, 0.dp, 16.dp, KitRadius.pill, isIconOnly = true),
    ICON_SM(32.dp, 0.dp, 0.dp, 0.dp, 16.dp, KitRadius.pill, isIconOnly = true),
}

@Composable
fun MatineeButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    label: String? = null,
    icon: LucideIcon? = null,
    trailingIcon: LucideIcon? = null,
    look: ButtonLook = ButtonLook.PRIMARY,
    size: ButtonSize = ButtonSize.STANDARD,
    enabled: Boolean = true,
    loading: Boolean = false,
    contentDescription: String? = label,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val hovered by interactionSource.collectIsHoveredAsState()
    val focused by interactionSource.collectIsFocusedAsState()
    val hot = hovered || focused
    val active = enabled && !loading

    val targetBg = when (look) {
        ButtonLook.PRIMARY -> when {
            pressed -> colors.accentActive
            hot -> colors.accentHover
            else -> colors.accent
        }
        ButtonLook.OUTLINE -> when {
            pressed -> colors.foreground.copy(alpha = 0.10f)
            hot -> colors.foreground.copy(alpha = 0.06f)
            else -> Color.Transparent
        }
        ButtonLook.SECONDARY -> when {
            pressed -> lerp(colors.secondary, colors.foreground, 0.14f)
            hot -> lerp(colors.secondary, colors.foreground, 0.08f)
            else -> colors.secondary
        }
        ButtonLook.GHOST -> when {
            pressed -> colors.foreground.copy(alpha = 0.10f)
            hot -> colors.foreground.copy(alpha = 0.06f)
            else -> Color.Transparent
        }
        ButtonLook.DESTRUCTIVE -> {
            val baseAlpha = if (colors.isDark) 0.20f else 0.10f
            val a = when {
                pressed -> baseAlpha + 0.15f
                hot -> baseAlpha + 0.10f
                else -> baseAlpha
            }
            colors.danger.copy(alpha = a.coerceAtMost(1f))
        }
        ButtonLook.LINK -> Color.Transparent
        ButtonLook.TINTED -> colors.foreground.copy(alpha = if (pressed || hot) 0.24f else 0.15f)
        ButtonLook.SCRIM -> Color.White.copy(alpha = if (pressed || hot) 0.26f else 0.18f)
            .compositeOver(Color(0x66000000))
        ButtonLook.INVERSE -> when {
            pressed -> lerp(Color.White, Color(0xFF0E0E10), 0.14f)
            hot -> lerp(Color.White, Color(0xFF0E0E10), 0.07f)
            else -> Color.White
        }
    }

    val targetInk = when (look) {
        ButtonLook.PRIMARY -> colors.accentForeground
        ButtonLook.OUTLINE, ButtonLook.SECONDARY, ButtonLook.TINTED -> colors.foreground
        ButtonLook.GHOST -> if (hot || pressed) colors.foreground else colors.foreground.copy(alpha = 0.75f)
        ButtonLook.DESTRUCTIVE -> colors.danger
        ButtonLook.LINK -> colors.accent
        ButtonLook.SCRIM -> Color.White
        ButtonLook.INVERSE -> Color(0xFF0E0E10)
    }

    val borderColor: Color? = when (look) {
        ButtonLook.OUTLINE -> if (hot || pressed) colors.inputHover else colors.inputBorder
        ButtonLook.TINTED -> colors.hairline
        ButtonLook.SCRIM -> Color.White.copy(alpha = 0.15f)
        else -> null
    }

    val duration = if (pressed) KitMotion.pressMs else KitMotion.releaseMs
    val bg by animateColorAsState(targetBg, tween(duration))
    val ink by animateColorAsState(targetInk, tween(KitMotion.colorMs))

    val shape = if (size.radius >= 900.dp) CircleShape else RoundedCornerShape(size.radius)
    val style = (if (size == ButtonSize.SM) text.px13 else text.sm).copy(
        fontWeight = FontWeight.Medium,
        color = ink,
        textDecoration = if (look == ButtonLook.LINK && hot) TextDecoration.Underline else TextDecoration.None,
    )

    val boxModifier = modifier
        .alpha(if (active) 1f else 0.5f)
        .then(if (size.isIconOnly) Modifier.size(size.height) else Modifier.height(size.height))
        .then(if (focused) Modifier.border(2.dp, colors.accent, shape) else Modifier)
        .clip(shape)
        .background(bg, shape)
        .then(if (borderColor != null) Modifier.border(1.dp, borderColor, shape) else Modifier)
        .clickable(
            enabled = active,
            interactionSource = interactionSource,
            indication = null,
            role = Role.Button,
            onClick = onClick,
        )

    Box(
        modifier = boxModifier,
        contentAlignment = Alignment.Center,
    ) {
        val pad = if (size.isIconOnly) {
            PaddingValues(0.dp)
        } else {
            PaddingValues(
                start = if (icon != null) size.iconPadding else size.horizontalPadding,
                end = if (trailingIcon != null) size.iconPadding else size.horizontalPadding,
            )
        }
        Row(
            modifier = Modifier.padding(pad),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(size.gap),
        ) {
            if (loading) {
                Spinner(size = size.iconSize, color = ink)
            } else if (icon != null) {
                KitIcon(icon = icon, contentDescription = if (label == null) contentDescription else null, tint = ink, size = size.iconSize)
            }
            if (label != null) {
                BasicText(
                    text = label,
                    style = style,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (!loading && trailingIcon != null) {
                KitIcon(icon = trailingIcon, contentDescription = null, tint = ink, size = size.iconSize)
            }
        }
    }
}

@Composable
fun RoundIconButton(
    icon: LucideIcon,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    contentDescription: String? = null,
    size: Dp = 44.dp,
    iconSize: Dp = 20.dp,
    enabled: Boolean = true,
    tint: Color = MatineeTheme.colors.foreground,
    background: Color = MatineeTheme.colors.secondary,
) {
    val colors = MatineeTheme.colors
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val hovered by interactionSource.collectIsHoveredAsState()
    val focused by interactionSource.collectIsFocusedAsState()

    val fill = when {
        pressed -> lerp(background, colors.foreground, 0.12f)
        hovered || focused -> lerp(background, colors.foreground, 0.08f)
        else -> background
    }

    Box(
        modifier = modifier
            .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
            .clickable(
                enabled = enabled,
                interactionSource = interactionSource,
                indication = null,
                role = Role.Button,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .size(size)
                .then(if (focused) Modifier.border(2.dp, colors.accent, CircleShape) else Modifier)
                .clip(CircleShape)
                .background(fill, CircleShape)
                .alpha(if (enabled) 1f else 0.4f),
            contentAlignment = Alignment.Center,
        ) {
            KitIcon(icon = icon, contentDescription = contentDescription, tint = tint, size = iconSize)
        }
    }
}

@Composable
fun PageBarButton(
    icon: LucideIcon,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    contentDescription: String? = null,
    count: Int = 0,
    enabled: Boolean = true,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val interactionSource = remember { MutableInteractionSource() }
    val pressed by interactionSource.collectIsPressedAsState()
    val focused by interactionSource.collectIsFocusedAsState()

    Box(
        modifier = modifier
            .size(48.dp)
            .then(if (focused) Modifier.border(2.dp, colors.accent, CircleShape) else Modifier)
            .clip(CircleShape)
            .clickable(
                enabled = enabled,
                interactionSource = interactionSource,
                indication = null,
                role = Role.Button,
                onClick = onClick,
            ),
        contentAlignment = Alignment.Center,
    ) {
        KitIcon(
            icon = icon,
            contentDescription = contentDescription,
            size = 24.dp,
            tint = if (pressed) colors.mutedForeground else colors.foreground,
        )
        if (count > 0) {
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 6.dp, end = 6.dp)
                    .widthIn(min = 16.dp)
                    .height(16.dp)
                    .clip(CircleShape)
                    .background(colors.accent)
                    .padding(horizontal = 4.dp),
                contentAlignment = Alignment.Center,
            ) {
                BasicText(
                    text = count.toString(),
                    style = text.px11.copy(fontWeight = FontWeight.SemiBold, color = colors.accentForeground),
                )
            }
        }
    }
}
