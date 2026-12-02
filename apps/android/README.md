# Matinee for Android

A prototype of a native Android app for phones, written in Kotlin with
Jetpack Compose, Material 3 Expressive, and Media3. It tries out what a
native app would look and play like next to the Flutter app in
`apps/flutter`. It doesn't ship, and it has no sign-in yet: a build talks
to one server with one token, both set when it's built.

## Setting it up

The build reads the server and the token from `local.properties` in this
folder, which git ignores:

```properties
matinee.url=https://media.example.com
matinee.token=matinee_...
```

`MATINEE_URL` and `MATINEE_TOKEN` in the environment take precedence. The
build stops without a server address. Without a token, every call
answers 401.

Make the token in the web app under Settings → API tokens (see API tokens
in `apps/server/README.md`). Give it what the app's screens use: reading
titles and the catalog, playback, downloads, and requests. A screen that
needs a permission the token lacks shows the server's error. The token
ends up inside the APK, so keep builds to your own devices.

## Building

The flake's `android` shell has the JDK and the Android SDK. Gradle comes
from the wrapper here.

```sh
nix develop .#android -c ./gradlew assembleDebug    # from apps/android
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

It installs as `dev.matinee.proto`, "Matinee sketch", next to the Flutter
app. The version and version code come from the root `package.json`, as
for every part of Matinee.

## What's here

One file per screen or concern, in `app/src/main/java/dev/matinee/proto`:

- `App.kt`: the tabs (Home, Media, Explore, Downloads) and the routes
  between them.
- `Home.kt`, `Media.kt`, `Explore.kt`, `Title.kt`: browsing. Media filters
  by type, sort, and watched state. The title page shows the server's
  `probe` as badges and track lines.
- `Player.kt`, `Playback.kt`: the player. The server picks direct play,
  remux, or transcode, and the tracks, through `playback.start`. The
  player adds trickplay scrubbing, speed, sheets for audio, subtitles,
  quality, and episodes, a lock, fill, picture in picture, and gestures:
  double tap to skip, hold for 2×, drag for brightness and volume, pinch
  to fill.
- `Downloads.kt`, `DownloadStore.kt`: downloads through
  `downloads.resolve`, played offline from the file.
- `Api.kt`: REST calls under `/api/v1`. The models in it and in
  `Playback.kt` are written by hand for now, not generated from the
  contract.

Subtitles go through Media3's `SubtitleView`. Android's caption
preferences override the app's style field by field, so turning captions
on without picking colours keeps the outlined text.

## Licenses

The Red Hat Display and Red Hat Text fonts in `res/font` are under the
SIL Open Font License, in `licenses/red-hat-ofl.txt`. The build bundles
Jellyfin's FFmpeg decoder for Media3
(`org.jellyfin.media3:media3-ffmpeg-decoder`). Check its FFmpeg license
before handing APKs to anyone else.
