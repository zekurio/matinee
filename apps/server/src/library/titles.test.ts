import assert from "node:assert/strict"
import test from "node:test"

// The module reads the database's address on import; these tests never
// connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { parseEdition, placeFiles } = await import("./titles")

function movies(...paths: string[]) {
  return placeFiles(paths, "movie").map(({ key, role }) => ({ key, role }))
}

test("an edition tag names the cut, in braces or brackets", () => {
  assert.equal(
    parseEdition("Blade Runner (1982) {edition-Director's Cut}"),
    "Director's Cut",
  )
  assert.equal(parseEdition("Aliens (1986) [edition-Extended ]"), "Extended")
  assert.equal(parseEdition("Aliens (1986) {EDITION-Special}"), "Special")
  assert.equal(parseEdition("Aliens (1986) - 1080p"), null)
  assert.equal(parseEdition("Aliens (1986) {edition-}"), null)
})

test("extras folders give their files a role and their movie's folder", () => {
  assert.deepEqual(
    movies(
      "Dune (2021)/Dune (2021).mkv",
      "Dune (2021)/Trailers/Teaser.mkv",
      "Dune (2021)/Behind The Scenes/Making Of.mkv",
      "Dune (2021)/Featurettes/Sandworms.mkv",
      "Dune (2021)/Deleted Scenes/Cut.mkv",
      "Dune (2021)/Interviews/Villeneuve.mkv",
      "Dune (2021)/Shorts/Short.mkv",
      "Dune (2021)/Samples/Sample.mkv",
      "Dune (2021)/Extras/Bloopers.mkv",
      "Dune (2021)/Extras/Trailers/Final.mkv",
    ),
    [
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)", role: "trailer" },
      { key: "Dune (2021)", role: "behind_the_scenes" },
      { key: "Dune (2021)", role: "featurette" },
      { key: "Dune (2021)", role: "deleted_scene" },
      { key: "Dune (2021)", role: "interview" },
      { key: "Dune (2021)", role: "short" },
      { key: "Dune (2021)", role: "sample" },
      { key: "Dune (2021)", role: "other" },
      // The innermost folder says what the file is.
      { key: "Dune (2021)", role: "trailer" },
    ],
  )
})

test("an extras folder at the top of a library holds no extras", () => {
  assert.deepEqual(movies("Trailers/Teaser.mkv", "Extras/Trailers/Final.mkv"), [
    { key: "Trailers/Teaser.mkv", role: "main" },
    { key: "Extras/Trailers/Final.mkv", role: "main" },
  ])
})

test("versions of one movie in its folder are one title", () => {
  assert.deepEqual(
    movies(
      "Dune (2021)/Dune (2021) - 1080p.mkv",
      "Dune (2021)/Dune (2021) - 4K.mkv",
      "Dune (2021)/Dune.2021.2160p.REMUX.mkv",
      "Dune (2021)/Dune (2021) {edition-Extended}.mkv",
    ).map((file) => file.key),
    ["Dune (2021)", "Dune (2021)", "Dune (2021)", "Dune (2021)"],
  )
})

test("versions with extras stay one title, the extras with them", () => {
  assert.deepEqual(
    movies(
      "Movies/Dune (2021) {tmdb-438631}/Dune (2021) - 1080p.mkv",
      "Movies/Dune (2021) {tmdb-438631}/Dune (2021) - 4K.mkv",
      "Movies/Dune (2021) {tmdb-438631}/Extras/Interview.mkv",
    ),
    [
      { key: "Movies/Dune (2021) {tmdb-438631}", role: "main" },
      { key: "Movies/Dune (2021) {tmdb-438631}", role: "main" },
      { key: "Movies/Dune (2021) {tmdb-438631}", role: "other" },
    ],
  )
})

test("a folder of different movies keeps each file its own title", () => {
  assert.deepEqual(
    movies("Movies/Matrix.mkv", "Movies/Inception.mkv").map((f) => f.key),
    ["Movies/Matrix.mkv", "Movies/Inception.mkv"],
  )
  // One stranger is enough to split the folder.
  assert.deepEqual(
    movies("Dune (2021)/Dune (2021) - 4K.mkv", "Dune (2021)/Arrival.mkv").map(
      (f) => f.key,
    ),
    ["Dune (2021)/Dune (2021) - 4K.mkv", "Dune (2021)/Arrival.mkv"],
  )
  // A remake isn't a version.
  assert.deepEqual(
    movies("Dune (2021)/Dune (2021).mkv", "Dune (2021)/Dune (1984).mkv").map(
      (f) => f.key,
    ),
    ["Dune (2021)/Dune (2021).mkv", "Dune (2021)/Dune (1984).mkv"],
  )
})

test("a lone movie names its folder, extras or not", () => {
  assert.deepEqual(
    movies("Arrival/arrival.2016.1080p.mkv", "Arrival/Trailers/one.mkv").map(
      (f) => f.key,
    ),
    ["Arrival", "Arrival"],
  )
  assert.deepEqual(movies("Loose.mkv"), [{ key: "Loose.mkv", role: "main" }])
})

test("a show's extras have a role and no episode numbers", () => {
  assert.deepEqual(
    placeFiles(
      [
        "Lost/Season 1/Lost S01E01.mkv",
        "Lost/Extras/Lost S01E01 Commentary.mkv",
        "Lost/Season 1/Featurettes/Pilot.mkv",
        "Lost/Season 1/Lost S01E02 {edition-Extended}.mkv",
      ],
      "show",
    ),
    [
      {
        key: "Lost",
        role: "main",
        edition: null,
        season: 1,
        episode: 1,
      },
      {
        key: "Lost",
        role: "other",
        edition: null,
        season: null,
        episode: null,
      },
      {
        key: "Lost",
        role: "featurette",
        edition: null,
        season: null,
        episode: null,
      },
      {
        key: "Lost",
        role: "main",
        edition: "Extended",
        season: 1,
        episode: 2,
      },
    ],
  )
})
