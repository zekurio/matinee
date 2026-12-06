# Matinee for Android

Matinee's native Android app, written in Kotlin with Jetpack Compose and
Media3: one unified APK (`io.github.zekurio.matinee`) containing a phone
interface on Material 3 Expressive (`app`) and a 10-foot Android TV
interface on Material 3 for TV (`tv`), built on a shared `core` module.
On phones and tablets, the launcher opens the phone interface (username and
password, passkeys or single sign-on through the browser, or a code
approved on another device); on Android TV, `LEANBACK_LAUNCHER` (or TV
detection when opened from a non-Leanback launcher) opens the TV interface
(LAN discovery and QR sign-in).

## Setting it up

The app can optionally pre-configure a server address and token from
`local.properties` in this folder, which git ignores:

```properties
matinee.url=https://media.example.com
matinee.token=matinee_...
```

`MATINEE_URL` and `MATINEE_TOKEN` in the environment take precedence. Both
are optional: with a URL and token, a fresh install starts signed in to
that server; without them, it opens on the sign-in screen.

Make the token in the web app under Settings → API tokens (see API tokens
in `apps/server/README.md`). Give it what the app's screens use: reading
titles and the catalog, playback, downloads, and requests. A screen that
needs a permission the token lacks shows the server's error. The token
ends up inside the APK, so keep builds to your own devices.

## Building

The flake's `android` shell has the JDK and the Android SDK. Gradle comes
from the wrapper here.

```sh
nix develop .#android -c ./gradlew :core:testDebugUnitTest :app:assembleDebug   # from apps/android
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Dependency versions are managed in `gradle/libs.versions.toml`. Release
builds enable R8 shrinking and resource shrinking using `app/proguard-rules.pro`.

A debug build installs as `io.github.zekurio.matinee.dev` ("Matinee Dev")
and a release build as `io.github.zekurio.matinee` ("Matinee"), so a device
can keep both. The same APK installs on phones, tablets, and Android TV.
The version and version code come from the root `package.json`, as for
every part of Matinee.

A debug build is slow to scroll and play, since Android doesn't optimize
a debuggable app. To use the app day to day, build a release (which
produces per-ABI APKs plus a universal APK):

```sh
nix develop .#android -c ./gradlew :app:assembleRelease
adb install -r app/build/outputs/apk/release/app-universal-release.apk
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

Three Gradle modules. `core` (`dev.matinee.core`) is what both interfaces
share, with no Material and no WorkManager in it. `tv` (`dev.matinee.tv`)
is a library module with the Android TV interface on Material 3 for TV
(`androidx.tv:tv-material`), kept separate so phone Material 3 never leaks
in. `app` (`io.github.zekurio.matinee`) is the phone interface on Material 3
Expressive and packages `:tv` into the single APK.

In `core/src/main/java/dev/matinee/core`:

- `Server.kt`, `Cache.kt`, `Models.kt`, `Api.kt`, `ArtImage.kt`: the
  signed-in HTTP client (`Server`), typed REST calls under `/api/v1` (`Api`),
  request/response models, answer cache, and `ArtImage` for artwork. Every
  request to the active server, artwork and streams included, sends the active
  profile as `Matinee-Profile`.
- `GeneratedContract.kt`: REST endpoint paths, `Matinee-Profile` header name,
  and shared enum constants generated from `packages/contracts` via
  `pnpm contract:android` (`pnpm codegen`).
- `Accounts.kt`: the servers this device is signed in to, with tokens
  sealed by the Android Keystore, the viewing profile each one acts as, and
  their profiles kept as tiles, so "Who's watching?" draws at once on a cold
  launch.
- `AuthClient.kt`, `DeviceCodeSession.kt`: talking to a server before signing
  in: checking an address, password and RFC 8628 device-code polling, and
  keeping the sign-in.
- `Discovery.kt`: finding servers on the LAN, as
  `packages/contracts/src/discovery.ts` defines it.
- `Playback.kt`, `Media3Engine.kt`, `MpvEngine.kt`, `PlayerFoundation.kt`,
  `OfflineProgress.kt`: `playback.start`, the device's codecs,
  `PlaybackController` (Media3 by default with an optional embedded libmpv
  engine selectable in Settings on both phone and TV, SSE presence, progress
  reporting, offline local track selection), shared trickplay tile caching and
  subtitle/track helpers, and queued offline playback progress syncing.
- `LibraryPager.kt`, `Formatters.kt`: shared library/collection paging state
  and bitrate/runtime formatting used by both `:app` and `:tv`.
- `AppText.kt`: words and numbers outside composition, and `ServerText`:
  the server's English messages in the app's language, from
  `res/raw*/server_messages.json`. `pnpm codegen` writes those from the
  web app's catalogs, through `scripts/server-messages.mjs`.
- `Brand.kt`: the logo's colors, the dark and light palettes, the Red Hat faces, the
  mark, and the shared `MatineeWordmark`.

Unit tests for `:core` live in `core/src/test/java/dev/matinee/core/`.

The words more than one screen uses, and the few `core` says itself, are
in `core/src/main/res`; each app keeps the rest. An app reads the shared
ones as `dev.matinee.core.R`.

One file per screen or concern in the phone app, in
`app/src/main/java/dev/matinee/proto`:

- `App.kt`: the tabs (Home, Media, Explore, Downloads) and the routes
  between them.
- `Home.kt`, `Media.kt`, `Explore.kt`, `Title.kt`, `CatalogTitle.kt`:
  browsing. Media filters by type, sort, and watched state. The title page
  shows the server's `probe` as badges and track lines. A catalog title
  that isn't in a library has a page of its own, and asking for it opens
  a sheet.
- `Player.kt`, `PlayerSheets.kt`: the player, on `core`'s `PlaybackController`.
  The server picks direct play, remux, or transcode, and the tracks, through
  `playback.start`. The player adds trickplay scrubbing, speed, sheets for audio
  and subtitles (including local track picking for offline downloads), quality,
  and episodes, a lock, fill, picture in picture, and gestures: double tap to
  skip, hold for 2×, drag for brightness and volume, pinch to fill.
- `Profiles.kt`: switching between the account's profiles in a sheet, and
  asking for a profile's PIN, in place of the app when the profile showing
  waits for it.
- `Downloads.kt`, `DownloadStore.kt`, `DownloadWorker.kt`, `DownloadSheet.kt`:
  a film or an episode through `downloads.resolve`, and whole seasons or shows
  through `downloads.scope`, whose episodes join one queue that a single
  WorkManager job works through in order, resolving each when its turn
  comes. Played offline from the file, which `Playback.kt` hands the
  player, stepping to the episodes either side that are on the phone too.

One file per screen or concern in the TV app, in
`tv/src/main/java/dev/matinee/tv`:

- `TvApp.kt`, `TvTheme.kt`, `TvComponents.kt`, `TvPrefs.kt`: the modal
  navigation drawer shell, kept-alive page stack with D-pad focus memory,
  TV theme and components, and local TV preferences.
- `SignIn.kt`: LAN discovery, server address check, and QR sign-in
  (rendered with ZXing).
- `Home.kt`, `Media.kt`, `Search.kt`, `Explore.kt`: 10-foot browsing with
  a featured hero, Continue watching and Next up shelves, library and
  collection grids, unified library/catalog search, and Discover rails.
- `Title.kt`, `CatalogTitle.kt`, `Person.kt`: full-bleed backdrop detail
  pages for movies, shows, catalog requests, and cast/crew filmographies.
- `ProfilePicker.kt`: "Who's watching?", every profile of every account
  on the TV in one row, with a D-pad PIN pad for a profile that takes one.
  It opens on a cold launch when there's more than one profile to pick
  (Settings can turn that off), from Switch profile, and in place of the
  app when the profile showing waits for its PIN.
- `Profile.kt`, `Settings.kt`: 30-day activity summary, with Switch
  profile and Lock in its header, and a two-pane settings screen for
  servers, accounts and profiles, languages, playback, library, and about.
- `Player.kt`, `PlayerDrawers.kt`: D-pad cinema player on `core`'s
  `PlaybackController` with trickplay scrubbing, intro/credits skip, Next Up
  countdown, side drawers for tracks and episodes, speed/quality/aspect-ratio
  controls, admin notice banners, and Stats for Nerds.

Subtitles go through Media3's `SubtitleView`. Android's caption
preferences override the app's style field by field, so turning captions
on without picking colours keeps the outlined text.

## Licenses

The Red Hat Display and Red Hat Text fonts in `core/src/main/res/font`
are under the SIL Open Font License, in `licenses/red-hat-ofl.txt`. The build bundles
Jellyfin's FFmpeg decoder for Media3
(`org.jellyfin.media3:media3-ffmpeg-decoder`). Check its FFmpeg license
before handing APKs to anyone else.
