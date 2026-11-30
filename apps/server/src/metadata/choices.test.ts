import assert from "node:assert/strict"
import test from "node:test"

import {
  EPISODE_LOCKABLE_FIELDS,
  TITLE_LOCKABLE_FIELDS,
} from "@matinee/contracts"
import type { EpisodeRow } from "@matinee/db"

import { InvalidTrailerError, parseTrailerInputs, resolveLocks } from "./edit"

// The module prepares its queries on import; these tests never connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const {
  EPISODE_IMAGE_COLUMNS,
  EPISODE_LOCK_COLUMNS,
  keepLocked,
  mergeRow,
  mergeTitle,
  shouldReplaceCredits,
  withoutProviderImages,
} = await import("./choices")

const fresh: EpisodeRow = {
  titleId: "t",
  seasonNumber: 1,
  episodeNumber: 2,
  name: "Provider name",
  overview: "Provider overview",
  airDate: "2024-01-02",
  runtimeMinutes: 24,
  rating: 7.5,
  stillId: "provider-still",
  lockedFields: [],
}

const freshTitle = {
  name: "The Matrix",
  sortName: "matrix",
  originalName: "The Matrix",
  originalLanguage: "en",
  year: 1999,
  overview: "Provider overview",
  tagline: "Welcome to the Real World.",
  genres: ["Action", "Science Fiction"],
  rating: 8.7,
  contentRating: "R",
  contentRatings: { US: "R", DE: "16" },
  releaseDate: "1999-03-31",
  status: null,
  runtimeMinutes: 136,
  studios: ["Warner Bros."],
  tags: [],
  trailers: [{ key: "vKQi3bBA1y8", name: "Official Trailer", language: "en" }],
  externalIds: { imdb: "tt0133093", tmdb: "603" },
  posterId: "provider-poster",
  backdropId: "provider-backdrop",
  logoId: "provider-logo",
  lockedFields: [],
}

test("keepLocked keeps the admin's value only for the fields they locked", () => {
  const current: EpisodeRow = {
    ...fresh,
    name: "My name",
    overview: "Old overview",
    rating: null,
    stillId: null,
    lockedFields: ["name", "rating", "still"],
  }
  assert.deepEqual(keepLocked(fresh, current, EPISODE_LOCK_COLUMNS), {
    ...fresh,
    name: "My name",
    // A locked null is kept too: the admin cleared it on purpose.
    rating: null,
    stillId: null,
    lockedFields: ["name", "rating", "still"],
  })
})

test("keepLocked takes the provider's row whole without earlier locks", () => {
  assert.deepEqual(keepLocked(fresh, undefined, EPISODE_LOCK_COLUMNS), fresh)
})

test("withoutProviderImages drops provider and removed images, keeps uploads and text", () => {
  const row = { posterId: "provider", backdropId: "upload", logoId: null }
  const images = {
    poster: "posterId",
    backdrop: "backdropId",
    logo: "logoId",
  } as const
  assert.deepEqual(
    withoutProviderImages(
      ["poster", "backdrop", "logo", "name", "genres"],
      row,
      images,
      new Set(["upload"]),
    ),
    ["backdrop", "name", "genres"],
  )
})

test("mergeTitle in unlocked mode respects externalIds, sortName, and credits locks", () => {
  const current = {
    ...freshTitle,
    name: "Matrix (Custom)",
    sortName: "001 matrix",
    overview: "Old overview",
    externalIds: { imdb: "tt9999999", custom: "abc" },
    lockedFields: ["name", "externalIds", "credits"] as const,
  }
  const merged = mergeTitle({
    mode: "unlocked",
    fresh: freshTitle,
    current: { ...current, lockedFields: [...current.lockedFields] },
  })
  assert.equal(merged.name, "Matrix (Custom)")
  // sortName is unlocked, so it derives from the kept locked name.
  assert.equal(merged.sortName, "matrix (custom)")
  assert.equal(merged.overview, "Provider overview")
  assert.deepEqual(merged.externalIds, { imdb: "tt9999999", custom: "abc" })
  assert.deepEqual(merged.lockedFields, ["name", "externalIds", "credits"])
})

test("mergeTitle in missing mode fills empty unlocked fields and merges missing externalIds", () => {
  const current = {
    ...freshTitle,
    name: "Existing Name",
    sortName: "existing name",
    overview: null,
    tagline: null,
    genres: [],
    studios: ["Custom Studio"],
    externalIds: { imdb: "tt0133093" },
    posterId: null,
    backdropId: "existing-backdrop",
    logoId: null,
    // Locked null stays null even in missing mode.
    lockedFields: ["tagline", "logo"] as const,
  }
  const merged = mergeTitle({
    mode: "missing",
    fresh: freshTitle,
    current: { ...current, lockedFields: [...current.lockedFields] },
  })
  assert.equal(merged.name, "Existing Name")
  assert.equal(merged.overview, "Provider overview")
  assert.equal(merged.tagline, null)
  assert.deepEqual(merged.genres, ["Action", "Science Fiction"])
  assert.deepEqual(merged.studios, ["Custom Studio"])
  assert.deepEqual(merged.externalIds, { imdb: "tt0133093", tmdb: "603" })
  assert.equal(merged.posterId, "provider-poster")
  assert.equal(merged.backdropId, "existing-backdrop")
  assert.equal(merged.logoId, null)
})

test("mergeTitle in images mode refreshes only unlocked artwork and preserves text", () => {
  const current = {
    ...freshTitle,
    name: "Manual Name",
    sortName: "manual name",
    overview: "Manual overview",
    externalIds: { custom: "1" },
    posterId: "old-poster",
    backdropId: "locked-backdrop",
    logoId: null,
    lockedFields: ["backdrop"] as const,
  }
  const merged = mergeTitle({
    mode: "images",
    fresh: freshTitle,
    current: { ...current, lockedFields: [...current.lockedFields] },
  })
  assert.equal(merged.name, "Manual Name")
  assert.equal(merged.overview, "Manual overview")
  assert.deepEqual(merged.externalIds, { custom: "1" })
  assert.equal(merged.posterId, "provider-poster")
  assert.equal(merged.backdropId, "locked-backdrop")
  assert.equal(merged.logoId, "provider-logo")
  assert.deepEqual(merged.lockedFields, ["backdrop"])
})

test("mergeTitle in all mode unlocks text and provider images but keeps locked uploads", () => {
  const current = {
    ...freshTitle,
    name: "Manual Name",
    sortName: "manual sort",
    posterId: "uploaded-poster",
    backdropId: "picked-provider-backdrop",
    logoId: null,
    lockedFields: [
      "name",
      "sortName",
      "credits",
      "poster",
      "backdrop",
      "logo",
    ] as const,
  }
  const merged = mergeTitle({
    mode: "all",
    fresh: freshTitle,
    current: { ...current, lockedFields: [...current.lockedFields] },
    uploads: new Set(["uploaded-poster"]),
  })
  assert.equal(merged.name, "The Matrix")
  assert.equal(merged.sortName, "matrix")
  assert.equal(merged.posterId, "uploaded-poster")
  assert.equal(merged.backdropId, "provider-backdrop")
  assert.equal(merged.logoId, "provider-logo")
  assert.deepEqual(merged.lockedFields, ["poster"])
})

test("mergeRow handles episode refresh modes consistently", () => {
  const current: EpisodeRow = {
    ...fresh,
    name: "Manual Episode",
    overview: null,
    stillId: "uploaded-still",
    lockedFields: ["name", "still"],
  }
  const missing = mergeRow({
    mode: "missing",
    fresh,
    current,
    fields: EPISODE_LOCKABLE_FIELDS,
    columns: EPISODE_LOCK_COLUMNS,
    images: EPISODE_IMAGE_COLUMNS,
  })
  assert.equal(missing.name, "Manual Episode")
  assert.equal(missing.overview, "Provider overview")
  assert.equal(missing.stillId, "uploaded-still")

  const all = mergeRow({
    mode: "all",
    fresh,
    current,
    fields: EPISODE_LOCKABLE_FIELDS,
    columns: EPISODE_LOCK_COLUMNS,
    images: EPISODE_IMAGE_COLUMNS,
    uploads: new Set(["uploaded-still"]),
  })
  assert.equal(all.name, "Provider name")
  assert.equal(all.stillId, "uploaded-still")
  assert.deepEqual(all.lockedFields, ["still"])
})

test("shouldReplaceCredits respects refresh mode, credits lock, and existing credit count", () => {
  assert.equal(shouldReplaceCredits("images", [], 0), false)
  assert.equal(shouldReplaceCredits("all", ["credits"], 10), true)
  assert.equal(shouldReplaceCredits("unlocked", ["credits"], 10), false)
  assert.equal(shouldReplaceCredits("unlocked", [], 10), true)
  assert.equal(shouldReplaceCredits("missing", [], 3), false)
  assert.equal(shouldReplaceCredits("missing", [], 0), true)
  assert.equal(shouldReplaceCredits("missing", ["credits"], 0), false)
})

test("resolveLocks supports lockAll, explicit locks, auto-lock on edit, and sortName unlock", () => {
  assert.deepEqual(
    resolveLocks({
      all: TITLE_LOCKABLE_FIELDS,
      current: [],
      edited: [],
      lockAll: true,
    }),
    [...TITLE_LOCKABLE_FIELDS],
  )
  assert.deepEqual(
    resolveLocks({
      all: TITLE_LOCKABLE_FIELDS,
      current: ["name", "credits"],
      edited: ["overview"],
      lockAll: false,
    }),
    [],
  )
  assert.deepEqual(
    resolveLocks({
      all: TITLE_LOCKABLE_FIELDS,
      current: ["poster", "sortName"],
      edited: ["name", "credits"],
      unlocked: ["sortName"],
    }),
    ["poster", "name", "credits"],
  )
  assert.deepEqual(
    resolveLocks({
      all: TITLE_LOCKABLE_FIELDS,
      current: ["poster", "name"],
      edited: ["overview"],
      explicit: ["credits", "name", "credits"],
    }),
    ["name", "credits"],
  )
})

test("parseTrailerInputs normalizes YouTube URLs/IDs, deduplicates, and rejects invalid URLs", () => {
  assert.deepEqual(
    parseTrailerInputs([
      { url: "https://www.youtube.com/watch?v=vKQi3bBA1y8", name: " Main " },
      { url: "https://youtu.be/vKQi3bBA1y8", name: "Duplicate" },
      { url: "dQw4w9WgXcQ", name: null, language: "en" },
    ]),
    [
      { key: "vKQi3bBA1y8", name: "Main", language: null },
      { key: "dQw4w9WgXcQ", name: null, language: "en" },
    ],
  )
  assert.throws(
    () => parseTrailerInputs([{ url: "https://example.com/not-youtube" }]),
    InvalidTrailerError,
  )
})
