import assert from "node:assert/strict"
import { test } from "node:test"

import { groupItems, itemKey, type Placed, pickVersion } from "./versions"

const SHOW = "00000000-0000-0000-0000-00000000000a"
const MOVIE = "00000000-0000-0000-0000-00000000000b"

function file(
  id: string,
  titleId: string | null,
  season: number | null,
  episode: number | null,
  extra = false,
): Placed {
  return { id, titleId, seasonNumber: season, episodeNumber: episode, extra }
}

test("copies of an episode are one item", () => {
  const hd = file("hd", SHOW, 1, 2)
  const uhd = file("uhd", SHOW, 1, 2)
  assert.equal(itemKey(hd, "show"), itemKey(uhd, "show"))
  assert.notEqual(
    itemKey(hd, "show"),
    itemKey(file("next", SHOW, 1, 3), "show"),
  )
})

test("a show's files without numbers stand alone", () => {
  assert.notEqual(
    itemKey(file("a", SHOW, 1, null), "show"),
    itemKey(file("b", SHOW, 1, null), "show"),
  )
})

test("a movie's files are one item, and its extras aren't part of it", () => {
  assert.equal(
    itemKey(file("cut", MOVIE, null, null), "movie"),
    itemKey(file("theatrical", MOVIE, null, null), "movie"),
  )
  assert.notEqual(
    itemKey(file("trailer", MOVIE, null, null, true), "movie"),
    itemKey(file("cut", MOVIE, null, null), "movie"),
  )
  // An extra with an episode's numbers is no copy of the episode.
  assert.notEqual(
    itemKey(file("making-of", SHOW, 1, 2, true), "show"),
    itemKey(file("hd", SHOW, 1, 2), "show"),
  )
})

test("items keep the order of their first file", () => {
  const files = [
    file("e1", SHOW, 1, 1),
    file("e2-hd", SHOW, 1, 2),
    file("e2-uhd", SHOW, 1, 2),
    file("e3", SHOW, 1, 3),
  ]
  assert.deepEqual(
    groupItems(files, "show").map((versions) => versions.map((f) => f.id)),
    [["e1"], ["e2-hd", "e2-uhd"], ["e3"]],
  )
})

test("the version offered is the one played last, else the first", () => {
  const versions = [{ id: "hd" }, { id: "uhd" }]
  assert.equal(pickVersion(versions, new Map())?.id, "hd")
  assert.equal(
    pickVersion(
      versions,
      new Map([
        ["hd", new Date("2026-01-01")],
        ["uhd", new Date("2026-02-01")],
      ]),
    )?.id,
    "uhd",
  )
  assert.equal(pickVersion([], new Map()), undefined)
})
