# Server (`apps/server`)

Hono + oRPC API server, media scanner, metadata pipeline, transcoding/download engine, and background job queues. See `README.md` in this directory for configuration, hosting, and runtime behavior, and the root `AGENTS.md` for shared rules.

## Recipes

### Add an RPC procedure

1. Define input/output schemas with `t` in `packages/contracts/src/` and attach the route and required permission from `PERMISSIONS` (`packages/contracts/src/permissions.ts`) in the matching `contract-*.ts` file.
2. Add any new shared output model to `commonSchemas` in `apps/server/src/rpc/openapi.ts` so generated clients get a named type for it.
3. Implement the handler under `apps/server/src/rpc/`. Check capabilities via `can(viewer, permission)` from `src/access/viewer.ts`, never by inspecting `role`.
4. Filter every request-path read of `library`, `title`, or `mediaItem` using `visibleLibraries`, `visibleTitles`, `visibleItems`, `inLibraries`, or `inLibrariesArg` (enforced by `matinee/require-access-filter`). Add an `// ACCESS:` comment only when deriving from an already verified visible row.
5. Run `pnpm verify`. The Android app's models are written by hand, so update `Api.kt` or `Playback.kt` in `apps/android` if it reads what changed.

### Change the database schema

1. Edit the domain table file under `packages/db/src/schema/`. Reuse `createdAt` and `instant` from `packages/db/src/schema/columns.ts`.
2. Generate the migration with `pnpm db:generate --name <snake_case_name>`.
3. Verify zero drift and snapshot integrity with `pnpm db:check`.
4. Note that `0000_initial_schema.sql` seeds the built-in `Everyone` access group; keep that row intact if squashing pre-1.0 migrations.

### Add a persisted admin settings group

Use `defineSettingStore` (single key) or `cachedLoader` + `upsertSetting`/`deleteSetting` (multi-key) from `apps/server/src/settings-store.ts`. Do not write another module-level `saved`/`loading` promise dance.

### Add background work or live updates

- Background work goes through `defineQueue` in `src/jobs/queue.ts` (register its id in `JOB_QUEUE_IDS` in `packages/contracts/src/jobs.ts`). Periodic sweeps go in `src/jobs/tasks.ts`. Never wait on another job of the same queue.
- Live updates publish a topic in `src/realtime/events.ts`, stream via `follow(...)` or `events.subscribe(..., { signal: streamSignal(signal) })`, and never omit `streamSignal`.

## Verification

- `pnpm test:server`: runs pure server tests (`src/**/*.test.ts`). Add tests for invariants, ranking/access logic, parsers, and state machines; skip trivial wrappers.
- `pnpm db:check`: checks Drizzle schema and migration parity.
- `pnpm verify`: runs formatting, lint (including `matinee/require-access-filter`), typecheck, all tests, DB check, and codegen checks.
