# Repository tooling

Every script, generator, lint plugin, CI helper, and release script in Matinee lives here or beside the app whose files it writes. Root scripts are plain Node ESM (`.mjs`) with zero third-party dependencies where CI or release jobs run before `pnpm install`. TypeScript checks every `.mjs` script via `tsconfig.tools.json` (`pnpm typecheck:tools`) and every custom oxlint plugin via `tools/oxlint/tsconfig.json` (`pnpm typecheck:oxlint`).

## Directory map

- `tools/lib.mjs`: shared Node primitives (`root`, `packageJson`, `isMain`, `fail`, `run`, `read`, `env`, `setForWorkflow`).
- `tools/ci/changes.mjs`: maps git diffs against `PATHS_*` globs in `.github/workflows/ci.yml` so skipped jobs report green to the single `ci` gate. Tested by `tools/ci/changes.test.mjs`.
- `tools/codegen/lib.mjs`: strict CLI flag parsing (`--check`, `--help`; exits 2 on unknown args) and `syncGeneratedFiles()` used by the Flutter generators.
- `tools/codegen/run.mjs`: runs all five Flutter code generators in sequence (`pnpm codegen` / `pnpm codegen:check`).
- `tools/db/check.mjs`: validates Drizzle journal/snapshot integrity (`drizzle-kit check`), confirms the `Everyone` access group seed row is present, and verifies `packages/db/src/schema` has zero unmigrated drift (`pnpm db:check`).
- `tools/oxlint/anti-slop/`: custom oxlint rules enforcing schema parsing, strict typing, and `// SAFETY:` comments.
- `tools/oxlint/matinee/`: custom oxlint rules (`matinee/require-access-filter`, `matinee/no-arbitrary-font-size`). Tested end to end against the real oxlint binary in `tools/oxlint/matinee/index.test.mjs`.
- `tools/release/`: version validation (`version.mjs`), tagging (`tag.mjs`), Cachix pinning (`cache.mjs`), Android keystore writing (`keystore.mjs`), and release APK building/verification (`apk.mjs`). Tested by `tools/release/lib.test.mjs` (including Gradle and iOS `version.sh` formula agreement).

## What does what

| Command               | Script                                 | Reads                                                                     | Writes / effect                                                   | Checked in `pnpm verify`   |
| --------------------- | -------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------- |
| `pnpm codegen`        | `tools/codegen/run.mjs`                | All five generators below                                                 | All generated Flutter files                                       | Yes (`pnpm codegen:check`) |
| `pnpm api:dart`       | `apps/server/scripts/dart-api.ts`      | `apps/server/src/rpc/openapi.ts`                                          | `apps/flutter/lib/api/contract_{models,api}.dart`                 | Yes                        |
| `pnpm themes:dart`    | `apps/flutter/scripts/themes.mjs`      | `packages/ui/src/lib/theme-presets.ts`, `packages/contracts/src/theme.ts` | `apps/flutter/lib/kit/theme_presets.g.dart`                       | Yes                        |
| `pnpm icons:dart`     | `apps/flutter/scripts/lucide.mjs`      | `apps/web/node_modules/lucide`                                            | `apps/flutter/lib/kit/lucide.g.dart`                              | Yes                        |
| `pnpm logo:dart`      | `apps/flutter/scripts/logo.mjs`        | `brand/logo-{light,dark}.svg`                                             | `apps/flutter/lib/kit/logo.g.dart`                                | Yes                        |
| `pnpm strings:dart`   | `apps/flutter/scripts/web_strings.mjs` | `apps/web/src/i18n/locales/{en,de}/*.ts`, Flutter Dart files              | `apps/flutter/lib/l10n/app_{en,de}.arb`, `server_messages.g.dart` | Yes                        |
| `pnpm db:check`       | `tools/db/check.mjs`                   | `packages/db/src/schema`, `packages/db/drizzle`                           | None (fails on drift or missing seed)                             | Yes                        |
| `pnpm db:generate`    | `drizzle-kit generate`                 | `packages/db/src/schema/index.ts`                                         | New SQL + snapshot in `packages/db/drizzle`                       | Via `db:check`             |
| `pnpm test:tools`     | `node --test "tools/**/*.test.mjs"`    | `tools/**/*.test.mjs`                                                     | None                                                              | Yes                        |
| `just brand`          | `brand/render.sh`, `brand/wordmark.py` | `brand/*.svg`, Unbounded font                                             | Brand SVGs/PNGs, web favicon & `logo.gen.ts`, iOS/tvOS icons      | Manual                     |
| `just flutter pigeon` | `apps/flutter/justfile`                | `apps/flutter/pigeons/*.dart`                                             | Dart, Kotlin, and Swift platform channels                         | Manual                     |
| `just tag <ver>`      | `tools/release/tag.mjs`                | Root `package.json`, git state                                            | Bumps version, commits, tags, pushes to `origin`                  | Release workflow           |
| `matinee-postgres`    | `nix/dev-postgres.sh`                  | `$PGHOST`, `data/postgres`                                                | Starts or stops repo-local Postgres                               | `nix` CI job               |
