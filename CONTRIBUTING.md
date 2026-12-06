# Contributing

Matinee is an early MVP with one maintainer. Review time is the bottleneck,
so a small PR that fixes one thing gets merged faster than a big one.

What lands easily:

- Bug fixes, with steps to reproduce
- Translations, see [Translations](apps/web/README.md#translations)
- Fixes for a specific device, browser, or GPU
- Docs that are wrong or missing a step

Open an issue before you start on a feature, a new metadata provider, a
UI redesign, or a change to how playback decides between direct play, a
copied stream, and an encode. Some of these are planned a certain way, and
[Not built yet](apps/server/README.md#not-built-yet) lists what's known to
be missing. A PR for a feature nobody agreed on may be closed even if it
works.

## Issues

Use the bug report or feature request form. Search open and closed issues
first, and keep one problem per issue. Questions about setup or how
something works go in
[Discussions](https://github.com/zekurio/matinee/discussions/categories/q-a).

For a playback bug, say what the file is (container, video and audio
codecs, HDR or not), the Playback and Reason lines from the player's
Playback stats, and which GPU the server transcodes on. Most playback bugs
depend on those.

Don't open a public issue for a security problem. Report it privately from
the [Security tab](https://github.com/zekurio/matinee/security/advisories/new).

## Setup

```sh
nix develop        # or `direnv allow`
pnpm install
pnpm dev           # server on :8420, web app on http://localhost:5173
```

The dev shell has Node 24, pnpm 11, ffmpeg (`jellyfin-ffmpeg` on Linux,
upstream `ffmpeg` on macOS), and a Postgres on a Unix socket in
`data/postgres`. It creates `.env` from `.env.example`
the first time and overrides `DATABASE_URL` in the shell to point at that
Unix socket. Migrations run when the server starts. `/setup` asks for the
setup token the server logs, even on localhost. `matinee-postgres stop`
stops the database.

Without Nix, install Node 24 and pnpm 11, copy `.env.example` to `.env`,
and point `DATABASE_URL` at your own Postgres (`.env.example` defaults to
TCP on `127.0.0.1`).

| Command                          | What it does                                                        |
| -------------------------------- | ------------------------------------------------------------------- |
| `pnpm verify`                    | Format, lint, typecheck, tests, DB drift, and codegen check         |
| `pnpm codegen`                   | Regenerates the Android app's server messages from the web catalogs |
| `pnpm db:generate --name <what>` | Writes a migration for a schema change                              |
| `pnpm db:check`                  | Verifies Drizzle snapshots and zero unmigrated schema drift         |
| `nix build`                      | Builds the server package                                           |
| `nix flake check`                | Builds it and runs the NixOS module tests                           |
| `nix develop .#android`          | Shell with the JDK and the Android SDK for `apps/android`           |
| `nix run .#brand`                | Renders the brand SVGs, PNGs, and web icons from `brand/`           |
| `nix run .#update-pnpm-hash`     | Updates `pnpmDepsHash` in `nix/package.nix`                         |
| `pnpm lint:sh`                   | Runs `shellcheck` on the repository's shell scripts                 |

See [`tools/README.md`](tools/README.md) for the full map of scripts,
generators, and what each one reads and writes. The
[Android app](apps/android/README.md#building) builds on its own, as its
README says.

[`AGENTS.md`](AGENTS.md) and the per-app `AGENTS.md` files (`apps/server`,
`apps/web`) hold the conventions: where code goes, the lint rules, how
translations, queues, and live updates work, and what the server decides
instead of the clients. Read them before your first PR.

## Before you open a PR

Run `pnpm verify`. CI runs the same checks plus `pnpm audit`, `pnpm build`,
`nix fmt -- --ci`, `shellcheck`, and `nix flake check`.

Server logic and repo tooling run under `pnpm test`. The server tests that
run SQL make a scratch database beside the one `DATABASE_URL` names and
drop it after, so they need Postgres running and a role that may create
databases: the dev shell's, or your own. Among them, `reads.test.ts` checks
that the API's reads answer; what they answer, the web app, and anything
that writes still need a manual pass in the browser, and the Android app
one on a phone or an emulator. Then, depending on what changed:

| You changed                                | Also do                                                                                                        |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| The contract in `packages/contracts`       | Update the Android app's hand-written models in `Api.kt` and `Playback.kt` if it reads what changed            |
| The Drizzle schema in `packages/db`        | `pnpm db:generate --name <what>` and `pnpm db:check`                                                           |
| Text a user reads in the web app or server | Add it to `locales/en/`, translate in `locales/de/`, and run `pnpm codegen` for `server.ts` or `validation.ts` |
| Text a user reads in the Android app       | Add it to `res/values/`, and translate it in `res/values-de/`                                                  |
| `pnpm-lock.yaml`                           | `nix run .#update-pnpm-hash` to update `pnpmDepsHash` in `nix/package.nix`                                     |
| `nix/`                                     | `nix fmt -- --ci` and `nix flake check`                                                                        |
| `apps/android`                             | `nix develop .#android -c ./gradlew compileDebugKotlin` from `apps/android`                                    |

Don't bump the version. `pnpm tag` does that when a release goes out.

## Pull requests

**One problem per PR.** Include everything that fix needs across the
contract, server, web, and the Android app. Put cleanup, refactors, and a
second fix in their own PRs.

**Use a conventional title.** PRs are squash merged, so the title becomes
the commit on `main`. Write `type(scope): summary` in plain words, lowercase,
saying what changes for the user:

- `fix(web): make touch scrubbing on the seek bar precise`
- `feat(android): add picture-in-picture to the player`
- `perf(server): leave subtitle conversion to the background job`

Types are `feat`, `fix`, `perf`, `refactor`, `docs`, `build`, `ci`, and
`chore`. Scopes are usually `web`, `server`, `android`, or `nix`. Leave the
scope out when a change spans several.

**Show that it works.** Say how you found the bug, what you checked, and
what you saw. "verify passes" only says it compiles. UI changes need before
and after screenshots, and a short recording if it's about motion or
gestures. Upload them to the PR, don't commit them.

**Write the description yourself.** Coding agents are fine, and this repo
is set up for them. Say which one you used. You still need to understand
the change and explain it in a few sentences. A long generated summary
gets skimmed, not read.

## License

Code you contribute is under the MIT license. See [LICENSE](LICENSE).
