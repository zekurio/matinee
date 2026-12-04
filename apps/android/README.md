# Matinee for Android

Matinee's native Android apps, written in Kotlin with Jetpack Compose and
Media3: a phone app on Material 3 Expressive (`app`) and a TV app on
Material 3 for TV (`tv`), built on a shared `core` module. Both are
prototypes and don't ship. The phone app signs in with a username and
password, passkeys or single sign-on through the browser, or a code
approved on another device; the TV app discovers servers on the LAN or
takes an address and signs in by scanning a QR code.

## Setting it up

The phone app (`:app`) reads a server address, and optionally a token, from
`local.properties` in this folder, which git ignores:

```properties
matinee.url=https://media.example.com
matinee.token=matinee_...
```

`MATINEE_URL` and `MATINEE_TOKEN` in the environment take precedence. The
`:app` build stops without a server address; `:tv` treats both as optional,
since a TV discovers servers on the LAN or takes an address on screen. With
a token, a fresh install of either app starts signed in to that server;
without one, it opens on the sign-in screen.

Make the token in the web app under Settings → API tokens (see API tokens
in `apps/server/README.md`). Give it what the app's screens use: reading
titles and the catalog, playback, downloads, and requests. A screen that
needs a permission the token lacks shows the server's error. The token
ends up inside the APK, so keep builds to your own devices.

## Building

The flake's `android` shell has the JDK and the Android SDK. Gradle comes
from the wrapper here.

```sh
nix develop .#android -c ./gradlew :app:assembleDebug   # phone (from apps/android)
adb install -r app/build/outputs/apk/debug/app-debug.apk

nix develop .#android -c ./gradlew :tv:assembleDebug    # Android TV (from apps/android)
adb install -r tv/build/outputs/apk/debug/tv-debug.apk
```

For the phone app, a debug build installs as `dev.matinee.proto.dev`
("Matinee Dev") and a release build as `dev.matinee.proto` ("Matinee"),
so a phone can keep both. The TV app installs as `dev.matinee.proto.tv`
("Matinee TV"). The version and version code come from the root
`package.json`, as for every part of Matinee.

A debug build is slow to scroll and play, since Android doesn't optimize
a debuggable app. To use either app day to day, build a release:

```sh
nix develop .#android -c ./gradlew :app:assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk

nix develop .#android -c ./gradlew :tv:assembleRelease
adb install -r tv/build/outputs/apk/release/tv-release.apk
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

Three Gradle modules. `core` (`dev.matinee.core`) is what any Matinee app
for Android shares, with no Material and no WorkManager in it, so an app
on another design system builds on it as is. `app` (`dev.matinee.proto`)
is the phone app on Material 3 Expressive, and `tv` (`dev.matinee.tv`) is
the Android TV app on Material 3 for TV (`androidx.tv:tv-material`).

In `core/src/main/java/dev/matinee/core`:

- `Api.kt`: the signed-in client (`Server`), REST calls under `/api/v1`,
  and their models, written by hand for now, not generated from the
  contract. Also the answer cache, and `ArtImage` for artwork. Every request
  to the active server, artwork and streams included, sends the active
  profile as `Matinee-Profile`.
- `Accounts.kt`: the servers this device is signed in to, with tokens
  sealed by the Android Keystore, the viewing profile each one acts as, and
  their profiles kept as tiles, so "Who's watching?" draws at once on a cold
  launch.
- `AuthClient.kt`: talking to a server before signing in: checking an
  address, password and code sign-in, and keeping the sign-in.
- `Discovery.kt`: finding servers on the LAN, as
  `packages/contracts/src/discovery.ts` defines it.
- `Playback.kt`: `playback.start`, the device's codecs, and
  `PlaybackController`, which plays in Media3 and reports progress.
- `AppText.kt`: words and numbers outside composition, and `ServerText`:
  the server's English messages in the app's language, from
  `res/raw*/server_messages.json`. `pnpm codegen` writes those from the
  web app's catalogs, through `scripts/server-messages.mjs`.
- `Brand.kt`: the logo's colors, the dark palette, the Red Hat faces, and
  the mark.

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
- `Player.kt`: the player, on `core`'s `PlaybackController`. The server
  picks direct play, remux, or transcode, and the tracks, through
  `playback.start`. The player adds trickplay scrubbing, speed, sheets for audio, subtitles,
  quality, and episodes, a lock, fill, picture in picture, and gestures:
  double tap to skip, hold for 2×, drag for brightness and volume, pinch
  to fill.
- `Profiles.kt`: switching between the account's profiles in a sheet, and
  asking for a profile's PIN, in place of the app when the profile showing
  waits for it.
- `Downloads.kt`, `DownloadStore.kt`: downloads through
  `downloads.resolve`, played offline from the file, which `Playback.kt`
  hands the player.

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
- `Player.kt`: D-pad cinema player on `core`'s `PlaybackController` with
  trickplay scrubbing, intro/credits skip, Next Up countdown, side drawers
  for tracks and episodes, speed/quality/aspect-ratio controls, and Stats
  for Nerds.

Subtitles go through Media3's `SubtitleView`. Android's caption
preferences override the app's style field by field, so turning captions
on without picking colours keeps the outlined text.

## Licenses

The Red Hat Display and Red Hat Text fonts in `core/src/main/res/font`
are under the SIL Open Font License, in `licenses/red-hat-ofl.txt`. The build bundles
Jellyfin's FFmpeg decoder for Media3
(`org.jellyfin.media3:media3-ffmpeg-decoder`). Check its FFmpeg license
before handing APKs to anyone else.
