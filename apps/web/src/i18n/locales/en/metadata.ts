import { defineMessages } from "../../catalog"

export default defineMessages("metadata", {
  // Where a show is in its run, beside its year and seasons. The server
  // maps the metadata provider's word to one of these, as Jellyfin does.
  "metadata.status.continuing": "Continuing",
  "metadata.status.ended": "Ended",
  "metadata.status.unreleased": "Not yet released",

  // Settings: Metadata provider API keys.
  "metadata.settings.loadFailed":
    "Couldn't load the metadata settings. {error}",
  "metadata.settings.source.saved": "Saved",
  "metadata.settings.source.env": "From environment",
  "metadata.settings.source.none": "Not configured",
  "metadata.settings.test": "Test",
  "metadata.settings.testing": "Testing…",
  "metadata.settings.connected": "Connected",
  "metadata.settings.testFailed": "Failed",
  "metadata.settings.key.saved": "Saved — type to replace",
  "metadata.settings.key.fromEnv": "Set by {env} — type to override",
  "metadata.settings.key.keep": "Keep saved value",
  "metadata.settings.key.useEnv": "Use environment value",
  "metadata.settings.key.remove": "Remove saved value",
  "metadata.settings.key.envApplies":
    "Saving clears the saved value and falls back to {env}.",
  "metadata.settings.key.removed": "Saving removes the saved value.",
  "metadata.settings.tmdb.note":
    "Powers movie and show metadata, Discover, recommendations, and age ratings. Takes a v3 API key or v4 read access token.",
  "metadata.settings.tmdb.apiKey": "API key or read access token",
  "metadata.settings.tmdb.placeholder": "Paste a TMDB API key or token",
  "metadata.settings.tvdb.note":
    "Provides show metadata in the season order Sonarr uses, plus movies, logos, and episode stills.",
  "metadata.settings.tvdb.apiKey": "API key",
  "metadata.settings.tvdb.placeholder": "Paste a TheTVDB v4 API key",
  "metadata.settings.tvdb.pin": "Subscriber PIN (optional)",
  "metadata.settings.tvdb.pinPlaceholder":
    "Only needed if your key requires a subscriber PIN",
})
