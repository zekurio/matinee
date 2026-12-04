plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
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
}

val media3 = "1.11.1"

dependencies {
    // In the public API: composables, models, the HTTP client, and the player.
    api("androidx.compose.foundation:foundation:1.13.0")
    api("androidx.compose.ui:ui:1.13.0")
    api("org.jetbrains.kotlinx:kotlinx-serialization-json:1.12.0")
    api("com.squareup.okhttp3:okhttp:5.5.1")
    api("io.coil-kt.coil3:coil-compose:3.6.3")
    api("androidx.media3:media3-exoplayer:$media3")
    api("androidx.media3:media3-ui:$media3")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
    implementation("androidx.media3:media3-exoplayer-hls:$media3")
    implementation("androidx.media3:media3-datasource-okhttp:$media3")
    implementation("org.jellyfin.media3:media3-ffmpeg-decoder:1.9.0+1")
}
