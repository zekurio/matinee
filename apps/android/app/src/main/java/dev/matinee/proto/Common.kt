package dev.matinee.proto

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Shared pieces every screen uses, so the screens look like one app. */

/** The Matinee mark: the sun going down behind its horizon bands. */
@Composable
fun MatineeMark(modifier: Modifier = Modifier.size(24.dp)) {
    val path = PathParser().parsePathString(
        "M2.22 15.1A10 10 0 1 1 21.78 15.1ZM2.53 16.2H21.47A10 10 0 0 1 20.77 17.8H3.23A10 10 0 0 1 2.53 16.2ZM4.15 19.2H19.85A10 10 0 0 1 18.38 20.7H5.62A10 10 0 0 1 4.15 19.2Z",
    ).toPath()
    Canvas(modifier) {
        val s = size.minDimension / 24f
        drawContext.transform.scale(s, s, androidx.compose.ui.geometry.Offset.Zero)
        drawPath(path, Brush.verticalGradient(listOf(Brand.Sun, Brand.Dusk, Brand.Horizon), 3f, 20.7f))
    }
}

/** Your own avatar, always in the sunny shape so it never reads as a cast member. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun Avatar(initial: String = "A", size: Dp = 36.dp, imageUrl: String? = null) {
    Box(
        Modifier.size(size).clip(MaterialShapes.Sunny.toShape())
            .background(Brush.linearGradient(listOf(Brand.Sun, Brand.Dusk, Brand.Horizon))),
        contentAlignment = Alignment.Center,
    ) {
        Text(initial, fontFamily = Display, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = Color(0xFF1B1030))
        if (imageUrl != null) {
            coil3.compose.AsyncImage(
                model = Server.url(imageUrl),
                contentDescription = "Your profile",
                contentScale = androidx.compose.ui.layout.ContentScale.Crop,
                modifier = Modifier.matchParentSize(),
            )
        }
    }
}

/** Your avatar from the server: your picture when there is one, else your initial. */
@Composable
fun AccountAvatar(size: Dp = 40.dp) {
    androidx.compose.runtime.LaunchedEffect(Unit) { Account.ensure() }
    val me = Account.me
    Avatar(initial = me?.initial ?: "", size = size, imageUrl = me?.avatarUrl)
}

/** People (cast, party guests) are always in the 9-sided cookie shape. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun PersonFace(art: ArtKind, size: Dp) {
    Box(Modifier.size(size).clip(MaterialShapes.Cookie9Sided.toShape())) { Art(art) }
}

/** A row heading with a trailing arrow. */
@Composable
fun SectionHeader(title: String, modifier: Modifier = Modifier, onMore: (() -> Unit)? = {}) {
    Row(
        modifier.fillMaxWidth().height(48.dp).padding(start = 16.dp, end = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(title, style = MaterialTheme.typography.titleLarge)
        if (onMore != null) IconButton(onClick = onMore) { Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "More") }
    }
}

/** Watch progress: flat, with the expressive gap and stop dot. Wavy is only for things in motion. */
@Composable
fun WatchProgress(progress: Float, modifier: Modifier = Modifier, onArt: Boolean = true) {
    LinearProgressIndicator(
        progress = { progress },
        modifier = modifier.fillMaxWidth().height(4.dp),
        color = MaterialTheme.colorScheme.primary,
        trackColor = if (onArt) Color.White.copy(alpha = .3f) else MaterialTheme.colorScheme.secondaryContainer,
        strokeCap = StrokeCap.Round,
        gapSize = 3.dp,
    )
}
