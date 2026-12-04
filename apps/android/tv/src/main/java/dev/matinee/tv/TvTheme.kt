package dev.matinee.tv

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ColorScheme
import androidx.tv.material3.LocalContentColor
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Typography
import androidx.tv.material3.darkColorScheme
import dev.matinee.core.Body
import dev.matinee.core.Display
import dev.matinee.core.MatineePalette

/*
 * Matinee's look in Material 3 for TV: the web app's dark palette, Red Hat
 * Display for headings and Red Hat Text for the rest, as on the phone. The
 * colors and faces themselves come from :core's Brand.kt. TV Material's
 * scheme has no surface containers; take those from MatineePalette directly.
 */

/** [MatineePalette] in TV Material's roles. */
val MatineeTvColors: ColorScheme = with(MatineePalette) {
    darkColorScheme(
        primary = Primary, onPrimary = OnPrimary,
        primaryContainer = PrimaryContainer, onPrimaryContainer = OnPrimaryContainer,
        inversePrimary = InversePrimary,
        secondary = Secondary, onSecondary = OnSecondary,
        secondaryContainer = SecondaryContainer, onSecondaryContainer = OnSecondaryContainer,
        tertiary = Tertiary, onTertiary = OnTertiary,
        tertiaryContainer = TertiaryContainer, onTertiaryContainer = OnTertiaryContainer,
        background = Background, onBackground = OnBackground,
        surface = Surface, onSurface = OnSurface,
        surfaceVariant = SurfaceVariant, onSurfaceVariant = OnSurfaceVariant,
        surfaceTint = SurfaceTint,
        inverseSurface = InverseSurface, inverseOnSurface = InverseOnSurface,
        error = Color(0xFFFFB4AB), onError = Color(0xFF690005),
        errorContainer = Color(0xFF93000A), onErrorContainer = Color(0xFFFFDAD6),
        // The focus ring TV Material draws by default: near-white, the clearest on any artwork.
        border = OnSurface, borderVariant = Outline,
        scrim = Color.Black,
    )
}

private val base = Typography()
private fun TextStyle.display(weight: Int, tracking: Double = 0.0) =
    copy(fontFamily = Display, fontWeight = FontWeight(weight), letterSpacing = tracking.em)
private fun TextStyle.body(weight: Int = 400) = copy(fontFamily = Body, fontWeight = FontWeight(weight))
private fun TextStyle.sized(size: Int, line: Int) = copy(fontSize = size.sp, lineHeight = line.sp)

/**
 * TV Material's type scale, about 15% smaller, in Matinee's faces: crisp from
 * across a room on the 960 x 540 dp canvas without looking zoomed in. Every
 * style sets its line height, so two-line items keep a fixed height. Body
 * text never drops under 12 sp, and labels under 11.
 */
val MatineeTvTypography = Typography(
    displayLarge = base.displayLarge.display(800, -0.02).sized(48, 54),
    displayMedium = base.displayMedium.display(800, -0.02).sized(38, 44),
    displaySmall = base.displaySmall.display(800, -0.015).sized(30, 36),
    headlineLarge = base.headlineLarge.display(800, -0.015).sized(28, 34),
    headlineMedium = base.headlineMedium.display(800, -0.01).sized(22, 28),
    headlineSmall = base.headlineSmall.display(700, -0.005).sized(19, 24),
    titleLarge = base.titleLarge.display(700).sized(17, 22),
    titleMedium = base.titleMedium.body(600).sized(15, 20),
    titleSmall = base.titleSmall.body(600).sized(13, 17),
    bodyLarge = base.bodyLarge.body().sized(15, 21),
    bodyMedium = base.bodyMedium.body().sized(14, 19),
    bodySmall = base.bodySmall.body().sized(12, 16),
    labelLarge = base.labelLarge.body(600).sized(13, 17),
    labelMedium = base.labelMedium.body(600).sized(12, 16),
    labelSmall = base.labelSmall.body(600).sized(11, 14),
)

@Composable
fun MatineeTvTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = MatineeTvColors, typography = MatineeTvTypography) {
        // Pages outside a Surface still get readable text.
        CompositionLocalProvider(LocalContentColor provides MatineeTvColors.onSurface, content = content)
    }
}
