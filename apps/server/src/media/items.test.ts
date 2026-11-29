import assert from "node:assert/strict"
import test from "node:test"

import type { MediaItemRole } from "@matinee/contracts"
import type { MediaItemRow } from "@matinee/db"

// The module prepares its queries on import; these tests never connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { episodeNeighbours, playedFiles } = await import("./items")

const at = new Date("2024-01-01T00:00:00Z")

function file(
  id: string,
  relativePath: string,
  season: number | null,
  episode: number | null,
  role: MediaItemRole = "main",
): MediaItemRow {
  return {
    id,
    libraryId: "library",
    folderId: "folder",
    path: `/media/${relativePath}`,
    relativePath,
    title: id,
    titleId: "show",
    role,
    edition: null,
    seasonNumber: season,
    episodeNumber: episode,
    container: "mkv",
    sizeBytes: 1,
    modifiedAt: at,
    fileCreatedAt: at,
    durationSeconds: null,
    probe: null,
    probedAt: null,
    probeError: null,
    createdAt: at,
    seenAt: at,
  }
}

const shows = { showSpecials: true }
const hides = { showSpecials: false }

// In episode order, as `showFiles` returns them: episodes, then extras.
const special = file("s0e1", "Show/Specials/S00E01.mkv", 0, 1)
const e1hd = file("e1hd", "Show/Season 1/S01E01 - 1080p.mkv", 1, 1)
const e1uhd = file("e1uhd", "Show/Season 1/S01E01 - 2160p.mkv", 1, 1)
const e2hd = file("e2hd", "Show/Season 1/S01E02 - 1080p.mkv", 1, 2)
const e2uhd = file("e2uhd", "Show/Season 1/S01E02 - 2160p.mkv", 1, 2)
const e3 = file("e3", "Show/Season 1/S01E03.mkv", 1, 3)
const extra = file("extra", "Show/Extras/Gag Reel.mkv", null, null, "other")
const files = [special, e1hd, e1uhd, e2hd, e2uhd, e3, extra]

const ids = (rows: readonly MediaItemRow[]) => rows.map((row) => row.id)
const neighbours = (
  item: MediaItemRow,
  viewer = shows,
  all: readonly MediaItemRow[] = files,
) => {
  const { previous, next } = episodeNeighbours(all, item, viewer)
  return { previous: previous?.id, next: next?.id }
}

test("next and previous step past other versions of the episode", () => {
  assert.deepEqual(neighbours(e1uhd), { previous: "s0e1", next: "e2hd" })
  assert.deepEqual(neighbours(e1hd), { previous: "s0e1", next: "e2hd" })
  assert.deepEqual(neighbours(e2hd), { previous: "e1hd", next: "e3" })
  assert.deepEqual(neighbours(e3), { previous: "e2hd", next: undefined })
})

test("a step keeps to the folder of the version playing", () => {
  const uhd = (id: string, episode: number) =>
    file(id, `Show/Season 1 4K/S01E0${episode}.mkv`, 1, episode)
  const uhd1 = uhd("4k1", 1)
  const uhd2 = uhd("4k2", 2)
  const all = [e1hd, uhd1, e2hd, uhd2]
  assert.deepEqual(neighbours(uhd1, shows, all), {
    previous: undefined,
    next: "4k2",
  })
  assert.deepEqual(neighbours(uhd2, shows, all), {
    previous: "4k1",
    next: undefined,
  })
  assert.deepEqual(neighbours(e2hd, shows, all), {
    previous: "e1hd",
    next: undefined,
  })
})

test("episodes never step into extras, though an extra plays", () => {
  assert.deepEqual(ids(playedFiles(files, e3, shows)), [
    "s0e1",
    "e1hd",
    "e1uhd",
    "e2hd",
    "e2uhd",
    "e3",
  ])
  assert.equal(neighbours(e3).next, undefined)
  assert.ok(ids(playedFiles(files, extra, shows)).includes("extra"))
  assert.deepEqual(neighbours(extra), { previous: "e3", next: undefined })
})

test("hidden specials are skipped, unless one is playing", () => {
  assert.deepEqual(neighbours(e1hd, hides), {
    previous: undefined,
    next: "e2hd",
  })
  assert.deepEqual(neighbours(special, hides), {
    previous: undefined,
    next: "e1hd",
  })
  assert.ok(!ids(playedFiles(files, e1hd, hides)).includes("s0e1"))
})

test("files without numbers are each their own episode", () => {
  const a = file("a", "Show/Clip A.mkv", null, null)
  const b = file("b", "Show/Clip B.mkv", null, null)
  assert.deepEqual(neighbours(a, shows, [a, b]), {
    previous: undefined,
    next: "b",
  })
})
