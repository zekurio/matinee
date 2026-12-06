# Matinee

Self-hosted media server: Hono + oRPC server, Solid web client, Postgres.
README.md introduces the project, and CONTRIBUTING.md sets up the dev
shell. Each app's README has the rest: `apps/server/README.md` for
hosting, NixOS included, configuration, auth, and how the server behaves,
`apps/web/README.md` for the web app and its translations, and
`apps/android/README.md` for the native Android app.

## Repository map

- `packages/contracts`: the oRPC contract and its TypeBox schemas, written
  with the zod-like `t` builder from `@matinee/contracts/schema`
  (`src/schema.ts`, from alloy). A `t` schema is also a Standard Schema, so
  oRPC, TanStack Router's `validateSearch`, and the web app's forms take it
  as is.
  Defaults are `$default(...)`, since `default` is the JSON Schema keyword.
  Every API change starts here, including the REST method and path each
  procedure gets under `/api/v1`. `paths.ts` lists the plain HTTP routes
  (streams, artwork, OIDC).
- `packages/client`: `createMatineeClient()`, the typed client for all apps.
- `packages/db`: Drizzle schema (`src/schema/`, one file per domain) and migrations.
- `packages/ui`: `globals.css` with the theme tokens, and the
  framework-free helpers in `src/lib` (themes, colors, `cn`, `uiText`)
  that the web app reads.
- `apps/server`: Hono app (`src/app.ts`), RPC procedures (`src/rpc`), auth
  (`src/auth`), scanner and title grouping (`src/library`), metadata
  providers and refresh (`src/metadata`), streaming and artwork (`src/media`),
  job queues and scheduled tasks (`src/jobs`), in-process events and live
  streams (`src/realtime`), shared DB settings loader (`src/settings-store.ts`),
  and in-memory watch parties (`src/party`). See `apps/server/AGENTS.md`.
- `apps/server/src/access`: account policies, viewers, and the shared library visibility filters.
- `apps/web`: the web app, on Solid 2.0, ui-sdk, and Vite, for a browser
  on a desktop or a phone. Its components live in `src/kit`, file routes
  in `src/routes`, and `src/routeTree.gen.ts` is generated. See
  `apps/web/AGENTS.md` and `apps/web/README.md` before writing Solid code.
- `brand/`: the logo, the wordmark, and the app icons, with the
  scripts that draw the wordmark and render their PNGs, the web app's
  favicon, and `apps/web/src/components/logo.gen.ts`. See `brand/README.md`.
- `apps/android`: the native Android app, split across three Gradle modules
  on Kotlin, Jetpack Compose, and Media3: `:core` (`dev.matinee.core`) for
  the shared client, accounts, discovery, playback, and branding; `:tv`
  (`dev.matinee.tv`, library module) for the Android TV interface on
  Material 3 for TV (`androidx.tv:tv-material`); and `:app` (application id
  `io.github.zekurio.matinee`) for phones on Material 3 Expressive, which
  also packages `:tv` into one unified APK with `MainActivity` (`LAUNCHER`)
  and `TvActivity` (`LEANBACK_LAUNCHER`). People sign in from the app;
  `apps/android/local.properties` (gitignored) can optionally pre-configure
  a server address and token. Build it with
  `nix develop .#android -c ./gradlew :app:assembleDebug` from that folder
  (dependency versions live in `apps/android/gradle/libs.versions.toml`, and
  release builds enable R8 shrinking with `apps/android/app/proguard-rules.pro`).
  CI builds it and runs unit tests on pull requests when Android files change,
  and `release.yml` builds and signs release APKs. Shared server messages in
  `core/src/main/res/raw*/server_messages.json` and contract paths/enums in
  `core/src/main/java/dev/matinee/core/GeneratedContract.kt` regenerate through
  `pnpm codegen` and verify through `pnpm codegen:check`.
  See `apps/android/README.md`.
- `tools/`: repository tooling, scripts, and custom lint rules. See
  `tools/README.md` for the full command-to-script table:
  - `tools/lib.mjs`: shared zero-dependency Node helpers.
  - `tools/ci/`: PR/push path-change filter (`changes.mjs`) and its tests.
  - `tools/codegen/`: shared strict CLI/file-sync helper (`lib.mjs`) and
    unified runner (`run.mjs` for `pnpm codegen` / `pnpm codegen:check`).
  - `tools/db/`: Drizzle snapshot, seed, and schema-drift check (`check.mjs`).
  - `tools/oxlint/`: `anti-slop` and `matinee` oxlint plugins, typechecked
    via `tools/oxlint/tsconfig.json` and tested in `matinee/index.test.mjs`.
  - `tools/release/`: scripts behind `pnpm tag` and
    `.github/workflows/release.yml`, on Node's own modules only.
- `nix/`: the flake's package (`package.nix`), apps (`apps.nix`), dev shells
  (`dev-shell.nix`, `android.nix`, `dev-postgres.sh`), source filter
  (`source.nix`), and NixOS module (`module.nix`), with tests in
  `nix/tests`. A server variable
  the module should set for people gets a typed option there; any other
  goes through the module's `settings`, and a secret through `secrets`.

## Development

- Use Node 24 and pnpm 11, not npm, Yarn, or Bun. `nix develop` provides
  both plus a repo-local Postgres.
- Run `pnpm verify` before finishing a change. It runs `fmt:check`, `lint`,
  `typecheck` (workspaces, `tools/oxlint`, and JS tools via `tsconfig.tools.json`),
  `test` (server and tools suites), `db:check`, and `codegen:check`. CI runs
  the same checks plus `pnpm audit`, `pnpm build`, `nix fmt -- --ci`,
  `shellcheck`, and `nix flake check`.
- Write a query with Drizzle's builders (`eq`, `and`, `exists`, ...)
  and the helpers in `apps/server/src/db.ts` (`all`, `either`,
  `countWhere`, `nullsLast`, ...). Keep `sql` for what Postgres has and
  they don't, like `at time zone`, a JSON operator, or `unnest`. An
  expression that a query both selects and groups by keeps its values as
  literals in `sql`: a builder sends each as its own parameter, and
  Postgres then can't tell the two are the same expression.
- Lint is type-aware oxlint plus the anti-slop rules in `tools/oxlint`
  (borrowed from alloy). In practice:
  - Parse untrusted values (search params, JSON columns, provider payloads,
    error causes) with a `t` schema. `typeof` checks are rejected.
  - A parameter typed `unknown` must be named `cause`, and only for errors.
  - Use `satisfies` or a `Map` rather than annotating a literal as a
    `Record`.
  - Every `as` cast needs a `// SAFETY:` comment on its statement saying
    what makes it true. Prefer removing the cast.
  - Request-path library, title, and file reads need an access filter, or an
    `// ACCESS:` comment explaining the visible row they derive from.
  - Fix the code before reaching for a disable comment.
- Every part has the version in the root `package.json`. Don't set one
  anywhere else; `pnpm tag <version>` changes it and releases (see Release
  below).
- Keep tests high signal. Test real invariants, security/access rules,
  state machines, parsers, algorithms, and regressions; skip trivial getters,
  animation curve timings, brittle pixel layout checks, and mock self-tests.
  - Server tests live beside what they test (`apps/server/src/**/*.test.ts`,
    on `node:test`, run by `pnpm test:server`).
  - A test of SQL runs it. Typechecking passes a query Postgres refuses,
    like a `date` compared with text, so such a test asks
    `scratchDatabase()` from `apps/server/src/test/database.ts` for a
    migrated database of its own, before it imports anything that
    reaches `src/db.ts`. These need the Postgres `nix develop` starts,
    or the one `DATABASE_URL` names. `src/rpc/reads.test.ts` calls every
    GET procedure that takes no input and the reads behind each screen.
    Add a read that takes input to its list, and a row to its seed when
    a read needs one to get past an early return.
  - Tooling tests live beside the scripts (`tools/**/*.test.mjs`, run by
    `pnpm test:tools`), covering CI path matching, release/version math,
    and the `matinee/*` oxlint plugin.
  - Nix module evaluation and end-to-end VM boot tests live in `nix/tests/`
    and run via `nix flake check`.
  - The web app has no automated tests yet; check changed flows by hand in
    the browser.
  - The Android `:core` module has JUnit unit tests in
    `apps/android/core/src/test/java/dev/matinee/core/`, and `pnpm verify`
    doesn't build Android (CI runs `:app:assembleDebug testDebugUnitTest` on
    pull requests that touch Android). After changing Android, run
    `nix develop .#android -c ./gradlew :core:testDebugUnitTest :app:assembleDebug`
    from `apps/android`, and check changed flows on a phone, TV, or emulator.
- Generate migrations with a descriptive snake_case name:
  `pnpm db:generate --name watch_progress`, and verify zero schema drift
  with `pnpm db:check`. The baseline `0000_initial_schema.sql` seeds the
  required `Everyone` access group. During pre-1.0 development, migrations
  may be squashed into a clean baseline when breaking upgrades are planned;
  once shipped for stable releases, add new migrations rather than editing
  shipped ones.

## Release

- `pnpm tag 0.2.0` bumps the root `package.json`, commits
  `chore: release v0.2.0`, tags it, and pushes. It needs a clean `main`
  that matches `origin/main`.
- Keep minor and patch under 100. The Android version code is
  `major * 10000 + minor * 100 + patch`, 9 for 0.0.9 and 10203 for
  1.2.3. `apps/android/app/build.gradle.kts` packs it that way and stops
  on a minor or patch of 100 or more. `versionCode` in
  `tools/release/lib.mjs` packs it the same way, and its test checks that
  the Gradle file still does.
- The tag runs `.github/workflows/release.yml`: it checks the tag against
  `package.json` and `main`, runs `pnpm verify` and `nix flake check`,
  pushes the server package to Cachix and pins it there, builds and signs
  the unified Android APKs (`io.github.zekurio.matinee`, serving phones,
  tablets, and Android TV) per ABI plus universal with `checksums.txt`,
  attests their build provenance, and opens a draft GitHub release with
  generated notes so the APKs can be checked before publishing.
- The workflow needs `CACHIX_AUTH_TOKEN`, and the `release` environment
  holds `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`,
  `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` for signing the APKs.
  Android only installs updates signed with the same key, so never rotate
  or regenerate the keystore.

## Clients

- There are three clients in this repository, and each owns its screens:
  the web app for a browser at desktop and phone width, the native Android
  phone app (`apps/android/app`), and the native Android TV app
  (`apps/android/tv`). A native iOS app is planned and doesn't exist yet.
  No client is another's reference, and a UI change to one doesn't have to
  be ported to the others.
- What they must agree on comes from one place. What the server knows
  comes through the contract (see Boundaries). The Android apps'
  translations of the server's messages live in `:core` and are generated
  from the web app's catalogs, and `pnpm verify` checks them.
- When clients would work the same thing out, like a chart's scale
  or a label, move it to the server so they only draw it.
- A feature shared clients should have lands together in the same branch,
  or the PR description says which one it left out.
- The Samsung TV app, written in Solid, lives in its own repository,
  `matinee-tizen`, with a copy of the contract, and isn't kept in step.
  The server still answers CORS for its `Origin: file://` and knows the
  `tizen` platform alongside `androidtv`.

## Web app

- Forms use `createForm` from `src/lib/form.ts`. Fields validate with the
  contract's `t` schemas.
- State that belongs together, or that several components share, lives in
  signals or a store in `src/stores/`, with `persisted()` for
  `localStorage`. A store for something that can mount twice at once is
  per instance. Server data stays in TanStack Query, and URL state in
  search params.
- An effect only syncs with something outside Solid: the DOM, the media
  element, hls.js, timers, storage, subscriptions. Compute derived values
  in a memo or a plain function, and do an event's work in its handler.
- Font sizes come from the theme (`text-xs`, `text-13px`, `text-sm`, ...),
  each with a line height of even whole pixels, which keeps text centered
  on the icons beside it. Lint rejects an arbitrary `text-[13px]`; add a
  `--text-*` size to `globals.css` when none fits.
- Text the user reads goes through `tr("area.key", params)` from `@/i18n`,
  with the message added to its area in `src/i18n/locales/en/` first and
  translated in the other languages' folders (see `apps/web/README.md`,
  Translations).
  Use `trRich` when a placeholder holds an element, a `plural(...)`
  message for a count, and `Intl.ListFormat` through `perLocale` for a
  list. A component in `src/kit` reads `uiText()` instead. Call `tr`
  while rendering, never at module scope. A language switch remounts the
  app so every call runs again, but a value built at import keeps its old
  language. Format dates and numbers with `lib/format.ts`, or with
  `perLocale` from `@/i18n` for a new `Intl` formatter, never a hardcoded
  locale. When you change a user-facing message in the server or a
  contract schema, change its copy in `locales/en/server.ts` or
  `validation.ts` too, and its translations. Run `pnpm strings:android`
  after editing these two catalogs, so the Android app shows the new
  messages in its language too.

## Background work

- Work that runs outside a request, or that requests must not repeat at
  once, goes through a queue from `defineQueue` in `src/jobs/queue.ts`:
  keyed jobs, per-queue concurrency, priority, and failure memory. Don't
  write another `inflight` map or limiter for it. Add the queue's id to
  `JOB_QUEUE_IDS` in `packages/contracts/src/jobs.ts`.
- Periodic work is a task in `src/jobs/tasks.ts`, not a `setInterval`.
  Tasks find work and queue it; the scheduler stores their last run.
- A job never waits on another job of its own queue; that can deadlock.

## Live updates

- A procedure that pushes changes outputs `eventIterator(...)` in the
  contract. Over REST that's server-sent events, so it can stay a GET.
- The server side publishes a topic from `src/realtime/events.ts` where
  the state changes. Add new topics to `Topics` there. To stream the
  state again on each change, return `follow(...)` from
  `src/realtime/follow.ts`. To pass the events themselves on, use
  `events.subscribe(topic, { signal: streamSignal(signal) })`. Every
  stream ends on `streamSignal`, which also caps its length so the
  session gets checked again.
- The web app reads one with
  `useLiveQuery(() => ({ ...orpc.x.experimental_liveOptions(), ...liveQuery }))`
  (`useLiveQuery` from `src/lib/live-query.ts`, `liveQuery` from
  `src/lib/rpc.ts`), which reconnects. Not `useQuery`: Solid Query holds
  new data until a fetch settles, and a stream's fetch stays open, so it
  would show the first answer only. A stream from
  `follow` starts with the current state, so nothing is lost while it
  reconnects. A stream of events needs its own way to catch up.

## Boundaries

- Clients talk to the server only through the contract or the routes in
  `paths.ts`. Don't import server code into clients.
- The server decides and a client shows the result, so every client
  behaves the same. The server works out what a file is called
  (`MediaItem.label`), how its streams read (`format`, `resolution`,
  `dynamicRange`, and `layout` on the item's `probe`), how it plays
  (`playback.start` and `playback.seek`), and what a download holds
  (`downloads.resolve`). A client's part is what only it can know: what
  its device plays, sent as a `PlaybackDevice`, the words in its own
  language, and noticing that a source failed. It doesn't parse
  `relativePath`, pick tracks, choose between the file, a stream, and an
  encode, or build a `DownloadSpec` from rules of its own. When a client
  needs something the server doesn't send, add it to the contract rather
  than work it out in the client. A client that can't import
  `@matinee/contracts` reads the lists it offers, like the qualities and
  the skip steps, from `playback.options` and doesn't retype them. The one
  exception is a download playing offline in a native app, which picks
  its tracks on the device because there's no server to ask.
- A procedure behind a sign-in names the permission it takes in the
  contract, as the second argument of `get`, `post`, and the rest, from
  `PERMISSIONS` in `packages/contracts/src/permissions.ts`. `authed` in
  `rpc/base.ts` holds the account and its API token to it. Don't check
  `role` in a handler; ask `can(viewer, permission)` from
  `access/viewer.ts`, and gate a screen with `can(user, permission)` from
  the web app's `lib/permissions.ts`. Code that changes who holds a
  permission calls `requireOwn`, so nobody grants what they lack.
- Validate inputs in the contract schemas. Procedures throw `ORPCError` with a
  message the user can act on; anything 500 is logged and hidden.
- The server fetches only image URLs a metadata provider returned, stored in
  the `artwork` table. Never fetch a URL a client sent. The `picture` claim
  the OIDC provider signed or sent from userinfo is stored as a URL, not
  fetched: `avatarUrl` hands it to clients, which load it without the
  session.
- Passkeys and OIDC redirects bind to `PUBLIC_URL`. Never derive origins from
  request headers.
- Auth cookies are HttpOnly and SameSite=Lax. Keep RPC on same-origin JSON
  POSTs so the CSRF reasoning in `app.ts` holds. In REST, only reads may be
  GET, since a cross-site link sends the cookie with a GET.
- The REST API can't send null in a query string, so a read whose input
  takes null is a POST, like `titles.items`. `apps/server/src/rpc/openapi-spec.ts`
  automatically exports every reachable `t` schema from `@matinee/contracts`
  as a named component in `components.schemas`, so generated clients get
  named types without manual registration.
