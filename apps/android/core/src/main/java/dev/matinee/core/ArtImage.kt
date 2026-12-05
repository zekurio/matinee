package dev.matinee.core

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import coil3.compose.AsyncImage

/**
 * An artwork image over its average colour, so the space is never blank while it loads.
 * [fallback] fills it when there's no artwork or no blurhash; an app passes its theme's.
 */
@Composable
fun ArtImage(
    artwork: Artwork?,
    modifier: Modifier = Modifier,
    size: String = "small",
    contentScale: ContentScale = ContentScale.Crop,
    contentDescription: String? = null,
    fallback: Color = MatineePalette.SurfaceContainerHigh,
) {
    Box(modifier.background(artwork?.average ?: fallback)) {
        if (artwork != null) {
            AsyncImage(
                model = Server.artwork(artwork.id, size),
                contentDescription = contentDescription,
                contentScale = contentScale,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

private const val BASE83 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#\$%*+,-.:;=?@[]^_{|}~"

/** Characters 2 to 5 of a blurhash hold the average colour as a base-83 sRGB integer. */
fun blurhashAverage(hash: String): Color? {
    if (hash.length < 6) return null
    var value = 0
    for (c in hash.substring(2, 6)) {
        val digit = BASE83.indexOf(c)
        if (digit < 0) return null
        value = value * 83 + digit
    }
    return Color(0xFF000000.toInt() or value)
}
