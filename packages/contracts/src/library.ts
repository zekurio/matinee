import { Artwork } from "./artwork"
import { t } from "./schema"

export const LIBRARY_KINDS = ["movies", "shows"] as const
export const LibraryKind = t.enum(LIBRARY_KINDS)
export type LibraryKind = t.infer<typeof LibraryKind>

export const METADATA_PROVIDERS = ["tmdb", "tvdb"] as const
export const MetadataProviderId = t.enum(METADATA_PROVIDERS)
export type MetadataProviderId = t.infer<typeof MetadataProviderId>

/** A language with an optional region, like `en`, `de-DE`, or `pt-BR`. */
export const MetadataLanguage = t
  .string()
  .trim()
  .regex(/^[a-z]{2}(-[A-Z]{2})?$/, "Use a language code like en or de-DE.")

/** An ISO 3166-1 alpha-2 country code for age ratings, like `DE` or `US`. */
export const RatingCountry = t
  .string()
  .trim()
  .regex(/^[A-Z]{2}$/, "Use a two-letter country code like US or DE.")

/**
 * A language a library's form offers for its metadata. The server picks
 * the ones every provider has a fair amount of data in.
 */
export const MetadataLanguageChoice = t.object({
  /** What the library saves and its provider is asked in, like `pt-BR`. */
  code: MetadataLanguage,
  /**
   * The tag a client names it by, in its own language: `en` for `en-US`.
   * It keeps the region only where that tells two apart, like `pt-BR`.
   */
  nameTag: t.string(),
})
export type MetadataLanguageChoice = t.infer<typeof MetadataLanguageChoice>

export const MetadataProvider = t.object({
  id: MetadataProviderId,
  name: t.string(),
  /** What it is good at, in a line. */
  description: t.string(),
  /** It names and describes episodes, not only the show. */
  episodes: t.boolean(),
  /** The server has the API key it needs. */
  configured: t.boolean(),
  /** What to set to enable it. Null once configured. */
  setup: t.string().nullable(),
})
export type MetadataProvider = t.infer<typeof MetadataProvider>

/** Where a metadata provider credential comes from. */
export const METADATA_KEY_SOURCES = ["saved", "env", "none"] as const
export const MetadataKeySource = t.enum(METADATA_KEY_SOURCES)
export type MetadataKeySource = t.infer<typeof MetadataKeySource>

/**
 * Effective status of metadata provider API keys. Secret values themselves
 * are never returned over the API.
 */
export const MetadataSettings = t.object({
  tmdbConfigured: t.boolean(),
  tmdbSource: MetadataKeySource,
  /** Whether an environment variable or `*_FILE` supplies a fallback TMDB key. */
  tmdbHasEnv: t.boolean(),
  tvdbConfigured: t.boolean(),
  tvdbSource: MetadataKeySource,
  /** Whether an environment variable or `*_FILE` supplies a fallback TheTVDB key. */
  tvdbHasEnv: t.boolean(),
  tvdbPinConfigured: t.boolean(),
  tvdbPinSource: MetadataKeySource,
  /** Whether an environment variable or `*_FILE` supplies a fallback TheTVDB PIN. */
  tvdbPinHasEnv: t.boolean(),
})
export type MetadataSettings = t.infer<typeof MetadataSettings>

/**
 * Update saved metadata provider keys. Omit a field to keep its current
 * saved override; pass null to clear the saved override and fall back to the
 * environment (or none).
 */
export const MetadataSettingsUpdate = t.object({
  tmdbApiKey: t.string().trim().min(1).max(1024).nullable().optional(),
  tvdbApiKey: t.string().trim().min(1).max(1024).nullable().optional(),
  tvdbPin: t.string().trim().min(1).max(256).nullable().optional(),
})
export type MetadataSettingsUpdate = t.infer<typeof MetadataSettingsUpdate>

/** Test a candidate or currently configured API key against a provider. */
export const MetadataProviderTestInput = t.object({
  provider: MetadataProviderId,
  /** Candidate API key to test instead of the configured one. */
  apiKey: t.string().trim().min(1).max(1024).optional(),
  /** Candidate TheTVDB subscriber PIN; null tests without a PIN, omitted uses configured. */
  pin: t.string().trim().min(1).max(256).nullable().optional(),
})
export type MetadataProviderTestInput = t.infer<
  typeof MetadataProviderTestInput
>

export const MetadataProviderTestResult = t.object({
  ok: t.boolean(),
  message: t.string(),
})
export type MetadataProviderTestResult = t.infer<
  typeof MetadataProviderTestResult
>

export const Library = t.object({
  id: t.uuid(),
  name: t.string(),
  kind: LibraryKind,
  /** The folders on the server. Empty unless an admin asks. */
  paths: t.array(t.string()),
  itemCount: t.number().int(),
  /** Movies or shows found. */
  titleCount: t.number().int(),
  /** Titles in this library without a metadata provider match. */
  unmatchedCount: t.number().int(),
  metadataProvider: MetadataProviderId.nullable(),
  metadataLanguage: t.string(),
  /** Country used for displayed content ratings, or null to derive from `metadataLanguage`. */
  ratingCountry: RatingCountry.nullable(),
  lastScannedAt: t.date().nullable(),
  scanning: t.boolean(),
  /** Metadata is being fetched for new or changed titles. */
  refreshing: t.boolean(),
  /**
   * The backdrop of one of its titles, to show the library by. A different
   * title gets picked each day. Null when no title has a backdrop.
   */
  backdrop: Artwork.nullable(),
})
export type Library = t.infer<typeof Library>

const AbsolutePath = t
  .string()
  .trim()
  .min(1, "Use an absolute path.")
  .refine((value) => value.startsWith("/"), "Use an absolute path.")

export const LibraryInput = t.object({
  name: t
    .string()
    .trim()
    .min(1, "Give the library a name.")
    .max(100, "Use at most 100 characters."),
  kind: LibraryKind,
  paths: t
    .array(AbsolutePath)
    .min(1, "Add at least one folder.")
    .max(32)
    .refine(
      (paths) => new Set(paths).size === paths.length,
      "Each folder can be added once.",
    ),
  /** Where titles get names, art, and descriptions. */
  metadataProvider: MetadataProviderId.nullable(),
  metadataLanguage: MetadataLanguage,
  /** Optional ISO 3166-1 alpha-2 country for age ratings. Null/omitted derives from `metadataLanguage`. */
  ratingCountry: RatingCountry.nullable().optional(),
})
export type LibraryInput = t.infer<typeof LibraryInput>

export const DirectoryListing = t.object({
  path: t.string(),
  parent: t.string().nullable(),
  directories: t.array(t.object({ name: t.string(), path: t.string() })),
})
export type DirectoryListing = t.infer<typeof DirectoryListing>
