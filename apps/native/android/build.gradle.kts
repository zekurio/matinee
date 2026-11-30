import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

val matineeVersion = extra["matinee.version"] as String
val matineeVersionCode = extra["matinee.versionCode"] as Int
val abiSplits = providers.gradleProperty("matinee.abiSplits").map(String::toBoolean).getOrElse(false)

android {
    namespace = "io.github.zekurio.matinee"
    compileSdk = 37
    buildToolsVersion = "37.0.0"

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "io.github.zekurio.matinee"
        minSdk = 26
        targetSdk = 36
        versionCode = matineeVersionCode
        versionName = matineeVersion
    }

    // Release signing reads a keystore.properties kept outside the repo,
    // named by MATINEE_KEYSTORE_PROPERTIES. With it set and the file missing
    // the build fails so a release can't silently sign with the debug key.
    val keystoreProperties = System.getenv("MATINEE_KEYSTORE_PROPERTIES")?.takeIf { it.isNotBlank() }?.let(::file)
    if (keystoreProperties?.exists() == false) {
        throw GradleException("MATINEE_KEYSTORE_PROPERTIES names $keystoreProperties, which doesn't exist")
    }
    signingConfigs {
        if (keystoreProperties?.exists() == true) {
            val properties = Properties().apply { keystoreProperties.inputStream().use(::load) }
            create("release") {
                storeFile = file(properties.getProperty("storeFile"))
                storePassword = properties.getProperty("storePassword")
                keyAlias = properties.getProperty("keyAlias")
                keyPassword = properties.getProperty("keyPassword")
            }
        }
    }

    // Every APK of a release keeps the exact same versionCode (major*10000 + minor*100 + patch)
    // so split APKs and the universal APK update each other cleanly.
    splits {
        abi {
            isEnable = abiSplits
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86_64")
            isUniversalApk = false
        }
    }

    // Use the canonical adaptive icon and its themed layer from brand/.
    sourceSets.getByName("main").res.directories.add(rootProject.file("../../brand/android/res").path)

    buildFeatures {
        compose = true
        buildConfig = true
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
        }
        release {
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            isMinifyEnabled = false
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(project(":shared"))
    implementation(project(":ui-compose"))

    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.camera.camera2)
    implementation(libs.androidx.camera.lifecycle)
    implementation(libs.androidx.camera.view)

    implementation(project.extra["mpv.aar"] as String)
    implementation(libs.media3.exoplayer)
    implementation(libs.media3.exoplayer.hls)
    implementation(libs.media3.session)
    implementation(libs.media3.datasource.okhttp)
    implementation(libs.media3.ui)
    implementation(libs.media3.ffmpeg.decoder)

    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.okhttp)
    implementation(libs.zxing.core)

    testImplementation(libs.junit)
    testImplementation(libs.org.json)
}
