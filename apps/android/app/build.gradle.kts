import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// A build can optionally pre-configure a server address and token from
// apps/android/local.properties (gitignored) or the environment. With both,
// a fresh install starts signed in to that server; without them, it opens
// on the sign-in screen. See apps/android/README.md.
val localProperties = Properties().apply {
    val file = rootProject.layout.projectDirectory.file("local.properties")
    providers.fileContents(file).asText.orNull?.let { load(it.reader()) }
}

fun setting(property: String, variable: String): String? =
    providers.environmentVariable(variable).orNull ?: localProperties.getProperty(property)

fun quoteJavaString(raw: String): String = buildString {
    append('"')
    for (ch in raw) {
        when (ch) {
            '\\' -> append("\\\\")
            '"' -> append("\\\"")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            else -> append(ch)
        }
    }
    append('"')
}

// The release key: matinee.signing (or MATINEE_SIGNING) names a
// keystore.properties file with storeFile, storePassword, keyAlias, and
// keyPassword, kept outside the repository. A relative storeFile is read
// from that file's folder.
class ReleaseSigning(val properties: Properties, val storeFile: File)

val releaseSigning: ReleaseSigning? =
    setting("matinee.signing", "MATINEE_SIGNING")?.trim()?.takeIf { it.isNotEmpty() }?.let { path ->
        val file = File(path)
        val properties = Properties().apply {
            providers.fileContents(rootProject.layout.projectDirectory.file(file.absolutePath)).asText.orNull
                ?.let { load(it.reader()) }
                ?: throw GradleException("matinee.signing names $path, which can't be read")
        }
        val store = properties.getProperty("storeFile")
            ?: throw GradleException("$path has no storeFile")
        ReleaseSigning(properties, File(store).let { if (it.isAbsolute) it else File(file.absoluteFile.parentFile, store) })
    }

val matineeUrl: String = setting("matinee.url", "MATINEE_URL")?.trim().orEmpty()
val matineeToken: String = setting("matinee.token", "MATINEE_TOKEN")?.trim().orEmpty()

// Every part of Matinee has the version in the repository's root
// package.json, which `pnpm tag` sets. The version code packs it as
// major, minor, patch, two digits for each of the last two.
val matineeVersion: String =
    providers
        .fileContents(rootProject.layout.projectDirectory.file("../../package.json"))
        .asText
        .map { json ->
            Regex(""""version"\s*:\s*"([^"]+)"""").find(json)?.groupValues?.get(1)
                ?: throw GradleException("The root package.json has no version")
        }.get()
val matineeVersionCode: Int =
    Regex("""^(\d+)\.(\d+)\.(\d+)$""").find(matineeVersion)?.destructured?.let { (major, minor, patch) ->
        require(minor.toInt() < 100 && patch.toInt() < 100) {
            "Version $matineeVersion: minor and patch must stay under 100 to fit the version code"
        }
        major.toInt() * 10000 + minor.toInt() * 100 + patch.toInt()
    } ?: throw GradleException("Version $matineeVersion in the root package.json isn't major.minor.patch")

android {
    namespace = "dev.matinee.proto"
    compileSdk = 37
    compileSdkMinor = 1
    defaultConfig {
        applicationId = "io.github.zekurio.matinee"
        minSdk = 29
        targetSdk = 36
        versionCode = matineeVersionCode
        versionName = matineeVersion
        buildConfigField("String", "MATINEE_URL", quoteJavaString(matineeUrl))
        buildConfigField("String", "MATINEE_TOKEN", quoteJavaString(matineeToken))
        manifestPlaceholders["appLabel"] = "Matinee"
    }
    signingConfigs {
        releaseSigning?.let { signing ->
            create("release") {
                storeFile = signing.storeFile
                storePassword = signing.properties.getProperty("storePassword")
                keyAlias = signing.properties.getProperty("keyAlias")
                keyPassword = signing.properties.getProperty("keyPassword")
            }
        }
    }
    buildTypes {
        // Its own app beside a release, so one phone can keep both.
        debug {
            applicationIdSuffix = ".dev"
            manifestPlaceholders["appLabel"] = "Matinee Dev"
        }
        // Not debuggable, minified with R8 to strip unused Material Icons and library code.
        // Signed with the release key when matinee.signing names it, else the debug key.
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
    }
    // Android 13's per-app language setting lists the languages in res/.
    androidResources {
        generateLocaleConfig = true
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    // A release builds an APK for each ABI beside the universal one that runs
    // on all of them. Debug builds stay one APK. A bundle splits by ABI itself,
    // and with splits on AGP fails to shrink its resources.
    splits {
        abi {
            val tasks = gradle.startParameter.taskNames.map { it.lowercase() }
            isEnable = tasks.any { "release" in it } && tasks.none { "bundle" in it }
            reset()
            include("arm64-v8a", "armeabi-v7a", "x86", "x86_64")
            isUniversalApk = true
        }
    }
    // The canonical adaptive icon and its themed layer, from brand/.
    sourceSets.getByName("main").res.directories.add(rootProject.file("../../brand/android/res").path)
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    // The server client, accounts, brand, and player; it brings Compose UI,
    // serialization, OkHttp, Coil, and Media3 with it.
    implementation(project(":core"))
    // The Android TV interface (Material 3 for TV), launched via LEANBACK_LAUNCHER
    // or on TV devices. Kept in its own module so phone Material 3 never leaks in.
    implementation(project(":tv"))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.compose.material.icons.extended)
    implementation(libs.androidx.media3.ui.compose)
}
