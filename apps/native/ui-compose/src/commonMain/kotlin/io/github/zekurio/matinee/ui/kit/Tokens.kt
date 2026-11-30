package io.github.zekurio.matinee.ui.kit

import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

@Immutable
data class KitColors(
    val background: Color,
    val surface: Color,
    val surfaceRaised: Color,
    val surfaceSunken: Color,
    val input: Color,
    val border: Color,
    val borderStrong: Color,
    val borderEmphasis: Color,
    val text: Color,
    val textMuted: Color,
    val textDim: Color,
    val textFaint: Color,
    val accent: Color,
    val accentForeground: Color,
    val accentHover: Color,
    val accentActive: Color,
    val accentDim: Color,
    val success: Color,
    val warning: Color,
    val danger: Color,
    val info: Color,
    val live: Color,
) {
    val foreground: Color get() = text
    val mutedForeground: Color get() = textDim
    val popover: Color get() = surfaceRaised
    val muted: Color get() = surfaceRaised
    val secondary: Color get() = input
    val field: Color get() = surfaceSunken
    val inputBorder: Color get() = borderStrong
    val inputHover: Color get() = borderEmphasis
    val isDark: Boolean get() = background.luminance() < 0.179f
    val hairline: Color get() = foreground.copy(alpha = 0.10f)
    val accentSoft: Color get() = accent.copy(alpha = if (isDark) 0.22f else 0.12f)
    val accentSurface: Color get() = accentSoft
    val card: Color get() = surface
    val borderSubtle: Color get() = border
}

object KitRadius {
    val sm: Dp = 6.dp
    val md: Dp = 8.dp
    val lg: Dp = 10.dp
    val xl: Dp = 14.dp
    val xxl: Dp = 20.dp
    val control: Dp = 10.dp
    val panel: Dp = 14.dp
    val pill: Dp = 999.dp
}

object CardMetrics {
    val gutter: Dp = 16.dp
    val gap: Dp = 12.dp
    val radius: Dp = 6.dp
    val gridSpacing: Dp = 16.dp
    val gridRunSpacing: Dp = 20.dp
    val pageBarHeight: Dp = 64.dp
    val sheetMaxWidth: Dp = 640.dp
}

enum class WidthClass {
    COMPACT,
    MEDIUM,
    EXPANDED,
    ;

    companion object {
        fun of(widthDp: Dp): WidthClass = when {
            widthDp < 600.dp -> COMPACT
            widthDp < 840.dp -> MEDIUM
            else -> EXPANDED
        }
    }
}

@Immutable
data class KitTypography(
    val fontFamily: FontFamily,
    val initialsFontFamily: FontFamily,
) {
    private fun style(sizeSp: Int, lineHeightSp: Int, weight: FontWeight = FontWeight.Normal): TextStyle =
        TextStyle(
            fontFamily = fontFamily,
            fontSize = sizeSp.sp,
            lineHeight = lineHeightSp.sp,
            fontWeight = weight,
            fontFeatureSettings = "tnum",
        )

    val px11: TextStyle = style(11, 16)
    val xs: TextStyle = style(12, 16)
    val px13: TextStyle = style(13, 20)
    val sm: TextStyle = style(14, 20)
    val px15: TextStyle = style(15, 22)
    val base: TextStyle = style(16, 24)
    val lg: TextStyle = style(18, 28)
    val xl: TextStyle = style(20, 28)
    val px22: TextStyle = style(22, 28)
    val xxl: TextStyle = style(24, 32)
    val px26: TextStyle = style(26, 32)
    val px28: TextStyle = style(28, 32)
    val xxxl: TextStyle = style(30, 36)

    // TV scale for 960x540 logical canvas viewed from 3 meters.
    val tvHero: TextStyle = style(44, 50, FontWeight.Bold).copy(letterSpacing = (-0.02).em)
    val tvDisplay: TextStyle = style(34, 40, FontWeight.Bold).copy(letterSpacing = (-0.02).em)
    val tvHeadline: TextStyle = style(26, 32, FontWeight.Bold).copy(letterSpacing = (-0.02).em)
    val tvTitle: TextStyle = style(20, 26, FontWeight.SemiBold).copy(letterSpacing = (-0.01).em)
    val tvFacts: TextStyle = style(16, 22, FontWeight.Medium)
    val tvBody: TextStyle = style(16, 24, FontWeight.Normal)
    val tvLabel: TextStyle = style(15, 20, FontWeight.Medium)
    val tvCaption: TextStyle = style(14, 20, FontWeight.Normal)
    val tvClock: TextStyle = style(20, 26, FontWeight.Medium)
    val tvIconNumber: TextStyle = style(11, 12, FontWeight.SemiBold)
    val display: TextStyle = tvDisplay
    val initials: TextStyle = TextStyle(
        fontFamily = initialsFontFamily,
        fontSize = 14.sp,
        lineHeight = 16.sp,
        fontWeight = FontWeight.Bold,
    )
    val tvCode: TextStyle = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontSize = 44.sp,
        lineHeight = 54.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = 4.sp,
        fontFeatureSettings = "tnum",
    )
}
