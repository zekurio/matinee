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
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalContext
import android.os.Build
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import dev.matinee.core.Body
import dev.matinee.core.Display
import dev.matinee.core.MatineeLightPalette
import dev.matinee.core.MatineePalette

/*
 * Matinee's look in Material 3 Expressive: the web app's dark and light
 * palettes, Red Hat Display for headings and Red Hat Text for the rest, as
 * on the web. The colors and faces themselves come from :core's Brand.kt.
 */

/** [MatineePalette] in Material's roles. */
val MatineeDark: ColorScheme = with(MatineePalette) {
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
        outline = Outline, outlineVariant = OutlineVariant,
        surfaceBright = SurfaceBright, surfaceDim = SurfaceDim,
        surfaceContainerLowest = SurfaceContainerLowest, surfaceContainerLow = SurfaceContainerLow,
        surfaceContainer = SurfaceContainer, surfaceContainerHigh = SurfaceContainerHigh,
        surfaceContainerHighest = SurfaceContainerHighest,
    )
}

/** [MatineeLightPalette] in Material's roles. */
val MatineeLight: ColorScheme = with(MatineeLightPalette) {
    lightColorScheme(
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
        outline = Outline, outlineVariant = OutlineVariant,
        surfaceBright = SurfaceBright, surfaceDim = SurfaceDim,
        surfaceContainerLowest = SurfaceContainerLowest, surfaceContainerLow = SurfaceContainerLow,
        surfaceContainer = SurfaceContainer, surfaceContainerHigh = SurfaceContainerHigh,
        surfaceContainerHighest = SurfaceContainerHighest,
    )
}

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

/** Light or dark, as this phone's Settings pick it: the system's by default. */
enum class ThemeMode(val id: String) {
    SYSTEM("system"),
    LIGHT("light"),
    DARK("dark");

    fun isDark(systemDark: Boolean): Boolean = when (this) {
        SYSTEM -> systemDark
        LIGHT -> false
        DARK -> true
    }

    companion object {
        fun fromId(id: String?): ThemeMode = entries.firstOrNull { it.id == id } ?: SYSTEM
    }
}

/** Whether the app draws dark right now, from Settings and the system's own setting. */
@Composable
fun appIsDark(): Boolean = DevicePrefs.themeMode.isDark(isSystemInDarkTheme())

/**
 * Material You's colors from the wallpaper when asked for in Settings (Android
 * 12 and later), else Matinee's own.
 */
val wallpaperColorsAvailable: Boolean get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

/** Whether [this] scheme is a dark one, Matinee's or the wallpaper's alike. */
val ColorScheme.isDark: Boolean get() = surface.luminance() < .5f

/**
 * What goes under the status bar on a page that starts with artwork: dark in
 * the dark theme, so the light clock reads on a bright backdrop, and the page's
 * surface in the light theme, where the clock is dark.
 */
val ColorScheme.statusScrim: Color get() = if (isDark) Color.Black else surface

/**
 * The app's theme. [darkTheme] follows Settings; the player passes `true`,
 * since a film plays on black whatever the rest of the app looks like.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
fun MatineeTheme(darkTheme: Boolean = appIsDark(), content: @Composable () -> Unit) {
    val context = LocalContext.current
    val colorScheme = when {
        DevicePrefs.wallpaperColors && wallpaperColorsAvailable ->
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        darkTheme -> MatineeDark
        else -> MatineeLight
    }
    MaterialExpressiveTheme(
        colorScheme = colorScheme,
        motionScheme = MotionScheme.expressive(),
        typography = MatineeType,
    ) {
        // Pages outside a Scaffold or Surface still get readable text.
        CompositionLocalProvider(LocalContentColor provides colorScheme.onSurface, content = content)
    }
}
