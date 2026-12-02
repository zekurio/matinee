package dev.matinee.proto

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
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
 * Matinee's look in Material 3 Expressive: a dark scheme seeded from the
 * brand blue #6d8cf5, tertiary from the logo's dusk pink, Red Hat Display
 * for headings and Red Hat Text for the rest, as on the web.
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

val MatineeDark: ColorScheme = darkColorScheme(
    primary = Color(0xFFB6C4FF), onPrimary = Color(0xFF182B6A),
    primaryContainer = Color(0xFF33458A), onPrimaryContainer = Color(0xFFDCE1FF),
    inversePrimary = Color(0xFF4B5DA3),
    secondary = Color(0xFFC1C5DD), onSecondary = Color(0xFF2B3042),
    secondaryContainer = Color(0xFF3F4559), onSecondaryContainer = Color(0xFFDDE1F9),
    tertiary = Color(0xFFFFB1BD), onTertiary = Color(0xFF5F1426),
    tertiaryContainer = Color(0xFF7B2C3C), onTertiaryContainer = Color(0xFFFFD9DE),
    background = Color(0xFF121318), onBackground = Color(0xFFE3E2E9),
    surface = Color(0xFF121318), onSurface = Color(0xFFE3E2E9),
    surfaceVariant = Color(0xFF45464F), onSurfaceVariant = Color(0xFFC4C6D1),
    surfaceTint = Color(0xFFB6C4FF),
    inverseSurface = Color(0xFFE3E2E9), inverseOnSurface = Color(0xFF2F3036),
    outline = Color(0xFF8E909B), outlineVariant = Color(0xFF44464F),
    surfaceBright = Color(0xFF38393F), surfaceDim = Color(0xFF121318),
    surfaceContainerLowest = Color(0xFF0C0D11), surfaceContainerLow = Color(0xFF1A1B20),
    surfaceContainer = Color(0xFF1E1F25), surfaceContainerHigh = Color(0xFF282A30),
    surfaceContainerHighest = Color(0xFF33343B),
)

/**
 * A title page's scheme, as if made from its artwork's main color (the
 * magenta of Salt & Static). The real app would build it with a dynamic
 * scheme from a seed the server sends with the artwork.
 */
val SaltAndStaticScheme: ColorScheme = MatineeDark.copy(
    primary = Color(0xFFFFAED6), onPrimary = Color(0xFF5E1140),
    primaryContainer = Color(0xFF7B2958), onPrimaryContainer = Color(0xFFFFD8E9),
    secondary = Color(0xFFE0BDCF), onSecondary = Color(0xFF412A37),
    secondaryContainer = Color(0xFF4F3C48), onSecondaryContainer = Color(0xFFF9DBEA),
    tertiary = Color(0xFF84D5CF), onTertiary = Color(0xFF003734),
    tertiaryContainer = Color(0xFF00504C), onTertiaryContainer = Color(0xFFA0F2EB),
    background = Color(0xFF170F17), surface = Color(0xFF170F17),
    onSurface = Color(0xFFEDDFE8), onSurfaceVariant = Color(0xFFD5C2CD),
    outline = Color(0xFF9D8C97), outlineVariant = Color(0xFF51434C),
    surfaceContainerLowest = Color(0xFF110A11), surfaceContainerLow = Color(0xFF20171F),
    surfaceContainer = Color(0xFF251B24), surfaceContainerHigh = Color(0xFF30252E),
    surfaceContainerHighest = Color(0xFF3B3039), surfaceDim = Color(0xFF170F17),
    surfaceBright = Color(0xFF3F343D),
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

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun MatineeTheme(colorScheme: ColorScheme = MatineeDark, content: @Composable () -> Unit) {
    MaterialExpressiveTheme(
        colorScheme = colorScheme,
        motionScheme = MotionScheme.expressive(),
        typography = MatineeType,
    ) {
        // Pages outside a Scaffold or Surface still get readable text.
        CompositionLocalProvider(LocalContentColor provides colorScheme.onSurface, content = content)
    }
}
