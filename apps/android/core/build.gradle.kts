plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// What every Matinee app for Android shares: the server client, accounts,
// the brand, the server's messages, and playback. No Material and no
// WorkManager here, so an app on another design system (the TV's) or
// without downloads builds on it without them.
android {
    namespace = "dev.matinee.core"
    compileSdk = 37
    compileSdkMinor = 1
    defaultConfig {
        minSdk = 29
    }
    buildFeatures {
        compose = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

dependencies {
    // In the public API: composables, models, the HTTP client, and the player.
    api(libs.androidx.compose.foundation)
    api(libs.androidx.compose.ui)
    api(libs.kotlinx.serialization.json)
    api(libs.okhttp)
    api(libs.coil.compose)
    api(libs.androidx.media3.exoplayer)
    api(libs.androidx.media3.ui)
    implementation(libs.coil.network.okhttp)
    implementation(libs.androidx.media3.exoplayer.hls)
    implementation(libs.androidx.media3.datasource.okhttp)
    implementation(libs.jellyfin.media3.ffmpeg)
    implementation(libs.jdtech.libmpv)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
