# Matinee

Self-hosted media server: Hono + oRPC server, Solid web client, Postgres.
README.md introduces the project, and CONTRIBUTING.md sets up the dev
shell. Each app's README has the rest: `apps/server/README.md` for
hosting, NixOS included, configuration, auth, and how the server behaves,
`apps/web/README.md` for the web app and its translations, and
`apps/flutter/README.md` for the app for phones, tablets, and TVs.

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
  that the web app and the Flutter generators read.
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
- `apps/flutter`: the app for phones, tablets, and TVs, one Flutter
  codebase with each platform's player behind the Flutter view. It ships
  for Android, Android tablets, and Android TV. Its iPhone and iPad side,
  `ios/Runner`, compiles in CI and has run on simulators, but not yet on
  a device. Its Apple TV side, `tvos/`, builds on Plezy's tvOS engine and
  shares `ios/Runner`'s player. CI compiles it, and nobody has run it
  yet. Generated files (`lib/api`, theme presets, Lucide icons, logo, and
  shared strings) regenerate through `pnpm codegen` and verify through
  `pnpm codegen:check`. Screens build from `lib/kit`, its port of the web
  app's kit; only the kit and `lib/app.dart` import Material or Cupertino,
  and `test/kit_boundary_test.dart` holds that. Strings live in ARB files
  in `lib/l10n`. See `apps/flutter/AGENTS.md` and `apps/flutter/README.md`.
- `apps/android`: a prototype of a native Android phone app, in Kotlin
  with Jetpack Compose, Material 3 Expressive, and Media3. It doesn't
  ship and has no sign-in yet: a build reads its server and API token
  from the gitignored `apps/android/local.properties`. Build it with
  `nix develop .#android -c ./gradlew assembleDebug` from that folder.
  `pnpm verify` and CI don't build it. See `apps/android/README.md`.
- `tools/`: repository tooling, scripts, and custom lint rules. See
  `tools/README.md` for the full command-to-script table:
  - `tools/lib.mjs`: shared zero-dependency Node helpers.
  - `tools/ci/`: PR/push path-change filter (`changes.mjs`) and its tests.
  - `tools/codegen/`: shared strict CLI/file-sync helper (`lib.mjs`) and
    unified runner (`run.mjs` for `pnpm codegen` / `pnpm codegen:check`).
  - `tools/db/`: Drizzle snapshot, seed, and schema-drift check (`check.mjs`).
  - `tools/oxlint/`: `anti-slop` and `matinee` oxlint plugins, typechecked
    via `tools/oxlint/tsconfig.json` and tested in `matinee/index.test.mjs`.
  - `tools/release/`: scripts behind `just tag` and
    `.github/workflows/release.yml`, on Node's own modules only.
- `nix/`: the flake's package (`package.nix`), dev shells (`dev-shell.nix`,
  `flutter.nix`, `android.nix`, `dev-postgres.sh`), source filter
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
  anywhere else; `just tag <version>` changes it and releases (see Release
  below).
- Keep tests high signal. Test real invariants, security/access rules,
  state machines, parsers, algorithms, and regressions; skip trivial getters,
  animation curve timings, brittle pixel layout checks, and mock self-tests.
  - Server tests live beside what they test (`apps/server/src/**/*.test.ts`,
    on `node:test`, run by `pnpm test:server`).
  - Tooling tests live beside the scripts (`tools/**/*.test.mjs`, run by
    `pnpm test:tools`), covering CI path matching, release/version math,
    and the `matinee/*` oxlint plugin.
  - Flutter tests run via `just flutter check` and Android JVM tests via
    `just flutter android-test`.
  - Nix module evaluation and end-to-end VM boot tests live in `nix/tests/`
    and run via `nix flake check`.
  - The web app has no automated tests yet; check changed flows by hand in
    the browser.
- Generate migrations with a descriptive snake_case name:
  `pnpm db:generate --name watch_progress`, and verify zero schema drift
  with `pnpm db:check`. The baseline `0000_initial_schema.sql` seeds the
  required `Everyone` access group. During pre-1.0 development, migrations
  may be squashed into a clean baseline when breaking upgrades are planned;
  once shipped for stable releases, add new migrations rather than editing
  shipped ones.

## Release

- `just tag 0.2.0` bumps the root `package.json`, commits
  `chore: release v0.2.0`, tags it, and pushes. It needs a clean `main`
  that matches `origin/main`.
- Keep minor and patch under 100. The Android version code is
  `major * 10000 + minor * 100 + patch`, 9 for 0.0.9 and 10203 for
  1.2.3, and every APK of a release has it, the universal one and each
  ABI's alike, so they update each other. Flutter's split builds would
  add 1000, 2000, or 4000 for armeabi-v7a, arm64-v8a, or x86_64;
  `force-version-code-ignoring-abi` in
  `apps/flutter/android/gradle.properties` turns that off.
- The tag runs `.github/workflows/release.yml`: it checks the tag against
  `package.json`, runs `nix flake check`, pushes to Cachix, runs the
  Flutter app's JVM tests, and builds and signs the APKs with
  `tools/release/apk.mjs`. That checks each one's application id
  (`io.github.zekurio.matinee`), version code, and signer, and the
  workflow drafts a GitHub release with one APK per ABI (arm64-v8a,
  armeabi-v7a, x86_64), a universal one, and `checksums.txt`. The maintainer tries the APKs on a
  phone and a TV before publishing the draft.
- The workflow needs `CACHIX_AUTH_TOKEN` and a `release` environment with
  `ANDROID_KEYSTORE_BASE64` (`base64 -w0 matinee.jks`),
  `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and
  `ANDROID_KEY_PASSWORD`. Android only installs updates signed with the
  same key, so never rotate or regenerate the keystore.

## Clients

- There are two clients, and each owns its screens. The web app is for a
  browser, at desktop and phone width. The Flutter app is for phones,
  tablets, and TVs. Neither is the other's reference, and a UI change to
  one doesn't have to be ported to the other.
- What they must agree on comes from one place. What the server knows
  comes through the contract (see Boundaries). The theme, icons, logo,
  and shared words are generated into the Flutter app, and `pnpm verify`
  checks them.
- When both clients would work the same thing out, like a chart's scale
  or a label, move it to the server so they only draw it.
- A feature both clients should have lands in both in the same branch, or
  the PR description says which one it left out.
- The TV UI is the Flutter app's alone. The Samsung TV app, an older
  port of it in Solid, lives in its own repository, `matinee-tizen`, with
  a copy of the contract, and isn't kept in step. The server still
  answers CORS for its `Origin: file://` and knows the `tizen` platform.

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
  `validation.ts` too, and its translations. Run `pnpm strings:dart` after
  editing these catalogs to update the Flutter app.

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
  exception is a download playing offline, which picks its tracks in the
  Flutter app's `lib/downloads/download_tracks.dart` because there's no
  server to ask.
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
  takes null is a POST, like `titles.items`. A new shared model goes in
  `commonSchemas` in `apps/server/src/rpc/openapi.ts`, so generated clients
  get a named type for it.
