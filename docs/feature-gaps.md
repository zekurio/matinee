# Matinee feature and ergonomics gap tracker

Audit of Matinee commit `7af40f7f` against Jellyfin `ce2884c0`, Jellyfin Web `67920ed5`, and Kyoo v5 `44aa3060`. The focus is media capabilities and self-hosting ergonomics.

Matinee already does a surprising amount for a single-process server. It ships GPU transcoding with jellyfin-ffmpeg, Chromaprint intro and credits detection, trickplay sprites, Seerr-style requests with Radarr and Sonarr routing, watch parties, recommendations, scoped API tokens, per-library access groups, a remote image browser backed by field locking in Postgres, and a native Flutter app for phones and TVs with offline downloads and Android TV Watch Next.

The list below tracks what is still missing compared to Jellyfin, Kyoo, and baseline homelab expectations.

- **P0**: Blocks adoption, breaks common homelab setups, or causes data loss and admin pain.
- **P1**: Major media-server gaps users run into day to day.
- **P2**: Power-user features, polish, and client parity.

## Quick wins with existing plumbing

Matinee already stores or computes the underlying data for these items. They mostly need wiring or small fixes.

- [ ] **P0** **Fix dotted claim paths on OIDC role, username, and display name.** `claimGroups` and `claimAccess` use `claimValue` in `apps/server/src/auth/oidc-claims.ts:44-53` to traverse nested paths like `realm_access.roles`. `claimRole` and `claimString` at lines 55-66 do flat `claims[key]` lookups instead and silently return `undefined`.
- [ ] **P0** **Map OIDC group names directly to admin.** `claimRole` at `apps/server/src/auth/oidc-claims.ts:60-66` only accepts literal `"admin"` or `"user"`. Accept configured OIDC group names as admin so admins do not need custom claim mappers.
- [ ] **P0** **Scope `followProviderGroup` to the active OIDC issuer.** `apps/server/src/access/groups.ts:375` queries `oidc_account` without filtering by the configured issuer, so stale links from a previous provider can match.
- [ ] **P1** **Expose `edition` and `role` in `MediaItem`.** The scanner already parses `{edition-...}` and extras folders into `media_item`, but `toItem()` at `apps/server/src/media/items.ts:286-329` drops both fields. `FilePicker` never displays edition names, show extras are invisible, and movie extras leak into `FilePicker` unlabeled because `titles.items` at `apps/server/src/rpc/titles.ts:271-281` does not filter `isMainFile`.
- [ ] **P1** **Build a metadata editor over existing `lockedFields` columns.** `TITLE_LOCKABLE_FIELDS`, `SEASON_LOCKABLE_FIELDS`, `EPISODE_LOCKABLE_FIELDS`, and `metadata/choices.ts` already protect locked columns during refresh, yet only `rpc/images.ts` ever writes to them.
- [ ] **P1** **Render the five dropped `TranscodingStats` fields.** The server already computes and returns `videoTranscodes`, `hardwareEncodes`, `audioConversions`, `toneMapped`, and `encodeSeconds`. Both Web at `apps/web/src/components/stats/server-panels.tsx:104-124` and Flutter at `apps/flutter/lib/screens/statistics/statistics_sections.dart:80-135` ignore them.
- [ ] **P1** **Enable `keepHdr` on live transcodes for HDR-capable clients.** All five video pipelines already implement 10-bit `keepHdr`, yet `apps/server/src/media/playback.ts:249` and `apps/server/src/media/hls-encode.ts:95` hardcode `keepHdr: false`.

---

## 1. Self-hosting ergonomics, auth, and OIDC

### 1.1 Password auth, LAN setup, and recovery

Matinee supports Passkeys and one OIDC provider, with no password login. That blocks homelabs running over LAN IP or plain HTTP without an external IdP, and it turns a lost passkey into a destructive problem.

- [ ] **P0** **Local username and password authentication.** Add Argon2id password auth, as in Kyoo's Keibi `auth/users.go` and Jellyfin's `UserController`, toggleable alongside passkeys and OIDC. Passkeys break on `http://192.168.1.50:8420` because non-loopback HTTP is not a Secure Context. Even with HTTPS on a bare IP, WebAuthn rejects IP literals as `rpId`, and `apps/server/src/auth/passkeys.ts:20` pins `RP_ID` to `PUBLIC_URL`'s hostname. Setting `residentKey: "required"` and `userVerification: "required"` at lines 62-65, 132, and 224 also rejects older FIDO keys and Linux browser setups without a UV authenticator.
- [ ] **P0** **Support invite links without passkeys.** `admin.invites.create`, `auth.invite.check`, and `InvitePage` all call `requirePasskeys()`. Invite links should onboard users via passwords, passkeys, or OIDC while keeping the invite's pre-assigned access groups.
- [ ] **P0** **Account recovery and lockout safety.** If a non-OIDC user loses their passkey device today, the admin has no way to re-enroll them and must delete the account, wiping watch progress, favorites, and play history. If OIDC breaks while passkeys are disabled, recovery requires running `delete from setting where key = 'passkeys'` in Postgres. Add:
  - Admin-generated one-time recovery or re-enrollment links for existing accounts.
  - CLI recovery subcommands on the server binary to reset a password, promote an admin, or re-enable local login, or a local-disk PIN reset like Jellyfin's `DefaultPasswordResetProvider`.
  - Optional backup codes for passkey-only users.
- [ ] **P1** **Clear WebAuthn preflight errors on `/setup` and `/login`.** Warn on `/setup` when `!window.isSecureContext` or the host is an IP literal, and map `SecurityError` and `WebAuthnError` in `apps/web/src/lib/rpc.ts:139-151` instead of showing `common.error.unknown`.
- [ ] **P2** **Managed household and kids sub-profiles with TV PINs.** On a shared TV today, every family member needs a separate account with a passkey or OIDC identity. Add lightweight sub-profiles under one account with an optional PIN lock on adult profiles.
- [ ] **P2** **Optional guest mode.** Like Kyoo's `GUEST_CLAIMS`, allow opting into unauthenticated catalog browsing or LAN-only guest playback for home kiosks.

### 1.2 OIDC and group handling ergonomics

Matinee's OIDC flow handles PKCE, state, nonce, UserInfo fallback, 6-hour token refresh, and provider-group autocomplete cleanly. Wiring it up to Pocket ID, Authelia, Authentik, Keycloak, or Entra ID still takes too much manual work.

- [ ] **P0** **First-class OIDC group-to-admin mapping.** Let admins configure one or more OIDC group names that grant admin, via `MATINEE_OIDC_ADMIN_GROUPS` and Settings, or let an `AccessGroup` grant admin. Right now `claimRole` requires literal `"admin"` or `"user"` and `/setup` requires `identity.role === "admin"`, forcing custom claim mappers on every common IdP.
- [ ] **P0** **Required OIDC group allowlist.** With `MATINEE_OIDC_ALLOW_SIGN_UP=true`, any user authenticated by the IdP creates a `user` row in Matinee. Add an `allowedGroups` / `requiredGroups` gate so only members of approved IdP groups can sign in or provision accounts.
- [ ] **P0** **Many-to-one OIDC group mapping and optional auto-provisioning.** `access_group.provider_group` at `packages/db/src/schema/access.ts:44` is a single `text` column. Change it to support multiple OIDC group names, Entra ID group GUIDs, or prefix/pattern matches per Matinee group, plus an option to auto-create Matinee groups from unseen OIDC claims.
- [ ] **P1** **OIDC claim inspector and dry-run tester in Settings.** Saving Settings → Authentication at `admin-auth.ts:288` only validates `.well-known` discovery. Add a test sign-in view that displays raw ID token and UserInfo claims next to the resolved username, role, matched groups, and effective `AccessPolicy`.
- [ ] **P1** **OIDC auto-redirect.** When local login methods are off and OIDC is enabled, add an auto-redirect toggle on `/login` so users skip clicking a single button, with a `?local=1` escape hatch for recovery.
- [ ] **P1** **Sync profile attributes after account creation.** `username`, `displayName`, and `oidc_account.label` are written once on creation at `oidc-accounts.ts:123-128` and never updated on subsequent logins or refreshes. Make attribute sync configurable and optionally store `email`.
- [ ] **P1** **RP-initiated and back-channel logout, plus API token revocation.** `signOut` clears Matinee's session without calling `end_session_endpoint`. Also, when `signOutRefused` triggers on `invalid_grant` at `oidc-refresh.ts:73`, Matinee deletes sessions but leaves non-expiring API tokens active. Revoke API tokens on refusal, or add a switch for it.
- [ ] **P1** **Fix local-to-OIDC linking when passkeys are off, and add admin controls.** `oidc-link-page.tsx:79-104` dead-ends for signed-out users if passkeys are disabled. Let admins link or unlink OIDC accounts and trigger single-user claim sync from Settings → Users.
- [ ] **P2** **Multi-provider OIDC, custom button icon, auth method override, and secret encryption.** Support multiple OIDC providers as in Kyoo, a configurable button icon, a `token_endpoint_auth_method` selector for `client_secret_basic` vs `client_secret_post`, and encrypted-at-rest storage for DB-saved `oidc_client_secret` and `oidc_account.refresh_token`, both currently stored as plaintext in Postgres.

### 1.3 Access control and parental controls

- [ ] **P1** **Server-enforced parental controls.** `title.contentRating` and TMDB certification ordering exist only as an optional client browse filter in `apps/server/src/rpc/title-filters.ts:57-119`, while `access/visible.ts` scopes visibility strictly by `libraryId`. Add max content rating, per-type block-unrated flags, and tag allow/block lists to `AccessPolicy`, enforced across libraries, search, Discover, and Requests like Jellyfin's `UserPolicy`.
- [ ] **P1** **Disable or suspend users without deleting them.** Add `user.disabled` and optional `expiresAt` so admins can revoke access without wiping watch history and favorites via cascade deletes.
- [ ] **P1** **Admin user creation and per-session revocation.** Let admins pre-create local accounts, list individual sessions of another user, and revoke single sessions instead of only signing out every device at once.
- [ ] **P2** **Per-library enable/disable and user-level hide.** Add `library.enabled` so admins can pause a library without deleting it, and let users hide accessible libraries from their own Home and sidebar views.
- [ ] **P2** **Access schedules.** Optional day-of-week and time-of-day viewing windows on groups or accounts, as in Jellyfin's `AccessSchedule`.

### 1.4 Deployment, configuration, and operations

- [ ] **P0** **Official container packaging.** `apps/server/README.md:428` and `:915` already give Docker advice, yet the repo has no `Dockerfile`, no `docker-compose.yml`, no Nix OCI image, and no container publish job in `.github/workflows/release.yml`. Follow Kyoo's Compose profile pattern with `cpu`, `vaapi`, `qsv`, and `nvidia` profiles and `jellyfin-ffmpeg` bundled so non-NixOS hosts get a two-file setup.
- [ ] **P0** **Configure metadata provider API keys in Settings UI.** `MATINEE_TMDB_API_KEY`, `MATINEE_TVDB_API_KEY`, and `MATINEE_TVDB_PIN` are env-only in `apps/server/src/env.ts:137-140` and require a restart. Without a TMDB key, Discover, Recommendations, community ratings, and age filters all stay off. Also hot-reload `*_FILE` secrets instead of reading them once at startup in `env.ts:148-163`.
- [ ] **P0** **Env vars and NixOS options for Network settings.** `trustedProxies`, `localNetworks`, and `uploadBitrate` exist only in the DB at `apps/server/src/network/settings.ts`. Every reverse-proxied deployment starts with all users sharing one rate-limit bucket until an admin edits Settings → Network by hand.
- [ ] **P1** **Multi-origin access and subpath hosting.** `apps/server/src/app.ts:110` pins CSRF to a single exact `PUBLIC_URL`, and server and web routes hardcode `/`. Support additional trusted origins for dual LAN and domain access, as in Jellyfin's `PublishedServerUriBySubnet`, plus optional `BASE_PATH` subpath hosting.
- [ ] **P1** **Admin stream control and richer live telemetry.** `WatchingNow` via `stats.live` is read-only. Let admins stop an active stream or send an on-screen message to a player like Jellyfin's `SessionController`, and show client IP, LAN/WAN status, live bitrate, and transcode speed/fps.
- [ ] **P1** **Persistent audit log.** Admin actions currently only print plaintext lines to stdout via `apps/server/src/log.ts`. Store queryable security and admin events for sign-ins, failed auth, role or group edits, library changes, and stream stops with configurable retention, like Jellyfin's `ActivityLogController`.
- [ ] **P1** **Operational visibility and readiness probes.**
  - Check Postgres connectivity in `/api/health` or expose `/api/ready`.
  - Add `LOG_LEVEL`, optional JSON logging, HTTP access logging, and a Settings → Logs viewer.
  - Add a storage overview showing free and used space for data, artwork, transcode cache, and each library mount, like Jellyfin's `GET System/Info/Storage`.
  - Expose Prometheus `/metrics` or OpenTelemetry traces as in Kyoo.
- [ ] **P2** **Built-in backup and restore.** Selectable archives for Postgres dump, config, uploaded artwork, and metadata locks, like Jellyfin's `BackupController`.
- [ ] **P2** **Editable schedules for background tasks.** Settings → Jobs can run, cancel, pause, and adjust concurrency, but cannot edit intervals or daily/weekly triggers like Jellyfin's `ScheduledTasksController`.

---

## 2. File-to-metadata linking, scanner, and library structure

Matinee's scanner already handles multi-folder libraries, inline `{tmdb-*}`, `{tvdb-*}`, and `{imdb-*}` tags, unmounted-share protection, rename tracking, and 90-day `detached_watch_state`. Its biggest weakness compared to Kyoo and Jellyfin is that file-to-title linking is strictly deterministic from `relativePath` in `apps/server/src/library/titles.ts:186-311`, with no manual override layer.

- [ ] **P0** **Unmatched files and titles queue.** Titles with `providerId === null` do not appear in any filter or stat count. You only spot them by opening the title's own page. Add an Unmatched admin view and library filter showing scan errors, one-click Identify, and direct playback of unmatched files, following Kyoo's `/unmatched` view.
- [ ] **P0** **Manual file-to-metadata linking and episode overrides.** Decouple physical files from logical catalog entries, or add locked override columns on `media_item`, so admins can:
  - Reassign any file to a different movie, show, season, or episode without renaming files on disk.
  - Link one file to multiple episodes, or multiple files to one movie or episode.
  - Lock manual links so subsequent scans leave them alone.
    Kyoo's many-to-many `entry_video_join` at `api/src/db/schema/videos.ts:45-60` and its per-show video-mapping modal in `front/src/ui/admin/videos-modal/` are the cleanest model for this.
- [ ] **P1** **Manual merge and split versions, plus sturdier movie grouping.** Add admin Merge Versions and Split Versions actions like Jellyfin's `VideosController`. Also fix `sameMovie` folder grouping in `apps/server/src/library/titles.ts:99-165`, where a single unrelated file in a movie folder splits every file in that folder into separate titles.
- [ ] **P1** **Collapse multi-version episodes in the UI.** The server already understands multiple files sharing `(seasonNumber, episodeNumber)` for watched state and next/prev navigation, yet `SeasonPage` and `ShowEpisodes` render a separate card for each file. Collapse them into one episode entry with a version picker, matching movies.
- [ ] **P1** **Multi-episode files and multi-part stacked files.** `media_item.episodeNumber` is a single scalar integer, so `S01E01-E02` and `S01E01E02` only match the first episode. There is also no `part` column for `CD1`/`Part 1` multi-part playback. Both Jellyfin via `NamingOptions` and `StackResolver`, and Kyoo via `entry_video_join` and `videos.part`, handle both.
- [ ] **P1** **Anime, absolute episode numbering, and episode display orders.** `DASH_NUMBER` currently maps `Show - 012.mkv` directly to season 1 episode 12 with no absolute-to-season translation, and TVDB and TMDB both hardcode aired ordering. Add:
  - Per-show episode display order for Aired, DVD, Absolute, and Story Arc, matching Jellyfin's `Series.DisplayOrder`.
  - Absolute numbering and anime filename parsing, like Kyoo's `Anime-Lists` XML mapping and Rebulk rules for fansubs, numeric titles like `86`, and `2nd Season` folders.
  - Interleaving specials inside regular seasons using Jellyfin's `AirsBeforeSeasonNumber` / `AirsBeforeEpisodeNumber` or Kyoo's fractional float `order`.
- [ ] **P1** **Filename-suffix extras and local trailers or theme media.** Matinee only detects extras inside named subfolders and never surfaces show extras or local trailers in the UI, relying solely on external YouTube links. Support Jellyfin-style suffixes like `-trailer`, `-featurette`, `-deleted`, `-behindthescenes`, `-interview`, and `-short`, add an Extras section on title pages, and play local trailers in-app.
- [ ] **P1** **`.ignore` and `.nomedia` files.** `library/entries.ts:6-24` only skips dotfiles and 7 NAS system folders. Support `.ignore` files where an empty file skips the directory and glob rules skip matching paths, as in Jellyfin's `DotIgnoreIgnoreRule` and Kyoo's `fsscan.py`.
- [ ] **P1** **NFO metadata read/write and embedded container tags.** Read and optionally write non-destructive Kodi/Jellyfin `.nfo` files that preserve custom tags and `<lockdata>`/`<lockedfields>`, and add opt-in reading of embedded MKV/MP4 tags ignored today in `apps/server/src/media/ffprobe.ts`.
- [ ] **P2** **Mixed-content and home-video libraries.** `library.kind` only accepts `"movies"` or `"shows"`. Add unscraped home-video libraries or per-folder overrides for personal videos, concerts, and stand-up specials.

---

## 3. Metadata editing and image selection

Matinee already ships `ImageEditorDialog` and `ImagesScreen` backed by `apps/server/src/rpc/images.ts`. Admins can browse up to 120 remote provider images per slot for titles (`poster`, `backdrop`, `logo`), seasons (`poster`), and episodes (`still`), toggle all languages, upload custom files up to 25 MB, clear an image, reset to provider defaults, and lock chosen slots in `lockedFields`. The items below are what remains missing.

### 3.1 Image selection and artwork gaps

- [ ] **P1** **Local sidecar artwork, embedded cover art, and video frame capture.**
  - Read local images beside media such as `poster.jpg`, `fanart.jpg`, `clearlogo.png`, `season01-poster.jpg`, `<episode>-thumb.jpg`, and `extrafanart/`, protecting them from refresh overwrites like Jellyfin's `LocalImageProvider`. Optionally save chosen artwork next to media via an equivalent to `ImageSaver`.
  - Extract embedded container cover art where `attached_pic === 1`, currently skipped in `apps/server/src/media/ffprobe.ts:326-329`.
  - Fall back to FFmpeg frame grabbing at 10% runtime, or a chosen timestamp, for unmatched files and episodes without provider stills.
- [ ] **P1** **Cross-provider image browsing and additional artwork sources.** `titles.remoteImages` only queries the library's single configured metadata provider. Allow browsing TMDB images on a TVDB library and vice versa, and consider Fanart.tv for clearlogos, clearart, and textless posters.
- [ ] **P1** **Richer filtering and metadata in the remote image picker.** `ImageEditorDialog` only has an `All languages` boolean toggle and shows `width x height` plus language. Add a specific language picker, provider filter, minimum resolution filter, sort options, community vote score and count on candidates like Jellyfin's `RemoteImageInfo`, and a "Show parent series images" toggle when picking season posters like Jellyfin's `imageDownloader.js`.
- [ ] **P2** **Person photo editing and extra artwork slots.** `rpc/images.ts` has no person scope, so cast and crew photos cannot be replaced or uploaded. Also consider ordered multiple backdrops with reorder controls and slideshows, plus `thumb` and `banner` slots.
- [ ] **P2** **Per-user `preferOriginal` artwork mode and multi-language metadata.** Libraries store one `library.metadataLanguage`. Kyoo stores all provider translations per entity, picks the best match from `Accept-Language`, and offers a per-user `preferOriginal` artwork setting that pairs original-language posters with localized logos for multi-lingual households.

### 3.2 Metadata editing, matching, and refresh

- [ ] **P0** **Full metadata editor API and UI.** Add `titles.update` along with season and episode edit endpoints on top of `lockedFields` in `packages/contracts/src/titles.ts:671-705`. Support editing title, sort title, original title, overview, tagline, release or air dates, year, runtime, genres, studios, content rating, community rating, status, trailers, and external IDs, with per-field locks and a whole-item lock switch.
- [ ] **P1** **Editable and lockable cast, crew, and external IDs.** `saveCredits` in `apps/server/src/metadata/refresh.ts:289` deletes and replaces all credits on every refresh, and neither `credits` nor `externalIds` is in `TITLE_LOCKABLE_FIELDS`. Add both to lockable fields and support editing people and roles like Jellyfin's `personEditor`.
- [ ] **P1** **Direct provider ID lookup and Unmatch in Fix Match.** `IdentifyDialog` only searches by name and year. Let admins paste a TMDB, TVDB, or IMDb ID directly, switch a single title's provider, or unmatch a title back to local-only.
- [ ] **P1** **Refresh modes and per-season or per-episode refresh.** Clicking Refresh on a season or episode currently refreshes the entire show, with no mode picker. Add per-season and per-episode refresh plus modes for "Fill missing metadata only", "Replace unlocked fields", "Replace all including locked", "Refresh images only", and "Regenerate trickplay", matching Jellyfin's `RefreshDialog`.
- [ ] **P2** **Parent-to-child metadata cascades.** Propagate edits to content rating, tags, or full lock on a show or season down to unlocked child seasons and episodes, as in Jellyfin's `ItemUpdateController.UpdateItem`.
- [ ] **P2** **Per-library provider priority chains.** Allow a primary and fallback provider order per library and item type instead of one fixed provider, combining ideas from Kyoo's `CompositeProvider` and Jellyfin's `TypeOptions`.

---

## 4. Organization, discovery, and browsing

- [ ] **P1** **Collections and box sets.** Matinee only displays a TMDB film-series rail on movie pages, requiring `MATINEE_TMDB_API_KEY` with no standalone collection view or show support. Add local `collection` tables for automatic TMDB/TVDB collections and manual admin or user collections, standalone collection pages, custom sort order, and an option to collapse collection members inside library grids as in Jellyfin and Kyoo.
- [ ] **P1** **Playlists.** Add user-owned playlists with custom ordering, duplicate entries, and optional sharing or collaborative edit permissions like Jellyfin's `PlaylistsController`.
- [ ] **P1** **Watchlist and watch states.** Beyond Favorites, add a proper watchlist with Kyoo-style statuses (`planned`, `watching`, `rewatching`, `completed`, `dropped`) and explicit user ratings that also feed into `apps/server/src/recommendations/score.ts`.
- [ ] **P1** **Custom tags.** Add user and admin tags on titles, separate from provider genres, wired into browse filters, search, and parental access policies.
- [ ] **P2** **Browse and search upgrades.**
  - Add Favorites, Unmatched, and technical quality filters such as 4K, HDR, or codec to library grids.
  - Add Random/Shuffle sort, an A-Z jump bar, and a compact list view.
  - Extend global `search.query` to search episode names and overviews in addition to titles, users, people, genres, and studios.
  - Add customizable Home screen row order and per-library exclusions like Jellyfin's `DisplayPreferences`.
  - Add "Report media issue" for broken audio, bad subtitles, or corrupt files, routed into the admin Requests/Issues queue like Seerr.

---

## 5. Watch time, watch history, statistics, and Continue Watching

Matinee tracks wall-clock watch time in `playback_session` capped at session age plus 30 seconds, syncs offline plays from Flutter, supports custom watched dates (`now`, `released`, specific date, `unknown`), and renders personal stats, 7x24 heatmaps, leaderboards, and library codec breakdowns. The remaining gaps sit in history management, rewatches, and analytics depth.

### 5.1 Watch history, rewatches, and portability

- [ ] **P1** **Full chronological watch history log with edit and delete.** `profiles.recent` at `apps/server/src/stats/queries.ts:278-322` deduplicates to one entry per title, caps at 200 items, and omits timestamps, watch durations, and completion flags. Add a paginated `playback_session` log with timestamps, durations, clients, and completion state, plus endpoints to edit timestamps or delete real play sessions. Today, unmarking watched only removes `marked = true` rows, leaving accidental real plays stuck in stats permanently.
- [ ] **P1** **First-class rewatch support.**
  - Fix sticky `watch_progress.completed` in `apps/server/src/rpc/playback.ts:81-99` so rewatching a completed movie or show shows up in Continue Watching and advances Next Up. Kyoo handles this with a `rewatching` state and `rewatchStartedAt`, and Jellyfin adds `enableRewatching` on Next Up.
  - Add a "Log rewatch" action since `markWatched` currently skips already-completed items, and show per-item play count and play history on movie and episode pages.
  - Mark bulk or imported watched entries with a flag like Kyoo's `history.external` so bulk-marking 8 seasons does not bury organic watch history.
- [ ] **P1** **Watch history import, export, and scrobbling.** Add JSON and CSV export/import, a migration importer for Jellyfin, Plex, and Trakt exports so switching self-hosters keep their history, and optional live Trakt or Simkl scrobbling.

### 5.2 Watch time rules and analytics gaps

- [ ] **P1** **Configurable resume and watched thresholds.** `WATCHED_RATIO = 0.92`, `RESUME_MIN_SECONDS = 30`, and `PLAY_MIN_SECONDS = 60` are hardcoded in `apps/server/src/rpc/playback.ts:65, 72` and `apps/server/src/stats/sql.ts:5`. Expose server defaults and optional per-user overrides like Jellyfin's `MinResumePct`, `MaxResumePct`, and `MinResumeDurationSeconds`. Also guard against runaway `watchedSeconds` in looped sittings, which are currently capped only against wall-clock elapsed time and not media duration.
- [ ] **P1** **Admin per-user stats drill-down.** Clicking a viewer in Admin Activity opens `/profiles/$username`, which returns empty stats if that user disabled `shareStats`. Give `serverStats.read` holders an admin drill-down showing any user's watch time, playback methods, clients, and transcodes.
- [ ] **P2** **Fill out missing analytics dimensions.**
  - Surface `currentStreak` and `longestStreak` on user profiles instead of only inside `stats.leaderboard`.
  - Aggregate `playback_session.quality`, already stored in Postgres, into a quality-tier breakdown.
  - Add custom start and end date pickers plus a calendar year / Year in Review preset beyond the fixed `7d`, `30d`, `90d`, `365d`, and `all` options.
  - Add completion and abandonment rates, watched vs unwatched library percentage, per-title watch time outside the top 10, movie vs show watch-time split, per-library activity filters, and bandwidth or peak concurrent stream charts.

### 5.3 Continue Watching and Next Up

- [ ] **P1** **Dismiss or hide from Continue Watching and Next Up.** Today the only way to remove an abandoned show or movie from Home is marking it watched or unwatched. Add a non-destructive Hide action that unhides manually or reappears on the next play.
- [ ] **P1** **Staleness cutoff and `filesAfter` limit fix.** Add a configurable max-days cutoff for Next Up and Continue Watching like Jellyfin's `nextUpDateCutoff` so years-old paused items age off cleanly. Also remove the hardcoded 10-row `filesAfter` cap in `home.nextUp` inside `apps/server/src/rpc/playback.ts`, which can miss the next unwatched episode when many multi-version or already-watched files sit in between.

---

## 6. Playback, transcoding, subtitles, and client parity

### 6.1 Transcoding, audio, and streaming

- [ ] **P1** **Surround audio in streams and AC-3 / E-AC-3 encoding.** `apps/server/src/transcode/audio.ts:101` hardcodes `MAX_CHANNELS = 2` for streaming and only encodes Opus at 192 kbps or AAC at 256 kbps, even though downloads already support 5.1. Any TrueHD, DTS, or PCM track currently downmixes to stereo on home theaters. Add 5.1/7.1 streaming and AC-3 / E-AC-3 encoding, plus real HDMI bitstream passthrough via `audio-spdif` in Flutter's `MpvEngine.kt`.
- [ ] **P1** **HLS remux for Safari and cleaner seeking.** `playback-start.ts:433` only uses HLS for full video transcodes. Remux is always a progressive `empty_moov` fMP4 pipe without byte ranges, forcing Safari into full video transcodes and spawning a fresh ffmpeg process on every out-of-buffer seek. Serving remuxes as fMP4 HLS segments, as Kyoo's Gocoder does, fixes Safari and shares cached remux segments across viewers.
- [ ] **P2** **Adaptive Bitrate HLS.** Generate multi-variant master playlists so mobile players can drop quality automatically on weak connections instead of stalling until the user picks a lower preset manually.
- [ ] **P2** **Additional GPU backends and rotation handling.** Add AMD AMF, Rockchip MPP, Windows D3D11, and video rotation metadata handling in `apps/server/src/transcode/pipeline.ts`.

### 6.2 Subtitles and A/V sync

- [ ] **P1** **Text and ASS subtitle burn-in.** Needed for devices and Cast targets that cannot render ASS/JASSUB or embedded fonts, noted at `apps/server/src/transcode/pipeline.ts:46`. Also add GPU-accelerated overlay for bitmap burn-in where supported instead of CPU `softwareChain` only.
- [ ] **P1** **Subtitle selection modes and cross-episode track memory.** Add Jellyfin's `SubtitlePlaybackMode` options (`Default`, `Smart`, `Always`, `OnlyForced`, `None`), an `"OriginalLanguage"` audio preference, and series-level track memory so choosing Japanese audio and English subtitles on Episode 1 carries into Episode 2. `track_pick` is currently per-file only.
- [ ] **P1** **Remote subtitle search, download, and upload.** Let users search and fetch missing subtitles from OpenSubtitles or SubDL, or upload a sidecar `.srt`/`.ass` file directly in the UI, without switching to Bazarr.
- [ ] **P2** **Audio offset, persisted subtitle offset, and richer caption styling.** Add audio delay / A/V sync adjustment, trivial in Flutter mpv via `audio-delay`, expose subtitle delay on Flutter TV where `tv_playback_screen.dart:753` omits it, persist offsets per file, and add font family, vertical position, opacity, and live-updating subtitle settings on Web where `video-player.tsx:413` currently reads `subtitleLook` only on mount.

### 6.3 Chapters, segments, player UX, and casting

- [ ] **P1** **Full chapter support.** Keep chapters in `MediaProbe` instead of passing `-map_chapters -1` in `playback.ts:372` and `hls-encode.ts:233`. Add seek-bar chapter markers, chapter next/prev skipping, a chapter picker, and optional chapter thumbnails.
- [ ] **P1** **Skip segment controls and manual editor.** Add per-segment-type auto-skip settings (`none`, `ask`, `autoSkip`, and Kyoo's `autoSkipExceptFirstAppearance` so viewers watch a new opening once before auto-skip kicks in), a manual admin editor to add or fix segment timestamps, and credits/post-credits detection for movies, currently restricted to `title.kind === "show"`.
- [ ] **P1** **Casting, remote session control, and external players.**
  - Add Chromecast support and an explicit in-app AirPlay route picker on iOS.
  - Add remote control between Matinee clients so a phone can cast, queue, pause, or seek on a living-room TV, plus attaching co-watchers to a TV session like Jellyfin's `SessionController`.
  - Add an "Open in external player" action for VLC, mpv, Infuse, and MX Player.
- [ ] **P2** **Player conveniences.**
  - In-player multi-version and edition switcher without exiting back to the title page.
  - Sleep timer, "Are you still watching?" binge guard, and account-synced configurable auto-play countdown.
  - Web Picture-in-Picture button calling `requestPictureInPicture()`.
  - Background audio-only playback toggle on mobile, where `PlayerBridge` currently pauses on backgrounding outside PiP.
  - Proactive next-episode preparation at 50% or 75% progress to warm subtitles, trickplay, and fingerprints early, as in Kyoo.
  - Smart downloads on mobile: auto-download the next N unwatched episodes, auto-delete after watched, and a configurable storage cap.

### 6.4 Notifications, webhooks, and client parity

- [ ] **P1** **Outbound webhooks and user notifications.** Matinee currently has no webhook system and no notification delivery. Add:
  - Outbound webhooks for stream start/stop, new media added, request created/approved/declined/arrived, and scan or job failures for Home Assistant, Discord, and automation scripts.
  - User notification channels via an in-app inbox, email/SMTP, Discord, Ntfy, Gotify, Apprise, and mobile push so users learn when requested titles or new episodes arrive.
- [ ] **P1** **Watch Party on Flutter with persistence and chat.** Watch Party is Web-only, lives strictly in server memory so restarts wipe active rooms, and has no text chat or lobby. Port Watch Party to Flutter phone and TV, persist active queues across restarts, and add room chat.
- [ ] **P2** **Close Flutter TV and Apple platform gaps.**
  - Add Statistics, Playback Stats overlay, Subtitle Delay, and other-user Profiles to Flutter TV where appropriate.
  - Validate iOS and tvOS builds on physical devices, and add tvOS frame-rate/dynamic-range matching, PiP, and Top Shelf, noted as pending in `apps/flutter/README.md:153-154`.

---

## Suggested roadmap order

1. **Unblock homelab adoption.** Password auth with invite and recovery fixes, OIDC admin-group mapping, the dotted-path claim fix, `allowedGroups`, multi-group mapping, official `Dockerfile` and `docker-compose.yml`, Settings UI for TMDB/TVDB keys, and env/NixOS options for `trustedProxies`.
2. **Finish half-built media foundations.** Expose `edition` and `role`, collapse multi-version episodes, ship the metadata editor over existing `lockedFields`, add the Unmatched queue and manual file-to-entry linking, render the 5 dropped `TranscodingStats` fields, and enable `keepHdr` on live transcodes.
3. **Close core Jellyfin and Kyoo media gaps.** Full watch history with rewatch support and import/export, Collections, Playlists, Watchlist and Tags, Chapters, auto-skip and editable segments, HLS remux and 5.1 audio transcoding, local artwork, NFO, `.ignore`, anime/absolute ordering, multi-episode and multi-part files, parental controls, and webhooks/notifications.
4. **Polish and cross-client parity.** Watch Party on Flutter, casting and remote session control, smart downloads, multi-provider OIDC, multi-language metadata, backups, and Prometheus/OpenTelemetry metrics.
