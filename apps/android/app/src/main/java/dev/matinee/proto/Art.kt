package dev.matinee.proto

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import kotlin.math.min

/**
 * Placeholder key art for invented titles, drawn from the logo's sun and
 * horizon bands. No real titles or images anywhere in the prototype.
 */
enum class ArtKind { Sun, Sea, Static, North, Comet, Garden, Neon, Dune, Room, Ice }

@Composable
fun Art(kind: ArtKind, modifier: Modifier = Modifier) {
    Canvas(modifier.fillMaxSize().clipToBounds()) { draw(kind) }
}

private fun DrawScope.vertical(vararg stops: Pair<Float, Color>) =
    drawRect(Brush.verticalGradient(colorStops = stops))

private fun DrawScope.glow(color: Color, center: Offset, radius: Float) =
    drawCircle(Brush.radialGradient(listOf(color, color.copy(alpha = 0f)), center, radius), radius, center)

private fun DrawScope.draw(kind: ArtKind) {
    val w = size.width
    val h = size.height
    val m = min(w, h)
    when (kind) {
        ArtKind.Sun -> {
            vertical(0f to Color(0xFF3A1F4A), .55f to Color(0xFFC2475A), .72f to Color(0xFFF59A52), .721f to Color(0xFF2A1410), 1f to Color(0xFF1A0C08))
            val c = Offset(w / 2, h * .70f)
            drawCircle(Color(0xFFFFB45E), m * .26f, c)
            drawCircle(Color(0xFFFFE2A8), m * .17f, c)
            drawRect(Color(0xFF2A1410), Offset(0f, h * .72f), Size(w, h * .28f))
            var y = h * .76f
            while (y < h) { drawRect(Color(0x55FFB45E), Offset(0f, y), Size(w, 3f)); y += h * .045f }
        }
        ArtKind.Sea -> {
            vertical(0f to Color(0xFF0F2B45), .6f to Color(0xFF1F5B72), 1f to Color(0xFF0B2233))
            val lamp = Offset(w * .7f, h * .38f)
            val beam = Path().apply { moveTo(lamp.x, lamp.y); lineTo(0f, lamp.y - h * .18f); lineTo(0f, lamp.y + h * .02f); close() }
            drawPath(beam, Brush.horizontalGradient(listOf(Color(0x00FFF0BE), Color(0x88FFF0BE)), 0f, lamp.x))
            glow(Color(0xFFFFF3C4), lamp, m * .06f)
            val land = Path().apply { moveTo(0f, h * .72f); lineTo(w, h * .62f); lineTo(w, h); lineTo(0f, h); close() }
            drawPath(land, Color(0xFF0A1D2A))
        }
        ArtKind.Static -> {
            drawRect(Brush.linearGradient(listOf(Color(0xFF1C0F2E), Color(0xFF2C1450)), Offset.Zero, Offset(w, h)))
            glow(Color(0xFFFF5FA2), Offset(w * .3f, h * .4f), m * .5f)
            glow(Color(0xFF3FD6D0), Offset(w * .75f, h * .65f), m * .42f)
            var y = 0f
            while (y < h) { drawRect(Color(0x12FFFFFF), Offset(0f, y), Size(w, 2f)); y += 5f }
        }
        ArtKind.North -> {
            vertical(0f to Color(0xFF20385A), .7f to Color(0xFF5A7EA8), 1f to Color(0xFF9DB7D4))
            val far = Path().apply { moveTo(0f, h * .75f); lineTo(w * .35f, h * .35f); lineTo(w * .7f, h * .75f); close() }
            drawPath(far, Color(0xFFB9CBE0))
            val near = Path().apply { moveTo(w * .25f, h * .8f); lineTo(w * .68f, h * .28f); lineTo(w * 1.1f, h * .8f); close() }
            drawPath(near, Color(0xFFDFE9F5))
            drawRect(Color(0xFFE8F0F8), Offset(0f, h * .78f), Size(w, h * .22f))
        }
        ArtKind.Comet -> {
            vertical(0f to Color(0xFF120C2E), .7f to Color(0xFF3B1E66), 1f to Color(0xFF6B2F7A))
            listOf(.2f to .2f, .8f to .3f, .4f to .8f, .15f to .6f, .9f to .7f).forEach { (x, y) -> drawCircle(Color.White, 1.6f, Offset(w * x, h * y)) }
            drawLine(Brush.linearGradient(listOf(Color(0x00FFD6A0), Color(0xDDFFD6A0)), Offset(w * .05f, h * .1f), Offset(w * .63f, h * .6f)), Offset(w * .05f, h * .1f), Offset(w * .63f, h * .6f), strokeWidth = 3f)
            glow(Color.White, Offset(w * .63f, h * .6f), m * .05f)
        }
        ArtKind.Garden -> {
            vertical(0f to Color(0xFF9FC7A4), 1f to Color(0xFFDFE7C0))
            glow(Color(0xFFFFF1C9), Offset(w * .68f, h * .3f), m * .14f)
            drawOval(Color(0xFF1F4D2B), Offset(w * .35f, h * .55f), Size(w * 1.0f, h * .9f))
            drawOval(Color(0xFF2F6B3A), Offset(-w * .4f, h * .62f), Size(w * 1.1f, h * .8f))
        }
        ArtKind.Neon -> {
            vertical(0f to Color(0xFF2A0A1D), .6f to Color(0xFF7A1838), 1f to Color(0xFF12060C))
            glow(Color(0xFFFF3D6E), Offset(w / 2, h * .54f), m * .45f)
            var x = 0f
            while (x < w) { drawRect(Color(0xFF12060C), Offset(x, h * (.55f + (x % 7) / 60f)), Size(w * .06f, h)); x += w * .09f }
        }
        ArtKind.Dune -> {
            vertical(0f to Color(0xFFF2C27A), 1f to Color(0xFFE89A4A))
            glow(Color(0xFFFFF4D6), Offset(w * .35f, h * .3f), m * .1f)
            drawOval(Color(0xFFC9752C), Offset(w * .2f, h * .6f), Size(w * 1.2f, h * .8f))
            drawOval(Color(0xFFA8551F), Offset(-w * .5f, h * .68f), Size(w * 1.2f, h * .7f))
        }
        ArtKind.Room -> {
            drawRect(Color(0xFF3B2E2A), size = Size(w, h * .62f))
            drawRect(Color(0xFF241A17), Offset(0f, h * .62f), Size(w, h * .38f))
            drawRect(Color(0x8CFFDC96), Offset(w * .58f, 0f), Size(w * .16f, h * .62f))
        }
        ArtKind.Ice -> {
            vertical(0f to Color(0xFF0D3B4D), 1f to Color(0xFF2AA3B8))
            drawCircle(Color(0x80FFFFFF), m * .2f, Offset(w / 2, h * .46f), style = androidx.compose.ui.graphics.drawscope.Stroke(2f))
        }
    }
}
