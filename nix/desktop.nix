# The Flutter app as a Linux desktop package: the Flutter SDK's
# buildFlutterApplication, with the app's icons, desktop entry, and
# AppStream metadata beside it. Version and dependencies are the root
# package.json's and apps/flutter/pubspec.lock's, so a release bumps them
# once.
#
#   nix build .#matinee-desktop
#   ./result/bin/matinee
{
  lib,
  flutter,
  mpv-unwrapped,
  libsecret,
  libGL,
  wayland,
}:

let
  version = (lib.importJSON ../package.json).version;
in
flutter.buildFlutterApplication {
  pname = "matinee";
  inherit version;

  # The runner reads the version from the repository's package.json, so the
  # build needs the whole repository, not just apps/flutter.
  src = lib.cleanSource ../.;
  sourceRoot = "source/apps/flutter";
  autoPubspecLock = ../apps/flutter/pubspec.lock;

  # libmpv plays the video, libsecret keeps the session token in the
  # desktop's secret store, and the runner links EGL and GL for Flutter's
  # surface and the video's. gdkwayland.h, which the video output includes,
  # needs Wayland's headers.
  buildInputs = [
    mpv-unwrapped
    libsecret
    libGL
    wayland
  ];

  postInstall = ''
    install -Dm644 ${../apps/flutter/linux/io.github.zekurio.matinee.desktop} \
      $out/share/applications/io.github.zekurio.matinee.desktop
    install -Dm644 ${../apps/flutter/linux/io.github.zekurio.matinee.metainfo.xml} \
      $out/share/metainfo/io.github.zekurio.matinee.metainfo.xml
    mkdir -p $out/share/icons/hicolor
    cp -r ${../apps/flutter/linux/icons/hicolor}/. $out/share/icons/hicolor/
  '';

  meta = {
    description = "Watch your movies and shows from your own Matinee server";
    homepage = "https://github.com/zekurio/matinee";
    license = lib.licenses.gpl3Only;
    mainProgram = "matinee";
    platforms = [
      "x86_64-linux"
      "aarch64-linux"
    ];
  };
}
