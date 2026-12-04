# Matinee for Android

Matinee's native app for Android phones, written in Kotlin with Jetpack
Compose, Material 3 Expressive, and Media3. It's still a prototype and
doesn't ship. It signs in to one or more servers: with a username and
password, through the browser for a passkey or single sign-on, or with a
code approved on a device that's already signed in.

## Setting it up

The build reads a server address, and optionally a token, from
`local.properties` in this folder, which git ignores:

```properties
matinee.url=https://media.example.com
matinee.token=matinee_...
```

`MATINEE_URL` and `MATINEE_TOKEN` in the environment take precedence. The
build stops without a server address. With a token, a fresh install starts
signed in to that server; without one, it opens on the sign-in screen.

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

A debug build installs as `dev.matinee.proto.dev`, "Matinee Dev", and a
release build as `dev.matinee.proto`, "Matinee", so a phone can keep
both. The version and version code come from the root `package.json`, as
for every part of Matinee.

A debug build is slow to scroll and play, since Android doesn't optimize
a debuggable app. To use the app day to day, build a release:

```sh
nix develop .#android -c ./gradlew assembleRelease  # from apps/android
adb install -r app/build/outputs/apk/release/app-release.apk
```

A release signs with the release key when `local.properties` (or
`MATINEE_SIGNING`) names its `keystore.properties`, a file kept outside
the repository with `storeFile`, `storePassword`, `keyAlias`, and
`keyPassword`:

```properties
matinee.signing=/home/you/matinee-android-signing/keystore.properties
```

Without it, a release signs with the debug key. Android only updates an
app with an APK signed by the same key, so a phone that has one kind
needs the app uninstalled before it takes the other.

## What's here

One file per screen or concern, in `app/src/main/java/dev/matinee/proto`:

- `App.kt`: the tabs (Home, Media, Explore, Downloads) and the routes
  between them.
- `Home.kt`, `Media.kt`, `Explore.kt`, `Title.kt`, `CatalogTitle.kt`:
  browsing. Media filters by type, sort, and watched state. The title page
  shows the server's `probe` as badges and track lines. A catalog title
  that isn't in a library has a page of its own, and asking for it opens
  a sheet.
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
- `ServerText.kt`: the server's English messages in the app's language,
  from `res/raw*/server_messages.json`. `pnpm codegen` writes those from
  the web app's catalogs, through `scripts/server-messages.mjs`.

Subtitles go through Media3's `SubtitleView`. Android's caption
preferences override the app's style field by field, so turning captions
on without picking colours keeps the outlined text.

## Licenses

The Red Hat Display and Red Hat Text fonts in `res/font` are under the
SIL Open Font License, in `licenses/red-hat-ofl.txt`. The build bundles
Jellyfin's FFmpeg decoder for Media3
(`org.jellyfin.media3:media3-ffmpeg-decoder`). Check its FFmpeg license
before handing APKs to anyone else.
