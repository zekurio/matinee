import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// The Android TV app. Unlike :app, a server address is optional: a TV can
// find a server on the LAN and sign in with a code from a phone. With
// matinee.url and matinee.token in apps/android/local.properties (gitignored),
// or MATINEE_URL and MATINEE_TOKEN in the environment, a fresh install starts
// signed in to that server. See apps/android/README.md.
val localProperties = Properties().apply {
    val file = rootProject.layout.projectDirectory.file("local.properties")
    providers.fileContents(file).asText.orNull?.let { load(it.reader()) }
}

fun setting(property: String, variable: String): String? =
    providers.environmentVariable(variable).orNull ?: localProperties.getProperty(property)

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
// package.json, which `just tag` sets. The version code packs it as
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
    namespace = "dev.matinee.tv"
    compileSdk = 37
    compileSdkMinor = 1
    defaultConfig {
        applicationId = "dev.matinee.proto.tv"
        minSdk = 29
        targetSdk = 36
        versionCode = matineeVersionCode
        versionName = matineeVersion
        buildConfigField("String", "MATINEE_URL", "\"$matineeUrl\"")
        buildConfigField("String", "MATINEE_TOKEN", "\"$matineeToken\"")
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
        // Not debuggable, so it runs as fast as a shipped app would. Signed
        // with the release key when matinee.signing names it, and with the
        // debug key otherwise, so any TV can install it for dogfooding.
        release {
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
    // The canonical adaptive icon and its themed layer, from brand/.
    sourceSets.getByName("main").res.directories.add(rootProject.file("../../brand/android/res").path)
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
