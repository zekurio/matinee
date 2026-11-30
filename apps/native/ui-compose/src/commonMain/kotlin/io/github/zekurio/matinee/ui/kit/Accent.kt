package io.github.zekurio.matinee.ui.kit

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import kotlin.math.cbrt
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

fun parseHexColor(hex: String?): Color? {
    val clean = hex?.trim()?.removePrefix("#") ?: return null
    if (clean.length != 6) return null
    val rgb = clean.toLongOrNull(16) ?: return null
    return Color((0xFF000000L or rgb))
}

fun contrastRatio(a: Color, b: Color): Float {
    val la = a.luminance()
    val lb = b.luminance()
    val lighter = max(la, lb)
    val darker = min(la, lb)
    return (lighter + 0.05f) / (darker + 0.05f)
}

private fun srgbToLinear(c: Float): Double {
    val v = c.toDouble()
    return if (v <= 0.04045) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
}

private fun linearToSrgb(c: Double): Float {
    val clamped = c.coerceIn(0.0, 1.0)
    val v = if (clamped <= 0.0031308) clamped * 12.92 else 1.055 * clamped.pow(1.0 / 2.4) - 0.055
    return v.toFloat().coerceIn(0f, 1f)
}

private data class OkLab(val l: Double, val a: Double, val b: Double)

private fun Color.toOkLab(): OkLab {
    val r = srgbToLinear(red)
    val g = srgbToLinear(green)
    val b = srgbToLinear(blue)
    val l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    val m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    val s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return OkLab(
        l = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
        a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
        b = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
    )
}

private fun OkLab.toColor(alpha: Float = 1f): Color {
    val l = (this.l + 0.3963377774 * a + 0.2158037573 * b).pow(3)
    val m = (this.l - 0.1055613458 * a - 0.0638541728 * b).pow(3)
    val s = (this.l - 0.0894841775 * a - 1.2914855480 * b).pow(3)
    val r = linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)
    val g = linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)
    val b = linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)
    return Color(r, g, b, alpha)
}

/** OKLab linear interpolation between two colors so tints stay saturated. */
fun mixColor(from: Color, to: Color, t: Float): Color {
    val clamped = t.coerceIn(0f, 1f).toDouble()
    val a = from.toOkLab()
    val b = to.toOkLab()
    return OkLab(
        l = a.l + (b.l - a.l) * clamped,
        a = a.a + (b.a - a.a) * clamped,
        b = a.b + (b.b - a.b) * clamped,
    ).toColor(alpha = from.alpha + (to.alpha - from.alpha) * clamped.toFloat())
}

fun ensureContrast(color: Color, against: Color, minRatio: Float): Color {
    val opaque = color.copy(alpha = 1f)
    if (contrastRatio(opaque, against) >= minRatio) return opaque
    val target = if (contrastRatio(Color.White, against) >= contrastRatio(Color.Black, against)) {
        Color.White
    } else {
        Color.Black
    }
    var low = 0f
    var high = 1f
    repeat(16) {
        val mid = (low + high) / 2f
        val candidate = mixColor(opaque, target, mid)
        if (contrastRatio(candidate, against) >= minRatio) high = mid else low = mid
    }
    return mixColor(opaque, target, high)
}

private fun ensureTintedContrast(
    seed: Color,
    background: Color,
    tintAlpha: Float,
    minRatio: Float,
): Color {
    val opaque = seed.copy(alpha = 1f)
    fun passes(c: Color): Boolean {
        val tinted = lerp(background, c, tintAlpha)
        return contrastRatio(c, background) >= minRatio && contrastRatio(c, tinted) >= minRatio
    }
    if (passes(opaque)) return opaque
    val target = if (contrastRatio(Color.White, background) >= contrastRatio(Color.Black, background)) {
        Color.White
    } else {
        Color.Black
    }
    var low = 0f
    var high = 1f
    repeat(16) {
        val mid = (low + high) / 2f
        val candidate = mixColor(opaque, target, mid)
        if (passes(candidate)) high = mid else low = mid
    }
    return mixColor(opaque, target, high)
}

fun readableForeground(background: Color): Color {
    val candidates = listOf(
        Color(0xFFFAF8FC),
        Color(0xFF100E12),
        Color.White,
        Color.Black,
    )
    return candidates.maxBy { contrastRatio(it, background) }
}

fun KitColors.withAccent(seed: Color): KitColors {
    val dark = isDark
    val tintAlpha = if (dark) 0.22f else 0.12f
    val accent = ensureTintedContrast(seed, background, tintAlpha, 4.5f)
    val accentFg = readableForeground(accent)
    val hover = ensureContrast(
        mixColor(accent, if (dark) Color.White else Color.Black, if (dark) 0.12f else 0.14f),
        accentFg,
        4.5f,
    )
    val active = ensureContrast(
        mixColor(accent, if (dark) Color.Black else Color.White, if (dark) 0.14f else 0.12f),
        accentFg,
        4.5f,
    )
    val dim = mixColor(accent, background, 0.58f)
    return copy(
        accent = accent,
        accentForeground = accentFg,
        accentHover = hover,
        accentActive = active,
        accentDim = dim,
    )
}
