# Flutter app (`apps/flutter`)

Cross-platform Flutter client for Android phones/tablets, Android TV, iOS, iPadOS, and Apple TV. See `README.md` in this directory for platform player details and build prerequisites, and the root `AGENTS.md` for shared rules.

## Boundaries

- Only `lib/kit/` and `lib/app.dart` may import Material or Cupertino (`test/kit_boundary_test.dart` enforces this). Screens compose widgets from `lib/kit/`.
- Never hand-edit generated files:
  - `lib/api/contract_models.dart`, `lib/api/contract_api.dart` (`pnpm api:dart`)
  - `lib/kit/theme_presets.g.dart` (`pnpm themes:dart`)
  - `lib/kit/lucide.g.dart` (`pnpm icons:dart`)
  - `lib/kit/logo.g.dart` (`pnpm logo:dart`)
  - `lib/l10n/server_messages.g.dart` and web-sourced entries in `lib/l10n/app_{en,de}.arb` (`pnpm strings:dart`)
  - `lib/platform/*.g.dart`, Android/iOS/tvOS Pigeon files (`just flutter pigeon`)
- Keep business rules on the server. The single sanctioned client-side track/plan decision is offline playback (`lib/downloads/download_tracks.dart`).

## Recipes

### Sync generated files from the server, UI, or web

Run `pnpm codegen` from the repo root (or individual `pnpm api:dart`, `pnpm themes:dart`, `pnpm icons:dart`, `pnpm logo:dart`, `pnpm strings:dart`). Check freshness with `pnpm codegen:check`.

### Change platform channels

1. Edit `pigeons/*.dart`.
2. Run `just flutter pigeon` (runs `dart run pigeon` and patches the generated Swift files for tvOS).
3. Update the Android (`android/`), iOS (`ios/Runner/`), and tvOS (`tvos/`) implementations.

### Testing standards

Tests must check real invariants, state machines, protocol/security boundaries, or non-trivial regressions. Do not add tests for trivial predicates, animation tween curves, brittle layout pixel rects, or widgets verifying their own mocks.

## Verification

- `just flutter check`: runs `flutter analyze`, `dart format --set-exit-if-changed`, and `flutter test` (inside `nix develop .#flutter` when outside the shell).
- `just flutter android-test`: runs the Kotlin JVM tests under `android/`.
- `just flutter build`: builds the debug APK.
