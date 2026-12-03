package dev.matinee.proto

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.ui.platform.LocalContext
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/*
 * Matinee's look in Material 3 Expressive: the web app's dark palette, Red
 * Hat Display for headings and Red Hat Text for the rest, as on the web.
 */

private fun redHat(res: Int, vararg weights: Int) = FontFamily(
    weights.map { w ->
        Font(res, FontWeight(w), variationSettings = FontVariation.Settings(FontVariation.weight(w)))
    },
)

val Display = redHat(R.font.red_hat_display, 400, 500, 600, 700, 800, 900)
val Body = redHat(R.font.red_hat_text, 400, 500, 600, 700)

/** The logo's colors, for the mark and the avatar only. */
object Brand {
    val Sun = Color(0xFFFFC56B)
    val Dusk = Color(0xFFF27A8F)
    val Horizon = Color(0xFF6D8CF5)
}

/**
 * The web app's dark palette (packages/ui theme-presets.ts) in Material
 * roles: neutral greys with no hue in them, and the brand blue only where
 * something is chosen or can be pressed.
 */
val MatineeDark: ColorScheme = darkColorScheme(
    primary = Color(0xFF6D8CF5), onPrimary = Color(0xFF000000),
    primaryContainer = Color(0xFF333F66), onPrimaryContainer = Color(0xFFDCE1FF),
    inversePrimary = Color(0xFF3B5BDB),
    secondary = Color(0xFFC8C8D0), onSecondary = Color(0xFF1A1A1D),
    secondaryContainer = Color(0xFF2A2A2E), onSecondaryContainer = Color(0xFFFAFAFA),
    tertiary = Color(0xFFFFC56B), onTertiary = Color(0xFF3D2800),
    tertiaryContainer = Color(0xFF5C4000), onTertiaryContainer = Color(0xFFFFDEAA),
    background = Color(0xFF0E0E10), onBackground = Color(0xFFFAFAFA),
    surface = Color(0xFF0E0E10), onSurface = Color(0xFFFAFAFA),
    surfaceVariant = Color(0xFF27272A), onSurfaceVariant = Color(0xFFB4B4BB),
    surfaceTint = Color(0xFF8E8E96),
    inverseSurface = Color(0xFFFAFAFA), inverseOnSurface = Color(0xFF1A1A1D),
    outline = Color(0xFF52525B), outlineVariant = Color(0xFF2E2E33),
    surfaceBright = Color(0xFF313136), surfaceDim = Color(0xFF0E0E10),
    surfaceContainerLowest = Color(0xFF09090A), surfaceContainerLow = Color(0xFF161618),
    surfaceContainer = Color(0xFF1A1A1D), surfaceContainerHigh = Color(0xFF232326),
    surfaceContainerHighest = Color(0xFF2A2A2E),
)

private val base = Typography()
private fun TextStyle.display(weight: Int, tracking: Double = 0.0) =
    copy(fontFamily = Display, fontWeight = FontWeight(weight), letterSpacing = tracking.em)
private fun TextStyle.body(weight: Int = 400) = copy(fontFamily = Body, fontWeight = FontWeight(weight))

val MatineeType = Typography(
    displayLarge = base.displayLarge.display(800, -0.02),
    displayMedium = base.displayMedium.display(800, -0.02),
    displaySmall = base.displaySmall.display(800, -0.015),
    headlineLarge = base.headlineLarge.display(800, -0.015),
    headlineMedium = base.headlineMedium.display(800, -0.01),
    headlineSmall = base.headlineSmall.display(700, -0.005),
    titleLarge = base.titleLarge.display(700).copy(fontSize = 20.sp, lineHeight = 26.sp),
    titleMedium = base.titleMedium.body(600),
    titleSmall = base.titleSmall.body(600),
    bodyLarge = base.bodyLarge.body(),
    bodyMedium = base.bodyMedium.body(),
    bodySmall = base.bodySmall.body(),
    labelLarge = base.labelLarge.body(600),
    labelMedium = base.labelMedium.body(600),
    labelSmall = base.labelSmall.body(600),
)

/**
 * Material You's colors from the wallpaper when asked for in Settings (Android
 * 12 and later), else Matinee's own.
 */
val wallpaperColorsAvailable: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun MatineeTheme(content: @Composable () -> Unit) {
    val context = LocalContext.current
    val colorScheme = if (DevicePrefs.wallpaperColors && wallpaperColorsAvailable) dynamicDarkColorScheme(context) else MatineeDark
    MaterialExpressiveTheme(
        colorScheme = colorScheme,
        motionScheme = MotionScheme.expressive(),
        typography = MatineeType,
    ) {
        // Pages outside a Scaffold or Surface still get readable text.
        CompositionLocalProvider(LocalContentColor provides colorScheme.onSurface, content = content)
    }
}
