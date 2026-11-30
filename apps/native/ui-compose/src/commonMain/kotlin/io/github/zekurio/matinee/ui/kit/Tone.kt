package io.github.zekurio.matinee.ui.kit

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp

private val darkToneStops: List<Pair<Color, Color>> = listOf(
    Color(0xFF26262A) to Color(0xFF1A1A1D),
    Color(0xFF2B2B2F) to Color(0xFF1E1E21),
    Color(0xFF303035) to Color(0xFF1C1C1F),
    Color(0xFF2D2D32) to Color(0xFF202023),
)

private val lightToneLifts: FloatArray = floatArrayOf(0.07f, 0.09f, 0.11f, 0.10f)

/** Deterministic neutral placeholder gradient matching the web app. */
fun toneGradient(colors: KitColors, key: String): Brush {
    var hash = 0
    for (ch in key) {
        hash = (hash * 31 + ch.code)
    }
    val index = ((hash % 4) + 4) % 4
    if (!colors.isDark) {
        val lift = lightToneLifts[index]
        val start = lerp(colors.surfaceRaised, colors.text, lift)
        val end = lerp(colors.surfaceRaised, colors.text, lift / 3f)
        return Brush.linearGradient(listOf(start, end))
    }
    val (a, b) = darkToneStops[index]
    return when (index) {
        0 -> Brush.linearGradient(listOf(a, b), start = Offset.Zero, end = Offset.Infinite)
        1 -> Brush.linearGradient(listOf(a, b), start = Offset(0f, Float.POSITIVE_INFINITY), end = Offset(Float.POSITIVE_INFINITY, 0f))
        2 -> Brush.verticalGradient(listOf(a, b))
        else -> Brush.linearGradient(listOf(a, b), start = Offset(Float.POSITIVE_INFINITY, 0f), end = Offset(0f, Float.POSITIVE_INFINITY))
    }
}
