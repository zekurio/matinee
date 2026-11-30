package io.github.zekurio.matinee.ui.kit

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

private val vectorCache = mutableMapOf<String, ImageVector>()

fun LucideIcon.toImageVector(strokeWidth: Float = 2f): ImageVector {
    val key = "$name:$filled:$strokeWidth"
    vectorCache[key]?.let { return it }
    val vector = ImageVector.Builder(
        name = name,
        defaultWidth = 24.dp,
        defaultHeight = 24.dp,
        viewportWidth = 24f,
        viewportHeight = 24f,
    ).apply {
        val fillBrush = if (filled) SolidColor(Color.White) else null
        val strokeBrush = SolidColor(Color.White)
        for (d in paths) {
            addPath(
                pathData = addPathNodes(d),
                fill = fillBrush,
                stroke = strokeBrush,
                strokeLineWidth = strokeWidth,
                strokeLineCap = StrokeCap.Round,
                strokeLineJoin = StrokeJoin.Round,
            )
        }
    }.build()
    vectorCache[key] = vector
    return vector
}

@Composable
fun KitIcon(
    icon: LucideIcon,
    contentDescription: String? = null,
    modifier: Modifier = Modifier,
    tint: Color = MatineeTheme.colors.foreground,
    size: Dp = 20.dp,
    strokeWidth: Float = 2f,
) {
    val vector = remember(icon, strokeWidth) { icon.toImageVector(strokeWidth) }
    Image(
        imageVector = vector,
        contentDescription = contentDescription,
        colorFilter = ColorFilter.tint(tint),
        modifier = modifier.size(size),
    )
}
