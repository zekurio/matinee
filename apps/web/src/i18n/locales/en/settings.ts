import { defineMessages } from "../../catalog"

export default defineMessages("settings", {
  // The settings dialog and its navigation.
  "settings.title": "Settings",
  "settings.close": "Close settings",
  "settings.back": "Back to settings",
  "settings.search": "Search settings",
  "settings.noMatch": "No settings match “{query}”.",
  "settings.group.account": "Settings",
  "settings.group.admin": "Administration",
  // Keywords are what a search finds a section by, separated by commas.
  "settings.section.account.label": "Account",
  "settings.section.account.description":
    "Profile, passkeys, single sign-on, sessions, and API tokens",
  "settings.section.account.keywords":
    "Profile, Display name, Picture, Favorites, Statistics, Share, Privacy, Watch history, Export, Import, Jellyfin, Trakt, Passkeys, Security key, Sign-in methods, Single sign-on, Linked accounts, OIDC, Sessions, Devices, Sign out, API tokens, Tokens",
  "settings.section.profiles.label": "Profiles",
  "settings.section.profiles.description":
    "Who's watching: a profile for each person, with PINs and limits",
  "settings.section.profiles.keywords":
    "Profiles, Who's watching, Household, Family, Kids, Children, PIN, Lock, Limits, Parental controls, Switch profile",
  "settings.section.appearance.label": "Appearance",
  "settings.section.appearance.description":
    "Language, color scheme, and themes",
  "settings.section.appearance.keywords":
    "Language, Translation, Theme, Dark mode, Light mode, Color scheme, Colors, Custom theme, Import theme, VS Code",
  "settings.section.playback.label": "Playback",
  "settings.section.playback.description": "Languages, quality, and codecs",
  "settings.section.playback.keywords":
    "Audio language, Subtitles, Captions, Forced subtitles, Language, Quality, Video codec, Audio codec, HEVC, AV1, Opus, Passthrough, Dolby, Surround, Specials, Season 0",
  "settings.section.libraries.label": "Libraries",
  "settings.section.libraries.description": "Folders Matinee scans for video",
  "settings.section.libraries.keywords":
    "Add library, Folders, Scan now, Media, Remove library",
  "settings.section.metadata.label": "Metadata",
  "settings.section.metadata.description": "TMDB and TheTVDB API keys",
  "settings.section.metadata.keywords":
    "Metadata, Providers, TMDB, TheTVDB, API key, Read access token, Subscriber PIN, PIN, Discover, Recommendations",
  "settings.section.users.label": "Users",
  "settings.section.users.description": "Accounts and roles",
  "settings.section.users.keywords":
    "Admin, Role, Delete user, Sign out everywhere, Sessions, Invite, Invite link",
  "settings.section.access.label": "Access",
  "settings.section.access.description": "Groups, libraries, and limits",
  "settings.section.access.keywords":
    "Access groups, Groups, Permissions, Libraries, Bit rate, Limit, Bandwidth, Encoding, Transcoding, Downloads, Streams, Devices, Provider groups, Kids",
  "settings.section.requests.label": "Connections",
  "settings.section.requests.description":
    "Where requests go, and what fills each library",
  "settings.section.requests.keywords":
    "Requests, Asks, Connections, Radarr, Sonarr, API key, Fill from, Quality, Save to, Root folder, Quality profile, Anime, Series type",
  "settings.section.authentication.label": "Authentication",
  "settings.section.authentication.description": "Passkeys and single sign-on",
  "settings.section.authentication.keywords":
    "Passkeys, Sign-in methods, Single sign-on, SSO, OIDC, OpenID Connect, Issuer URL, Client ID, Client secret, Redirect URI, Create accounts, Sign-up, Registration, Authelia, Authentik, Keycloak",
  "settings.section.transcoding.label": "Transcoding",
  "settings.section.transcoding.description":
    "FFmpeg, GPUs, and HDR tone mapping",
  "settings.section.transcoding.keywords":
    "FFmpeg, jellyfin-ffmpeg, Hardware acceleration, GPU, VAAPI, Quick Sync, QSV, NVENC, VideoToolbox, HEVC, AV1, Tone mapping, HDR, Dolby Vision, Deinterlacing, Throttling, CRF, Preset",
  "settings.section.trickplay.label": "Trickplay",
  "settings.section.trickplay.description": "Thumbnails on the seek bar",
  "settings.section.trickplay.keywords":
    "Seek bar, Scrubbing, Preview thumbnails, Thumbnails, Keyframes, Interval",
  "settings.section.playbackRules.label": "Playback rules",
  "settings.section.playbackRules.description":
    "Watched, resume, and shelf staleness thresholds",
  "settings.section.playbackRules.keywords":
    "Watched, Threshold, Resume, Play minimum, Continue watching, Next up, Cutoff, Staleness, Rewatch",
  "settings.section.network.label": "Network",
  "settings.section.network.description":
    "Local networks, proxies, and upload speed",
  "settings.section.network.keywords":
    "Local network, LAN, Remote, Reverse proxy, Trusted proxies, X-Forwarded-For, CIDR, IP address, Upload, Bandwidth, Bit rate, Watch party",
  "settings.section.jobs.label": "Jobs",
  "settings.section.jobs.description": "Background queues and scheduled tasks",
  "settings.section.jobs.keywords":
    "Queues, Workers, Concurrency, Scheduled tasks, Scan libraries, Refresh metadata, Media info, ffprobe, Thumbnails, Trickplay, Pause, Cancel, Run now",
  "settings.section.webhooks.label": "Webhooks",
  "settings.section.webhooks.description":
    "Outbound notifications for Discord, Ntfy, Gotify, and JSON",
  "settings.section.webhooks.keywords":
    "Webhooks, Notifications, Discord, Ntfy, Gotify, Alerts, HMAC, Signing secret, Events",
  "settings.section.system.label": "System",
  "settings.section.system.description": "Storage usage and live server logs",
  "settings.section.system.keywords":
    "System, Storage, Disk space, Free space, Logs, Server logs, Diagnostics, Prometheus, Metrics",
  "settings.section.branding.label": "Branding",
  "settings.section.branding.description": "Accent color and login screen",
  "settings.section.branding.keywords":
    "Accent color, Brand color, Default theme, Appearance, Login screen, Sign-in page, Backdrop, Posters, Thumbs, Artwork",
})
