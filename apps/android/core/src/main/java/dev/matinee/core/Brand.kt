package dev.matinee.core

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/*
 * Matinee's look without a design system: the logo's colors, the web app's
 * dark and light palettes as plain colors, and the Red Hat faces. Each app
 * maps them onto its own theme, Material 3 Expressive on the phone.
 */

private fun redHat(res: Int, vararg weights: Int) = FontFamily(
    weights.map { w ->
        Font(res, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
    },
)

/** Red Hat Display, for headings, as on the web. */
val Display = redHat(R.font.red_hat_display, 400, 500, 600, 700, 800, 900)

/** Red Hat Text, for everything else. */
val Body = redHat(R.font.red_hat_text, 400, 500, 600, 700)

/** The logo's colors, for the mark and the avatar only. */
object Brand {
    val Sun = Color(0xFFFFC56B)
    val Dusk = Color(0xFFF27A8F)
    val Horizon = Color(0xFF6D8CF5)
}

/**
 * The web app's dark palette (packages/ui theme-presets.ts), named for the
 * Material roles the phone puts them in: neutral greys with no hue in them,
 * and the brand blue only where something is chosen or can be pressed.
 */
object MatineePalette {
    val Primary = Color(0xFF6D8CF5)
    val OnPrimary = Color(0xFF000000)
    val PrimaryContainer = Color(0xFF333F66)
    val OnPrimaryContainer = Color(0xFFDCE1FF)
    val InversePrimary = Color(0xFF3B5BDB)
    val Secondary = Color(0xFFC8C8D0)
    val OnSecondary = Color(0xFF1A1A1D)
    val SecondaryContainer = Color(0xFF2A2A2E)
    val OnSecondaryContainer = Color(0xFFFAFAFA)
    val Tertiary = Color(0xFFFFC56B)
    val OnTertiary = Color(0xFF3D2800)
    val TertiaryContainer = Color(0xFF5C4000)
    val OnTertiaryContainer = Color(0xFFFFDEAA)
    val Background = Color(0xFF0E0E10)
    val OnBackground = Color(0xFFFAFAFA)
    val Surface = Color(0xFF0E0E10)
    val OnSurface = Color(0xFFFAFAFA)
    val SurfaceVariant = Color(0xFF27272A)
    val OnSurfaceVariant = Color(0xFFB4B4BB)
    val SurfaceTint = Color(0xFF8E8E96)
    val InverseSurface = Color(0xFFFAFAFA)
    val InverseOnSurface = Color(0xFF1A1A1D)
    val Outline = Color(0xFF52525B)
    val OutlineVariant = Color(0xFF2E2E33)
    val SurfaceBright = Color(0xFF313136)
    val SurfaceDim = Color(0xFF0E0E10)
    val SurfaceContainerLowest = Color(0xFF09090A)
    val SurfaceContainerLow = Color(0xFF161618)
    val SurfaceContainer = Color(0xFF1A1A1D)
    val SurfaceContainerHigh = Color(0xFF232326)
    val SurfaceContainerHighest = Color(0xFF2A2A2E)

    // Semantic status tones shared across phone and TV (errors, explore/request pills).
    val Error = Color(0xFFF87171)
    val OnError = Color(0xFF2A0909)
    val Warning = Color(0xFFE5A93B)
    val Success = Color(0xFF4ADE80)
}

/**
 * The web app's light palette (packages/ui theme-presets.ts), in the same
 * Material roles as [MatineePalette]. Only the phone has a light theme; the
 * TV stays dark. The greys are the web's oklch ones in sRGB, and the blue
 * is the web's darker light-mode accent, so white text on it reads.
 */
object MatineeLightPalette {
    val Primary = Color(0xFF3B5BDB)
    val OnPrimary = Color(0xFFFFFFFF)
    val PrimaryContainer = Color(0xFFDCE1FF)
    val OnPrimaryContainer = Color(0xFF13277A)
    val InversePrimary = Color(0xFF6D8CF5)
    val Secondary = Color(0xFF484848)
    val OnSecondary = Color(0xFFFFFFFF)
    val SecondaryContainer = Color(0xFFE4E4E4)
    val OnSecondaryContainer = Color(0xFF161616)
    val Tertiary = Color(0xFF7A5900)
    val OnTertiary = Color(0xFFFFFFFF)
    val TertiaryContainer = Color(0xFFFFDEAA)
    val OnTertiaryContainer = Color(0xFF2A1A00)
    val Background = Color(0xFFFCFCFC)
    val OnBackground = Color(0xFF161616)
    val Surface = Color(0xFFFCFCFC)
    val OnSurface = Color(0xFF161616)
    val SurfaceVariant = Color(0xFFEBEBEB)
    val OnSurfaceVariant = Color(0xFF484848)
    val SurfaceTint = Color(0xFF636363)
    val InverseSurface = Color(0xFF232326)
    val InverseOnSurface = Color(0xFFFAFAFA)
    val Outline = Color(0xFF9E9E9E)
    val OutlineVariant = Color(0xFFDEDEDE)
    val SurfaceBright = Color(0xFFFCFCFC)
    val SurfaceDim = Color(0xFFDEDEDE)
    val SurfaceContainerLowest = Color(0xFFFFFFFF)
    val SurfaceContainerLow = Color(0xFFF7F7F7)
    val SurfaceContainer = Color(0xFFF2F2F2)
    val SurfaceContainerHigh = Color(0xFFEBEBEB)
    val SurfaceContainerHighest = Color(0xFFE4E4E4)
}

private val markPath by lazy {
    PathParser().parsePathString(
        "M2.22 15.1A10 10 0 1 1 21.78 15.1ZM2.53 16.2H21.47A10 10 0 0 1 20.77 17.8H3.23A10 10 0 0 1 2.53 16.2ZM4.15 19.2H19.85A10 10 0 0 1 18.38 20.7H5.62A10 10 0 0 1 4.15 19.2Z",
    ).toPath()
}

/** The Matinee mark: the sun going down behind its horizon bands. */
@Composable
fun MatineeMark(modifier: Modifier = Modifier.size(24.dp)) {
    Canvas(modifier) {
        val s = size.minDimension / 24f
        drawContext.transform.scale(s, s, Offset.Zero)
        drawPath(markPath, Brush.verticalGradient(listOf(Brand.Sun, Brand.Dusk, Brand.Horizon), 3f, 20.7f))
    }
}

/** The Matinee mark beside its wordmark, usable in both phone and TV themes. */
@Composable
fun MatineeWordmark(
    modifier: Modifier = Modifier,
    markSize: Dp = 24.dp,
    fontSize: TextUnit = 19.sp,
    color: Color = MatineePalette.OnSurface,
) {
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        MatineeMark(Modifier.size(markSize))
        BasicText(
            text = "Matinee",
            style = TextStyle(
                fontFamily = Display,
                fontWeight = FontWeight.Bold,
                fontSize = fontSize,
                letterSpacing = (-0.4).sp,
                color = color,
            ),
        )
    }
}
