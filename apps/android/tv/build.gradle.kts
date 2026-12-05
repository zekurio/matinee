plugins {
    alias(libs.plugins.android.library)
    alias(libs.plugins.kotlin.compose)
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

dependencies {
    // The server client, accounts, brand, and player; it brings Compose UI,
    // serialization, OkHttp, Coil, and Media3 with it.
    implementation(project(":core"))
    implementation(libs.androidx.activity.compose)
    // Material for TV only. Phone Material 3 stays out, so nothing here
    // picks up a component without TV focus handling by accident.
    implementation(libs.androidx.tv.material)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.media3.ui.compose)
    // Draws the sign-in QR code.
    implementation(libs.zxing.core)
}
