# The native app's toolchain: a JDK, Gradle, ktlint, Node, and an Android SDK
# for building the Kotlin Multiplatform / Compose Multiplatform client.
# The Android SDK is unfree, so this takes nixpkgs with the Android SDK license
# accepted; entering the shell accepts it.
#
#   nix develop .#native -c just native build
#   just native build                             (the same, from anywhere)
#
# No emulator: run the app on one from your own SDK or through T3 Devices.
{ nixpkgs, system }:
let
  pkgs = import nixpkgs {
    inherit system;
    config = {
      allowUnfree = true;
      android_sdk.accept_license = true;
    };
  };

  platformVersions = [
    "37.0"
  ];
  buildToolsVersion = "37.0.0";
  buildToolsVersions = [
    "36.0.0"
    buildToolsVersion
  ];
  ndkVersion = "28.2.13676358";
  cmakeVersion = "3.22.1";

  sdk =
    (pkgs.androidenv.composeAndroidPackages {
      inherit platformVersions buildToolsVersions;
      includeNDK = true;
      ndkVersions = [ ndkVersion ];
      cmakeVersions = [ cmakeVersion ];
      includeSources = false;
    }).androidsdk;
  home = "${sdk}/libexec/android-sdk";

  jdk = pkgs.jdk21;

  skikoLibs = pkgs.lib.optionals pkgs.stdenv.hostPlatform.isLinux [
    pkgs.libGL
    pkgs.fontconfig
    pkgs.freetype
    pkgs.libx11
    pkgs.libxext
    pkgs.libxrender
    pkgs.libxtst
    pkgs.libxi
    pkgs.stdenv.cc.cc.lib
  ];
in
{
  native = pkgs.mkShell {
    name = "matinee-native";
    packages = [
      sdk
      jdk
      pkgs.gradle_9
      pkgs.ktlint
      pkgs.just
      pkgs.nodejs_24
    ];
    # apps/native/justfile runs Gradle directly when it sees this, and
    # through this shell otherwise.
    MATINEE_NATIVE_SHELL = "1";
    JAVA_HOME = jdk.home;
    ANDROID_HOME = home;
    ANDROID_SDK_ROOT = home;
    ANDROID_NDK_HOME = "${home}/ndk/${ndkVersion}";
    LD_LIBRARY_PATH = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux (
      pkgs.lib.makeLibraryPath skikoLibs
    );
    # Gradle downloads aapt2 from Maven, a binary built for FHS Linux. Use the
    # SDK's aapt2, which Nix patched to run here.
    GRADLE_OPTS = "-Dorg.gradle.project.android.aapt2FromMavenOverride=${home}/build-tools/${buildToolsVersion}/aapt2";
  };
}
