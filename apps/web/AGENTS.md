# Web app (`apps/web`)

Solid 2.0 + TanStack Router + TanStack Query + Vite browser client for desktop and phone widths. See `README.md` in this directory for Solid 2.0 idioms and translation workflow, and the root `AGENTS.md` for shared rules.

## Rules and recipes

### UI, styles, and state

- Build screens from `src/kit`. Use `cn` from `@matinee/ui/lib/utils`.
- Use theme font size tokens (`text-xs`, `text-13px`, `text-sm`, ...) rather than arbitrary `text-[...]` sizes (`matinee/no-arbitrary-font-size` enforces this). Add new `--text-*` tokens to `packages/ui/src/styles/globals.css`.
- Build forms with `createForm` from `src/lib/form.ts` using contract `t` schemas.
- Put shared client state in `src/stores/` (using `persisted()` for `localStorage`), server state in TanStack Query, and URL state in search params.
- Read SSE procedures with `useLiveQuery(() => ({ ...orpc.x.experimental_liveOptions(), ...liveQuery }))`, not `useQuery`.
- Keep `createEffect` strictly for external sync (DOM, media element, `hls.js`, timers, storage, subscriptions). Derive values in memos or plain functions.
- Gate screens and actions with `can(user, permission)` from `src/lib/permissions.ts`, never `role`.

### Formatting and shared helpers

- Put locale-aware formatters in `src/lib/format.ts` (such as `formatPercent`, `formatDay`, `formatMonth`) using `perLocale` from `@/i18n`, never a hardcoded locale or duplicate local `Intl` formatters.
- Share profile query helpers via `src/lib/profile.ts`.

### Translations

1. Add user-facing text to the matching area in `src/i18n/locales/en/` and its translation in `src/i18n/locales/de/`.
2. Call `tr("area.key", params)` (or `trRich` for JSX placeholders) while rendering, never at module scope.
3. If you add a new locale file in `locales/en/`, classify it in `areas` or `webOnlyAreas` in `apps/native/scripts/web_strings.mjs`.
4. Run `pnpm strings:kotlin` when editing shared areas, `server.ts`, or `validation.ts`.

## Verification

- `pnpm verify && pnpm --filter @matinee/web build`
- Check changed flows manually in the browser (`pnpm dev`).
