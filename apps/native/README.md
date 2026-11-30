# Matinee native app

One Kotlin Multiplatform and Compose Multiplatform codebase for Android phones, Android tablets, Android TV, iPhone, iPad, and Apple TV.

## Layout

- `shared/`: Kotlin Multiplatform core. Generated API models and client (`api/ContractModels.kt`, `api/ContractApi.kt`), origin-pinned Ktor HTTP transport, session store and multi-server switching, OIDC PKCE and passkey browser auth, TV device code polling, LAN discovery, playback orchestration (direct play, stream, transcode, failover, diagnostics report), offline downloads controller, Watch Next coordinator, router, and generated strings.
- `ui-compose/`: shared Compose Multiplatform UI with both handset/tablet screens and 10-foot TV screens. Contains the UI kit (`ui/kit/`), TV kit (`ui/tv/`), artwork and BlurHash rendering (`ui/media/`), transparent video overlay and controls (`ui/player/`), all screens (`ui/screens/`), and the Apple host entry point (`MatineeAppleEntry.kt`).
- `android/`: Android and Android TV application. Hosts `libmpv` and Media3 (with FFmpeg audio decoders), transparent `ComposeView` stacked over `SurfaceView`, WorkManager background downloads, Android TV Watch Next (`TvContract.WatchNextPrograms`), display refresh rate switching, PiP, MediaSession notification controls, CameraX + ZXing QR scanner, Custom Tabs PKCE callback, Android Keystore AES-GCM secret storage, and Android 12+ Material You accents.
- `apple/`: XcodeGen project (`project.yml`) with two targets, `Matinee-iOS` (iPhone and iPad) and `Matinee-tvOS` (Apple TV). Both link `MatineeApp.framework` and `MPVKit`, render into an `AVSampleBufferDisplayLayer` behind the transparent Compose view controller, and share `ApplePlaybackRelay`, Keychain storage, `NowPlaying`, and `MpvEngine`. iOS adds background `URLSession` downloads, PiP, `ASWebAuthenticationSession`, `PHPickerViewController`, and `AVCaptureSession` QR scanning. tvOS adds Siri Remote Play/Pause and Menu back handling.
- `scripts/`: Node generators for theme presets, Lucide icons, logo paths, and shared strings. Run them all with `pnpm codegen` from the repository root.

## Build and test

Enter the Nix shell or call `just native <recipe>` from the repository root:

```sh
nix develop .#native
just native check          # shared JVM tests, Compose UI tests, Android unit tests
just native build          # debug Android APK
just native install        # install on a connected Android device or emulator
```

On macOS, generate the Xcode project and open it:

```sh
cd apps/native/apple
xcodegen generate
open Matinee.xcodeproj
```

Apple TV Compose builds use `dev.sajidali.compose-tvos` on top of JetBrains Compose Multiplatform. The Gradle framework build runs automatically as an Xcode pre-build script (`scripts/build-framework.sh`) with `-Pmatinee.android=false`, and `scripts/version.sh` stamps `CFBundleShortVersionString` and `CFBundleVersion` from the root `package.json`.

## Platform status

- Android phones, Android tablets, and Android TV build and run their JVM and Compose tests in CI on Linux.
- iPhone, iPad, and Apple TV compile unsigned app bundles in CI on `macos-26`.

## License

GPL-3.0-only. This app links GPL builds of FFmpeg and libmpv. See [LICENSE](LICENSE).
