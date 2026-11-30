# Repository tooling

Every script, generator, lint plugin, CI helper, and release script in Matinee lives here or beside the app whose files it writes. Root scripts are plain Node ESM (`.mjs`) with zero third-party dependencies where CI or release jobs run before `pnpm install`. TypeScript checks every `.mjs` script via `tsconfig.tools.json` (`pnpm typecheck:tools`) and every custom oxlint plugin via `tools/oxlint/tsconfig.json` (`pnpm typecheck:oxlint`).

## Directory map

- `tools/lib.mjs`: shared zero-dependency Node helpers (`root`, `packageJson`, `isMain`, `fail`, `run`, `read`, `env`, `setForWorkflow`).
- `tools/ci/changes.mjs`: maps git diffs against `PATHS_*` globs in `.github/workflows/ci.yml` so skipped jobs report green to the single `ci` gate. Tested by `tools/ci/changes.test.mjs`.
- `tools/codegen/lib.mjs`: strict CLI flag parsing (`--check`, `--help`; exits 2 on unknown args) and `syncGeneratedFiles()` used by the Kotlin generators.
- `tools/codegen/run.mjs`: runs all five Kotlin code generators in sequence (`pnpm codegen` / `pnpm codegen:check`).
- `tools/db/check.mjs`: validates Drizzle journal/snapshot integrity (`drizzle-kit check`), confirms the `Everyone` access group seed row is present, and verifies `packages/db/src/schema` has zero unmigrated drift (`pnpm db:check`).
- `tools/nix/update-pnpm-hash.mjs`: builds `.#matinee`, takes the `pnpmDepsHash` the build reports when it's wrong, writes it to `nix/package.nix`, and builds again (`just update-pnpm-hash`).
- `tools/oxlint/anti-slop/`: custom oxlint rules enforcing schema parsing, strict typing, and `// SAFETY:` comments.
- `tools/oxlint/matinee/`: custom oxlint rules (`matinee/require-access-filter`, `matinee/no-arbitrary-font-size`). Tested end to end against the real oxlint binary in `tools/oxlint/matinee/index.test.mjs`.
- `tools/release/`: version validation (`version.mjs`), tagging (`tag.mjs`), Cachix pinning (`cache.mjs`), Android keystore writing (`keystore.mjs`), and release APK building and verification (`apk.mjs`). `tag.mjs` parses its own arguments, checks the new version against the highest release tag, and stops after the checks when given `--dry-run`. Tested by `tools/release/lib.test.mjs` (including Gradle and Apple `version.sh` formula agreement).

## What does what

| Command                                          | Script                                 | Reads                                                                      | Writes / effect                                                                                                                                    | Checked in `pnpm verify`   |
| ------------------------------------------------ | -------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| `pnpm codegen`, `just codegen`                   | `tools/codegen/run.mjs`                | All five generators below                                                  | All generated Kotlin files in `apps/native`                                                                                                        | Yes (`pnpm codegen:check`) |
| `pnpm api:kotlin`                                | `apps/server/scripts/kotlin-api.ts`    | `apps/server/src/rpc/openapi.ts`                                           | `apps/native/shared/.../api/Contract{Models,Api}.kt`                                                                                               | Yes                        |
| `pnpm themes:kotlin`                             | `apps/native/scripts/themes.mjs`       | `packages/ui/src/lib/theme-presets.ts`, `packages/contracts/src/theme.ts`  | `apps/native/ui-compose/.../ui/kit/ThemePresets.g.kt`                                                                                              | Yes                        |
| `pnpm icons:kotlin`                              | `apps/native/scripts/lucide.mjs`       | `apps/web/node_modules/lucide`                                             | `apps/native/ui-compose/.../ui/kit/Lucide.g.kt`                                                                                                    | Yes                        |
| `pnpm logo:kotlin`                               | `apps/native/scripts/logo.mjs`         | `brand/logo-{light,dark}.svg`                                              | `apps/native/ui-compose/.../ui/kit/LogoArt.g.kt`                                                                                                   | Yes                        |
| `pnpm strings:kotlin`                            | `apps/native/scripts/web_strings.mjs`  | `apps/web/src/i18n/locales/{en,de}/*.ts`, `apps/native/shared/i18n/*.json` | `apps/native/shared/.../l10n/{AppStrings,ServerMessages}.g.kt`                                                                                     | Yes                        |
| `pnpm db:check`                                  | `tools/db/check.mjs`                   | `packages/db/src/schema`, `packages/db/drizzle`                            | None (fails on drift or missing seed)                                                                                                              | Yes                        |
| `pnpm db:generate`                               | `drizzle-kit generate`                 | `packages/db/src/schema/index.ts`                                          | New SQL + snapshot in `packages/db/drizzle`                                                                                                        | Via `db:check`             |
| `pnpm db:smoke`                                  | `packages/db/src/smoke.ts`             | A live Postgres and the migrations in `packages/db/drizzle`                | None (migrates a throwaway database, then checks an advisory lock, `pg_trgm`, a trigger, and a `CHECK` constraint, and drops it)                   | `db` CI job                |
| `pnpm test:tools`                                | `node --test "tools/**/*.test.mjs"`    | `tools/**/*.test.mjs`                                                      | None                                                                                                                                               | Yes                        |
| `just brand`                                     | `brand/render.sh`, `brand/wordmark.py` | `brand/*.svg`, Unbounded font                                              | Brand SVGs/PNGs, web favicon & `logo.gen.ts`, native initials font, iOS/tvOS icons                                                                 | Manual                     |
| `just lint-sh`                                   | `shellcheck`, from the dev shell       | The repository's shell scripts                                             | None (fails on a finding)                                                                                                                          | `shellcheck` CI job        |
| `just update-pnpm-hash`                          | `tools/nix/update-pnpm-hash.mjs`       | `pnpm-lock.yaml`, `nix/package.nix`                                        | Rewrites `pnpmDepsHash` in `nix/package.nix`                                                                                                       | `nix flake check`          |
| `just tag <version> [--dry-run] [--allow-older]` | `tools/release/tag.mjs`                | Root `package.json`, git tags and state                                    | Bumps the version, commits, tags, and pushes; `--dry-run` only checks and prints the plan; `--allow-older` permits a version below the highest tag | Release workflow           |
| `matinee-postgres`                               | `nix/dev-postgres.sh`                  | `$PGHOST`, `data/postgres`                                                 | Starts or stops repo-local Postgres                                                                                                                | `nix` CI job               |

`just` lists every shortcut, and `justfile` says what each one runs.

## CI

`.github/workflows/ci.yml` runs every check, and a `changes` job first says which ones apply (see `tools/ci/changes.mjs`). A pull request's checkout is GitHub's merge of the branch into its base, so it diffs `HEAD^1..HEAD`, which is exactly the pull request even after main moved; a push diffs against `github.event.before`. Without a base, as on a manual run, every check runs. The `ci` job needs all of them, and a job that was skipped passes it; only a failure or a cancellation fails it.

- `checks`: `pnpm verify` and `pnpm build`, plus an advisory `pnpm audit` that doesn't fail `ci`.
- `shellcheck`: `shellcheck` over `nix/dev-postgres.sh`, `brand/render.sh`, and `apps/native/apple/scripts/*.sh`, the same list `just lint-sh` checks.
- `db`: a `postgres:17` service, then `pnpm db:smoke`.
- `native`: runs `just native check` (shared JVM tests, Compose UI tests, Android JVM tests) and `just native build` (debug APK), on pull requests.
- `native-ios`, `native-tvos`: generates the Xcode project with `xcodegen` and builds unsigned debug/release app bundles on `macos-26`, on pull requests.
- `nix`: `nix fmt -- --ci`, `nix flake check`, and the dev shell's Postgres. It skips a `just tag` release commit, whose tag's own workflow runs it.
