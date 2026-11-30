# Native app (`apps/native`)

Kotlin Multiplatform core (`:shared`), Compose Multiplatform UI (`:ui-compose`), Android and Android TV app (`:android`), and Apple iOS/iPadOS/tvOS Xcode project (`apple/`). See `README.md` in this folder and the root `AGENTS.md` for shared rules.

## Rules

- Build all screens from `ui/kit` and `ui/tv`. Do not import `androidx.compose.material` or `androidx.compose.material3` anywhere in `:ui-compose`. `KitBoundaryTest` enforces this.
- Keep platform-specific APIs behind `PlatformServices` in `:shared`. Apple code crosses from Kotlin to Swift through the synchronous callback delegates in `ApplePlatformBridge.kt` so Swift never deals with Kotlin coroutines or `Flow` types.
- Keep the player overlay transparent on `Route.Play`. Video renders underneath the Compose surface (`SurfaceView` on Android, `AVSampleBufferDisplayLayer` on Apple).
- Do not silently delete unreadable secrets on Keystore or Keychain errors. Surface `SecretStoreException` so a transient lock does not log the user out.
- Do not edit generated files by hand:
  - `shared/.../api/ContractModels.kt` and `ContractApi.kt` (`pnpm api:kotlin`)
  - `shared/.../l10n/AppStrings.g.kt` and `ServerMessages.g.kt` (`pnpm strings:kotlin`)
  - `ui-compose/.../ui/kit/ThemePresets.g.kt` (`pnpm themes:kotlin`)
  - `ui-compose/.../ui/kit/Lucide.g.kt` (`pnpm icons:kotlin`)
  - `ui-compose/.../ui/kit/LogoArt.g.kt` (`pnpm logo:kotlin`)
    Run `pnpm codegen` from the repository root after changing contracts, web locales, themes, icons, or brand SVGs.
- Never set a version number inside `apps/native/`. Gradle (`build.gradle.kts`) and Apple (`apple/scripts/version.sh`) read the root `package.json` and compute `major * 10000 + minor * 100 + patch`.

## Verification

- `just native check`: runs `:shared:jvmTest`, `:ui-compose:jvmTest`, and `:android:testDebugUnitTest`.
- `just native build`: builds the debug Android APK.
- `pnpm codegen:check`: checks every generated Kotlin file matches its source.
