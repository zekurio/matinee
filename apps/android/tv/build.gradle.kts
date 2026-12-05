plugins {
    id("com.android.library")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// The Android TV interface, built as a library module so phone Material 3 stays
// out of its classpath and nothing here can pick up a component without TV focus
// handling by accident. :app packages both interfaces into one APK.
android {
    namespace = "dev.matinee.tv"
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
    // The server client, accounts, brand, and player; it brings Compose UI,
    // serialization, OkHttp, Coil, and Media3 with it.
    implementation(project(":core"))
    implementation("androidx.activity:activity-compose:1.13.0")
    // Material for TV only. Phone Material 3 stays out, so nothing here
    // picks up a component without TV focus handling by accident.
    implementation("androidx.tv:tv-material:1.1.0")
    implementation("androidx.compose.material:material-icons-extended:1.7.8")
    implementation("androidx.media3:media3-ui-compose:$media3")
    // Draws the sign-in QR code.
    implementation("com.google.zxing:core:3.5.4")
}
