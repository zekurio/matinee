import assert from "node:assert/strict"
import test from "node:test"

import type { EpisodeRow } from "@matinee/db"

// The module prepares its queries on import; these tests never connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { EPISODE_LOCK_COLUMNS, keepLocked, withoutProviderImages } =
  await import("./choices")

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
