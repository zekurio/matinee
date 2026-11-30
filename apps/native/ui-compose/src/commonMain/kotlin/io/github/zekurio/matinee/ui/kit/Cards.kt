package io.github.zekurio.matinee.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.navigation.HandsetTab

@Composable
fun KitCard(
    modifier: Modifier = Modifier,
    padding: Dp = 16.dp,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MatineeTheme.colors
    val shape = RoundedCornerShape(KitRadius.panel)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.card, shape)
            .border(1.dp, colors.border, shape)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        content = content,
    )
}

@Composable
fun KitPanel(
    modifier: Modifier = Modifier,
    padding: Dp = 16.dp,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = MatineeTheme.colors
    val shape = RoundedCornerShape(KitRadius.panel)
    Column(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.surface, shape)
            .border(1.dp, colors.borderSubtle, shape)
            .padding(padding),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        content = content,
    )
}

@Composable
fun PageHeader(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    onBack: (() -> Unit)? = null,
    trailing: @Composable RowScope.() -> Unit = {},
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (onBack != null) {
            MatineeButton(
                onClick = onBack,
                icon = Lucide.arrowLeft,
                look = ButtonLook.GHOST,
                size = ButtonSize.ICON,
            )
        }
        Column(modifier = Modifier.weight(1f)) {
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
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            content = trailing,
        )
    }
}

@Composable
fun SectionHeader(
    title: String,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    count: Int? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        BasicText(
            text = title,
            style = text.base.copy(fontWeight = FontWeight.SemiBold, color = colors.foreground),
            modifier = Modifier.weight(1f),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (count != null) {
            KitBadge(label = count.toString())
        }
        if (actionLabel != null && onAction != null) {
            MatineeButton(
                onClick = onAction,
                label = actionLabel,
                trailingIcon = Lucide.chevronRight,
                look = ButtonLook.GHOST,
                size = ButtonSize.SM,
            )
        }
    }
}

@Composable
fun SettingsRow(
    title: String,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    icon: LucideIcon? = null,
    badge: String? = null,
    destructive: Boolean = false,
    onClick: (() -> Unit)? = null,
    trailing: @Composable (() -> Unit)? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(KitRadius.control)
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(shape)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 12.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (icon != null) {
            KitIcon(
                icon = icon,
                tint = if (destructive) colors.danger else colors.mutedForeground,
                size = 18.dp,
            )
        }
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            BasicText(
                text = title,
                style = text.sm.copy(
                    fontWeight = FontWeight.Medium,
                    color = if (destructive) colors.danger else colors.foreground,
                ),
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
        }
        if (badge != null) {
            KitBadge(label = badge)
        }
        if (trailing != null) {
            trailing()
        } else if (onClick != null) {
            KitIcon(icon = Lucide.chevronRight, tint = colors.mutedForeground, size = 16.dp)
        }
    }
}

@Composable
fun KeyValueRow(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        BasicText(text = label, style = text.sm.copy(color = colors.mutedForeground))
        Spacer(Modifier.width(12.dp))
        BasicText(
            text = value,
            style = text.sm.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun ExpandableText(
    body: String,
    modifier: Modifier = Modifier,
    collapsedLines: Int = 3,
    moreLabel: String = "More",
    lessLabel: String = "Less",
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    var expanded by remember(body) { mutableStateOf(false) }
    var overflowed by remember(body) { mutableStateOf(false) }

    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        BasicText(
            text = body,
            style = text.sm.copy(color = colors.mutedForeground),
            maxLines = if (expanded) Int.MAX_VALUE else collapsedLines,
            overflow = TextOverflow.Ellipsis,
            onTextLayout = { result ->
                if (!expanded) overflowed = result.hasVisualOverflow
            },
        )
        if (overflowed || expanded) {
            BasicText(
                text = if (expanded) lessLabel else moreLabel,
                style = text.xs.copy(fontWeight = FontWeight.SemiBold, color = colors.accent),
                modifier = Modifier.clickable { expanded = !expanded },
            )
        }
    }
}

@Composable
fun HorizontalRule(modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(1.dp)
            .background(MatineeTheme.colors.border),
    )
}

@Composable
fun FilterChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = CircleShape
    Box(
        modifier = modifier
            .clip(shape)
            .background(if (selected) colors.accent else colors.secondary, shape)
            .border(1.dp, if (selected) colors.accent else colors.border, shape)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        BasicText(
            text = label,
            style = text.xs.copy(
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                color = if (selected) colors.accentForeground else colors.foreground,
            ),
            maxLines = 1,
        )
    }
}

@Composable
fun ChipStrip(
    items: List<Pair<String, String>>,
    selectedId: String?,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        for ((id, label) in items) {
            FilterChip(
                label = label,
                selected = id == selectedId,
                onClick = { onSelect(id) },
            )
        }
    }
}

@Composable
fun MeterBar(
    fraction: Float,
    modifier: Modifier = Modifier,
    color: Color = MatineeTheme.colors.accent,
    height: Dp = 6.dp,
) {
    val colors = MatineeTheme.colors
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(CircleShape)
            .background(colors.secondary),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(fraction.coerceIn(0f, 1f))
                .height(height)
                .clip(CircleShape)
                .background(color),
        )
    }
}

/**
 * Handset bottom tab bar (used on both phones and tablets, centered with maxWidth 480.dp,
 * matching Matinee's mobile/tablet navigation layout with no tablet side rail).
 */
@Composable
fun MobileTabBar(
    activeTab: HandsetTab,
    offline: Boolean,
    showExplore: Boolean,
    onSelect: (HandsetTab) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val strings = MatineeTheme.strings

    val tabs = buildList {
        add(Triple(HandsetTab.HOME, strings.tabHome, Lucide.house))
        if (!offline) {
            add(Triple(HandsetTab.MEDIA, strings.tabMedia, Lucide.libraryBig))
        }
        add(Triple(HandsetTab.DOWNLOADS, strings.downloadsTitle, Lucide.download))
        if (!offline && showExplore) {
            add(Triple(HandsetTab.EXPLORE, strings.tabExplore, Lucide.compass))
        }
    }

    Box(
        modifier = modifier
            .fillMaxWidth()
            .background(colors.background)
            .border(width = 1.dp, color = colors.borderSubtle),
        contentAlignment = Alignment.Center,
    ) {
        Row(
            modifier = Modifier
                .widthIn(max = 480.dp)
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.SpaceEvenly,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            for ((tab, label, icon) in tabs) {
                val selected = tab == activeTab
                val ink = if (selected) colors.accent else colors.mutedForeground
                val pillShape = RoundedCornerShape(KitRadius.pill)
                Column(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(KitRadius.control))
                        .clickable { onSelect(tab) }
                        .padding(vertical = 4.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .clip(pillShape)
                            .background(if (selected) colors.accentSurface else Color.Transparent, pillShape)
                            .padding(horizontal = 16.dp, vertical = 4.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        KitIcon(icon = icon, tint = ink, size = 18.dp)
                    }
                    BasicText(
                        text = label,
                        style = text.xs.copy(
                            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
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
