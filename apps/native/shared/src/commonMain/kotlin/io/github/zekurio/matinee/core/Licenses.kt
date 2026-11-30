package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.platform.DevicePlatform

data class LicenseEntry(
    val packageName: String,
    val licenseAsset: String,
)

object AppLicenses {
    const val PROJECT_PACKAGE: String = "Matinee"

    val common: List<LicenseEntry> = listOf(
        LicenseEntry("Matinee", "licenses/gpl-3.0.txt"),
        LicenseEntry("Red Hat Text", "licenses/red-hat-text-ofl.txt"),
        LicenseEntry("Unbounded", "licenses/unbounded-ofl.txt"),
        LicenseEntry("Lucide", "licenses/lucide-isc.txt"),
        LicenseEntry("Kotlin & kotlinx.coroutines & kotlinx.serialization", "licenses/apache-2.0.txt"),
        LicenseEntry("Compose Multiplatform", "licenses/apache-2.0.txt"),
        LicenseEntry("Ktor", "licenses/apache-2.0.txt"),
        LicenseEntry("Coil", "licenses/apache-2.0.txt"),
    )

    val android: List<LicenseEntry> = listOf(
        LicenseEntry("libmpv (mpv-android)", "licenses/gpl-3.0.txt"),
        LicenseEntry("FFmpeg (Jellyfin Media3 FFmpeg decoder)", "licenses/gpl-3.0.txt"),
        LicenseEntry("AndroidX Media3", "licenses/apache-2.0.txt"),
        LicenseEntry("AndroidX CameraX", "licenses/apache-2.0.txt"),
        LicenseEntry("AndroidX WorkManager", "licenses/apache-2.0.txt"),
        LicenseEntry("AndroidX Core & Activity & Browser", "licenses/apache-2.0.txt"),
        LicenseEntry("ZXing", "licenses/apache-2.0.txt"),
        LicenseEntry("OkHttp & Okio", "licenses/apache-2.0.txt"),
    )

    val apple: List<LicenseEntry> = listOf(
        LicenseEntry("libmpv (MPVKit)", "licenses/gpl-3.0.txt"),
    )

    fun forPlatform(platform: DevicePlatform): List<LicenseEntry> {
        val extras = when {
            platform.isAndroid -> android
            platform.isApple -> apple
            else -> emptyList()
        }
        val combined = common + extras
        val project = combined.filter { it.packageName == PROJECT_PACKAGE }
        val others = combined.filter { it.packageName != PROJECT_PACKAGE }
            .sortedBy { it.packageName.lowercase() }
        return project + others
    }
}
