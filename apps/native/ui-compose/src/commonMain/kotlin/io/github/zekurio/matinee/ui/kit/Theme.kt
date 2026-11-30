package io.github.zekurio.matinee.ui.kit

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import io.github.zekurio.matinee.l10n.AppStrings
import io.github.zekurio.matinee.ui.resources.Res
import io.github.zekurio.matinee.ui.resources.red_hat_text
import io.github.zekurio.matinee.ui.resources.unbounded_initials
import org.jetbrains.compose.resources.Font

enum class ThemePreset(val id: String) {
    MATINEE("matinee"),
    ;

    val light: KitColors get() = matineeLight
    val dark: KitColors get() = matineeDark

    companion object {
        fun fromId(id: String?): ThemePreset = entries.firstOrNull { it.id == id } ?: MATINEE
    }
}

enum class ThemeAppearance(val id: String) {
    SYSTEM("system"),
    LIGHT("light"),
    DARK("dark"),
    ;

    companion object {
        fun fromId(id: String?): ThemeAppearance = entries.firstOrNull { it.id == id } ?: SYSTEM
    }
}

@Immutable
data class ThemePreferences(
    val preset: ThemePreset = ThemePreset.MATINEE,
    val appearance: ThemeAppearance = ThemeAppearance.SYSTEM,
    val materialYou: Boolean = false,
) {
    fun encode(): String = "${preset.id}/${appearance.id}/${if (materialYou) "on" else "off"}"

    companion object {
        const val STORAGE_KEY: String = "matinee.theme"

        fun decode(raw: String?): ThemePreferences {
            if (raw.isNullOrBlank()) return ThemePreferences()
            val parts = raw.split('/')
            return ThemePreferences(
                preset = ThemePreset.fromId(parts.getOrNull(0)),
                appearance = ThemeAppearance.fromId(parts.getOrNull(1)),
                materialYou = parts.getOrNull(2) == "on",
            )
        }
    }
}

@Immutable
data class DynamicPalettePair(
    val light: KitColors,
    val dark: KitColors,
)

@Immutable
data class AccentPair(
    val light: String? = null,
    val dark: String? = null,
)

val LocalMatineeColors = compositionLocalOf<KitColors> { matineeDark }
val LocalMatineeDarkColors = compositionLocalOf<KitColors> { matineeDark }
val LocalMatineeTypography = staticCompositionLocalOf<KitTypography> {
    KitTypography(FontFamily.SansSerif, FontFamily.SansSerif)
}
val LocalAppStrings = compositionLocalOf<AppStrings> { AppStrings.en }
val LocalIsTv = staticCompositionLocalOf { false }
val LocalReducedMotion = compositionLocalOf { false }

object MatineeTheme {
    val colors: KitColors
        @Composable
        @ReadOnlyComposable
        get() = LocalMatineeColors.current

    val darkColors: KitColors
        @Composable
        @ReadOnlyComposable
        get() = LocalMatineeDarkColors.current

    val text: KitTypography
        @Composable
        @ReadOnlyComposable
        get() = LocalMatineeTypography.current

    val strings: AppStrings
        @Composable
        @ReadOnlyComposable
        get() = LocalAppStrings.current

    val isTv: Boolean
        @Composable
        @ReadOnlyComposable
        get() = LocalIsTv.current

    @Composable
    fun AlwaysDark(content: @Composable () -> Unit) {
        CompositionLocalProvider(LocalMatineeColors provides LocalMatineeDarkColors.current) {
            content()
        }
    }
}

@Composable
fun rememberMatineeTypography(): KitTypography {
    val regular = Font(Res.font.red_hat_text, FontWeight.Normal)
    val medium = Font(Res.font.red_hat_text, FontWeight.Medium)
    val semiBold = Font(Res.font.red_hat_text, FontWeight.SemiBold)
    val bold = Font(Res.font.red_hat_text, FontWeight.Bold)
    val initials = Font(Res.font.unbounded_initials, FontWeight.Bold)
    return remember(regular, medium, semiBold, bold, initials) {
        KitTypography(
            fontFamily = FontFamily(regular, medium, semiBold, bold),
            initialsFontFamily = FontFamily(initials),
        )
    }
}

@Composable
fun MatineeThemeProvider(
    preferences: ThemePreferences,
    strings: AppStrings,
    isTv: Boolean,
    accents: AccentPair? = null,
    dynamicPalette: DynamicPalettePair? = null,
    reducedMotion: Boolean = false,
    content: @Composable () -> Unit,
) {
    val systemDark = isSystemInDarkTheme()
    val useDark = when {
        isTv -> true
        preferences.appearance == ThemeAppearance.DARK -> true
        preferences.appearance == ThemeAppearance.LIGHT -> false
        else -> systemDark
    }

    val pair = remember(preferences, accents, dynamicPalette, isTv) {
        if (preferences.materialYou && !isTv && dynamicPalette != null) {
            dynamicPalette
        } else {
            val lightSeed = parseHexColor(accents?.light)
            val darkSeed = parseHexColor(accents?.dark)
            DynamicPalettePair(
                light = lightSeed?.let { preferences.preset.light.withAccent(it) } ?: preferences.preset.light,
                dark = darkSeed?.let { preferences.preset.dark.withAccent(it) } ?: preferences.preset.dark,
            )
        }
    }

    val typography = rememberMatineeTypography()
    val activeColors = if (useDark) pair.dark else pair.light

    CompositionLocalProvider(
        LocalMatineeColors provides activeColors,
        LocalMatineeDarkColors provides pair.dark,
        LocalMatineeTypography provides typography,
        LocalAppStrings provides strings,
        LocalIsTv provides isTv,
        LocalReducedMotion provides reducedMotion,
    ) {
        content()
    }
}
