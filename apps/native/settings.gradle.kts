pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

plugins {
    id("dev.sajidali.compose-tvos") version "1.4.2"
}

composeTvos {
    // Official-first resolution keeps Android, JVM, and iOS on JetBrains
    // artifacts while redirecting tvOS targets to published tvOS klibs.
    composeGradlePluginVersion.set("1.12.0")
}

// Android AAR from edde746/mpv-build at 6dbda06021b128b7adc30161bf7870977e575135.
val mpvRevision = "d633bbc71269"
val mpvSha256 = "4bf8a9720bfdec00cb854fc73095ee3d322afc3caaa66d6322ad1dd4abc69df7"
val mpvVerified = Regex(
    """<component group="edde746" name="mpv-android" version="${Regex.escape(mpvRevision)}">\s*""" +
        """<artifact name="mpv-android-${Regex.escape(mpvRevision)}\.aar">\s*""" +
        """<sha256 value="${Regex.escape(mpvSha256)}"""",
)
check(
    mpvVerified.containsMatchIn(
        providers.fileContents(layout.rootDirectory.file("gradle/verification-metadata.xml")).asText.get(),
    ),
) {
    "gradle/verification-metadata.xml does not verify edde746:mpv-android:$mpvRevision against $mpvSha256"
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
        exclusiveContent {
            forRepository {
                ivy {
                    name = "mpv-build"
                    url = uri("https://github.com/edde746/mpv-build/releases/download/binaries-f78e66727714")
                    patternLayout { artifact("[artifact]-[revision].[ext]") }
                    metadataSources { artifact() }
                }
            }
            filter { includeModule("edde746", "mpv-android") }
        }
    }
}

rootProject.name = "matinee-native"

// Hosts without an Android SDK (such as macOS runners building iOS and tvOS)
// pass -Pmatinee.android=false or MATINEE_ANDROID=false.
val androidEnabled = providers
    .gradleProperty("matinee.android")
    .orElse(providers.environmentVariable("MATINEE_ANDROID"))
    .map(String::toBoolean)
    .getOrElse(true)

// Every part of Matinee shares the version in the repository's root package.json.
val matineeVersion: String = providers
    .fileContents(layout.rootDirectory.file("../../package.json"))
    .asText
    .map { json ->
        Regex(""""version"\s*:\s*"([^"]+)"""").find(json)?.groupValues?.get(1)
            ?: throw GradleException("The root package.json has no version")
    }
    .get()

val matineeVersionCode: Int = Regex("""^(\d+)\.(\d+)\.(\d+)$""")
    .find(matineeVersion)
    ?.destructured
    ?.let { (major, minor, patch) ->
        require(minor.toInt() < 100 && patch.toInt() < 100) {
            "Version $matineeVersion: minor and patch must stay under 100 to fit the version code"
        }
        major.toInt() * 10000 + minor.toInt() * 100 + patch.toInt()
    }
    ?: throw GradleException("Version $matineeVersion in the root package.json isn't major.minor.patch")

gradle.beforeProject {
    extensions.extraProperties["matinee.android"] = androidEnabled
    extensions.extraProperties["matinee.version"] = matineeVersion
    extensions.extraProperties["matinee.versionCode"] = matineeVersionCode
    extensions.extraProperties["mpv.aar"] = "edde746:mpv-android:$mpvRevision@aar"
}

include(":shared", ":ui-compose")
if (androidEnabled) {
    include(":android")
}
