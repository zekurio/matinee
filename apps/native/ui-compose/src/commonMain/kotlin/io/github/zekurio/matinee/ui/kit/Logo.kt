package io.github.zekurio.matinee.ui.kit

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

@Composable
fun Logo(
    modifier: Modifier = Modifier,
    height: Dp = 24.dp,
    ink: Color = MatineeTheme.colors.foreground,
    isDark: Boolean = MatineeTheme.colors.isDark,
) {
    val markPath = remember { PathParser().parsePathString(LogoArt.markPath).toPath() }
    val wordPath = remember { PathParser().parsePathString(LogoArt.wordPath).toPath() }
    val stops = if (isDark) LogoArt.darkSunset else LogoArt.lightSunset
    val totalHeight = height * (1f + LogoArt.depth)
    val totalWidth = height * LogoArt.aspect

    Canvas(modifier = modifier.size(width = totalWidth, height = totalHeight)) {
        val sx = size.width / LogoArt.viewWidth
        val sy = size.height / LogoArt.viewHeight
        val scale = minOf(sx, sy)
        withTransform({
            scale(scale, scale, pivot = Offset.Zero)
        }) {
            withTransform({
                translate(LogoArt.markTx, LogoArt.markTy)
                scale(LogoArt.markScale, LogoArt.markScale, pivot = Offset.Zero)
            }) {
                val gradient = Brush.verticalGradient(
                    colors = stops,
                    startY = LogoArt.markGradY1,
                    endY = LogoArt.markGradY2,
                )
                drawPath(path = markPath, brush = gradient)
            }
            withTransform({
                translate(LogoArt.wordX, 0f)
            }) {
                drawPath(path = wordPath, color = ink)
            }
        }
    }
}

@Composable
fun MatineeWordmark(
    modifier: Modifier = Modifier,
    height: Dp = 24.dp,
    ink: Color = MatineeTheme.colors.foreground,
    isDark: Boolean = MatineeTheme.colors.isDark,
) = Logo(modifier = modifier, height = height, ink = ink, isDark = isDark)

@Composable
fun LogoMark(
    modifier: Modifier = Modifier,
    size: Dp = 24.dp,
    isDark: Boolean = MatineeTheme.colors.isDark,
) {
    val markPath = remember { PathParser().parsePathString(LogoArt.markPath).toPath() }
    val stops = if (isDark) LogoArt.darkSunset else LogoArt.lightSunset

    Canvas(modifier = modifier.size(size)) {
        val scale = minOf(this.size.width, this.size.height) / 24f
        withTransform({
            scale(scale, scale, pivot = Offset.Zero)
        }) {
            val gradient = Brush.verticalGradient(
                colors = stops,
                startY = LogoArt.markGradY1,
                endY = LogoArt.markGradY2,
            )
            drawPath(path = markPath, brush = gradient)
        }
    }
}
