package io.github.zekurio.matinee.ui.media

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.zekurio.matinee.api.Artwork
import io.github.zekurio.matinee.api.ArtworkSize
import io.github.zekurio.matinee.api.Availability
import io.github.zekurio.matinee.api.CatalogTitleSummary
import io.github.zekurio.matinee.api.MediaItem
import io.github.zekurio.matinee.api.TitleSummary
import io.github.zekurio.matinee.ui.kit.FilledBadge
import io.github.zekurio.matinee.ui.kit.KitBadge
import io.github.zekurio.matinee.ui.kit.KitIcon
import io.github.zekurio.matinee.ui.kit.KitRadius
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.github.zekurio.matinee.ui.kit.SectionHeader
import io.github.zekurio.matinee.ui.kit.WatchProgressBar
import io.github.zekurio.matinee.ui.kit.WatchedBadge
import io.github.zekurio.matinee.ui.tv.TvFocusSurface
import io.github.zekurio.matinee.ui.tv.TvMetrics

@Composable
fun PosterCard(
    title: String,
    artwork: Artwork?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    watched: Boolean = false,
    favorite: Boolean = false,
    badge: String? = null,
    width: Dp = 124.dp,
    localImagePath: String? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(KitRadius.panel)
    Column(
        modifier = modifier
            .width(width)
            .clip(shape)
            .clickable(onClick = onClick),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(shape)
                .border(1.dp, colors.borderSubtle, shape),
        ) {
            MatineeArtwork(
                artwork = artwork,
                localFilePath = localImagePath,
                size = ArtworkSize.MEDIUM,
                contentDescription = title,
                modifier = Modifier.fillMaxSize(),
            )
            if (watched) {
                WatchedBadge(
                    modifier = Modifier.align(Alignment.TopEnd).padding(6.dp),
                )
            }
            if (favorite) {
                Box(
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(6.dp)
                        .size(22.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.55f)),
                    contentAlignment = Alignment.Center,
                ) {
                    KitIcon(icon = Lucide.heart, tint = colors.accent, size = 12.dp)
                }
            }
            if (!badge.isNullOrBlank()) {
                Box(modifier = Modifier.align(Alignment.BottomStart).padding(6.dp)) {
                    KitBadge(label = badge)
                }
            }
        }
        BasicText(
            text = title,
            style = text.px13.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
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
}

@Composable
fun TitlePosterCard(
    title: TitleSummary,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp = 124.dp,
) {
    PosterCard(
        title = title.name,
        artwork = title.images.poster,
        onClick = onClick,
        modifier = modifier,
        subtitle = title.year?.toString(),
        watched = title.watched,
        favorite = title.favorite,
        width = width,
    )
}

@Composable
fun CatalogPosterCard(
    item: CatalogTitleSummary,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    width: Dp = 124.dp,
) {
    val colors = MatineeTheme.colors
    val strings = MatineeTheme.strings
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(KitRadius.panel)
    val avail = availabilityBadgeOf(item.availability, colors, strings)

    Column(
        modifier = modifier
            .width(width)
            .clip(shape)
            .clickable(onClick = onClick),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(2f / 3f)
                .clip(shape)
                .border(1.dp, colors.borderSubtle, shape),
        ) {
            MatineeArtwork(
                artwork = item.poster,
                size = ArtworkSize.MEDIUM,
                contentDescription = item.name,
                modifier = Modifier.fillMaxSize(),
            )
            if (avail != null) {
                Box(modifier = Modifier.align(Alignment.TopEnd).padding(6.dp)) {
                    FilledBadge(label = avail.first, fill = avail.second, ink = avail.third)
                }
            }
        }
        BasicText(
            text = item.name,
            style = text.px13.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        item.year?.let { y ->
            BasicText(
                text = y.toString(),
                style = text.xs.copy(color = colors.mutedForeground),
                maxLines = 1,
            )
        }
    }
}

private fun availabilityBadgeOf(
    availability: Availability,
    colors: io.github.zekurio.matinee.ui.kit.KitColors,
    strings: io.github.zekurio.matinee.l10n.AppStrings,
): Triple<String, Color, Color>? = when (availability.state) {
    "available", "here" -> Triple(strings.webCatalogBadgeHere, colors.success, Color.White)
    "asked", "requested" -> Triple(strings.webCatalogStateAsked, colors.info, Color.White)
    "coming", "partial" -> Triple(strings.webCatalogStateComing, colors.warning, Color(0xFF0E0E10))
    "declined", "unavailable" -> Triple(strings.webCatalogStateUnavailable, colors.danger, Color.White)
    else -> null
}

@Composable
fun WideMediaCard(
    title: String,
    subtitle: String?,
    artwork: Artwork?,
    progress: Float?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    badge: String? = null,
    width: Dp = 228.dp,
    localImagePath: String? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val shape = RoundedCornerShape(KitRadius.panel)
    Column(
        modifier = modifier
            .width(width)
            .clip(shape)
            .clickable(onClick = onClick),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(shape)
                .border(1.dp, colors.borderSubtle, shape),
        ) {
            MatineeArtwork(
                artwork = artwork,
                localFilePath = localImagePath,
                size = ArtworkSize.MEDIUM,
                contentDescription = title,
                modifier = Modifier.fillMaxSize(),
            )
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0.55f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.65f),
                        ),
                    ),
            )
            if (!badge.isNullOrBlank()) {
                Box(modifier = Modifier.align(Alignment.TopStart).padding(6.dp)) {
                    KitBadge(label = badge)
                }
            }
            if (progress != null && progress > 0.01f) {
                WatchProgressBar(
                    progress = progress,
                    modifier = Modifier.align(Alignment.BottomCenter),
                )
            }
        }
        BasicText(
            text = title,
            style = text.px13.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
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
}

fun progressFractionOf(item: MediaItem): Float? {
    val p = item.progress ?: return null
    val dur = item.durationSeconds ?: return null
    if (dur <= 0.0) return null
    return (p.positionSeconds / dur).toFloat().coerceIn(0f, 1f)
}

@Composable
fun PersonChipCard(
    name: String,
    role: String?,
    portrait: Artwork?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Column(
        modifier = modifier
            .width(88.dp)
            .clickable(onClick = onClick),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(
            modifier = Modifier
                .size(68.dp)
                .clip(CircleShape)
                .border(1.dp, colors.borderSubtle, CircleShape),
        ) {
            MatineeArtwork(
                artwork = portrait,
                size = ArtworkSize.SMALL,
                fallbackIcon = Lucide.userRound,
                contentDescription = name,
                modifier = Modifier.fillMaxSize(),
            )
        }
        BasicText(
            text = name,
            style = text.xs.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (!role.isNullOrBlank()) {
            BasicText(
                text = role,
                style = text.xs.copy(color = colors.mutedForeground),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun <T> MediaRail(
    title: String,
    items: List<T>,
    key: (T) -> Any,
    modifier: Modifier = Modifier,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    itemContent: @Composable (T) -> Unit,
) {
    if (items.isEmpty()) return
    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        SectionHeader(
            title = title,
            actionLabel = actionLabel,
            onAction = onAction,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(items = items, key = key) { item ->
                itemContent(item)
            }
        }
    }
}

@Composable
fun TvPosterCard(
    title: String,
    subtitle: String?,
    artwork: Artwork?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    watched: Boolean = false,
    badge: String? = null,
    onFocused: (() -> Unit)? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Column(
        modifier = modifier.width(TvMetrics.posterWidth),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        TvFocusSurface(
            onActivate = onClick,
            onFocused = onFocused,
            modifier = Modifier.fillMaxWidth().aspectRatio(2f / 3f),
        ) { _ ->
            MatineeArtwork(
                artwork = artwork,
                size = ArtworkSize.MEDIUM,
                contentDescription = title,
                modifier = Modifier.fillMaxSize(),
            )
            if (watched) {
                WatchedBadge(modifier = Modifier.align(Alignment.TopEnd).padding(6.dp))
            }
            if (!badge.isNullOrBlank()) {
                Box(modifier = Modifier.align(Alignment.BottomStart).padding(6.dp)) {
                    KitBadge(label = badge)
                }
            }
        }
        BasicText(
            text = title,
            style = text.px13.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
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
}

@Composable
fun TvWideCard(
    title: String,
    subtitle: String?,
    artwork: Artwork?,
    progress: Float?,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    badge: String? = null,
    onFocused: (() -> Unit)? = null,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    Column(
        modifier = modifier.width(TvMetrics.wideCardWidth),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        TvFocusSurface(
            onActivate = onClick,
            onFocused = onFocused,
            modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f),
        ) { _ ->
            MatineeArtwork(
                artwork = artwork,
                size = ArtworkSize.MEDIUM,
                contentDescription = title,
                modifier = Modifier.fillMaxSize(),
            )
            if (!badge.isNullOrBlank()) {
                Box(modifier = Modifier.align(Alignment.TopStart).padding(6.dp)) {
                    KitBadge(label = badge)
                }
            }
            if (progress != null && progress > 0.01f) {
                WatchProgressBar(progress = progress, modifier = Modifier.align(Alignment.BottomCenter))
            }
        }
        BasicText(
            text = title,
            style = text.px13.copy(fontWeight = FontWeight.Medium, color = colors.foreground),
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
}
