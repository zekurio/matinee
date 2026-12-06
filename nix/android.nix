# The native Android app's toolchain: a JDK and an Android SDK with
# the platforms apps/android compiles against. Gradle itself comes from
# the wrapper in apps/android. The SDK is unfree, so this takes nixpkgs
# with the Android SDK license accepted; entering the shell accepts it.
#
#   nix develop .#android -c ./gradlew :app:assembleDebug   (from apps/android)
{ nixpkgs, system }:
let
  pkgs = import nixpkgs {
    inherit system;
    config = {
      allowUnfree = true;
      android_sdk.accept_license = true;
    };
  };

  # Keep in step with compileSdk, compileSdkMinor, and targetSdk in
  # apps/android/app/build.gradle.kts.
  platformVersions = [
    "36"
    "37.1"
  ];
  buildToolsVersion = "36.0.0";

  sdk =
    (pkgs.androidenv.composeAndroidPackages {
      inherit platformVersions;
      buildToolsVersions = [ buildToolsVersion ];
      includeNDK = false;
      includeSources = false;
    }).androidsdk;
  home = "${sdk}/libexec/android-sdk";

  jdk = pkgs.jdk21;
in
{
  android = pkgs.mkShell (
    {
      name = "matinee-android";
      packages = [
        sdk
        jdk
      ];
      JAVA_HOME = jdk.home;
      ANDROID_HOME = home;
      ANDROID_SDK_ROOT = home;
    }
    # On Linux, Gradle downloads aapt2 from Maven, a binary built for other
    # Linux systems. Use the SDK's, which Nix patched to run here.
    // pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
      GRADLE_OPTS = "-Dorg.gradle.project.android.aapt2FromMavenOverride=${home}/build-tools/${buildToolsVersion}/aapt2";
    }
  );
}
