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

test("filename suffixes give movie extras their role beside the main feature", () => {
  assert.deepEqual(
    movies(
      "Dune (2021)/Dune (2021).mkv",
      "Dune (2021)/Dune (2021)-trailer.mkv",
      "Dune (2021)/Dune (2021)_trailer.mkv",
      "Dune (2021)/Dune.2021.trailer.mkv",
      "Dune (2021)/Making Of-behindthescenes.mkv",
      "Dune (2021)/Cut One-deleted.mkv",
      "Dune (2021)/Cut Two-deletedscene.mkv",
      "Dune (2021)/Cut Three-deleted-scene.mkv",
      "Dune (2021)/Sandworms-featurette.mkv",
      "Dune (2021)/Villeneuve-interview.mkv",
      "Dune (2021)/Opening-scene.mkv",
      "Dune (2021)/Fight-clip.mkv",
      "Dune (2021)/Prologue-short.mkv",
      "Dune (2021)/Dune.2021.1080p-sample.mkv",
      "Dune (2021)/Dune.2021.1080p.sample.mkv",
      "Dune (2021)/Bloopers-extra.mkv",
      "Dune (2021)/Gag Reel-other.mkv",
    ),
    [
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)", role: "trailer" },
      { key: "Dune (2021)", role: "trailer" },
      { key: "Dune (2021)", role: "trailer" },
      { key: "Dune (2021)", role: "behind_the_scenes" },
      { key: "Dune (2021)", role: "deleted_scene" },
      { key: "Dune (2021)", role: "deleted_scene" },
      { key: "Dune (2021)", role: "deleted_scene" },
      { key: "Dune (2021)", role: "featurette" },
      { key: "Dune (2021)", role: "interview" },
      { key: "Dune (2021)", role: "scene" },
      { key: "Dune (2021)", role: "scene" },
      { key: "Dune (2021)", role: "short" },
      { key: "Dune (2021)", role: "sample" },
      { key: "Dune (2021)", role: "sample" },
      { key: "Dune (2021)", role: "other" },
      { key: "Dune (2021)", role: "other" },
    ],
  )
})

test("filename suffixes do not false-positive on real movie titles or sole ambiguous files", () => {
  assert.deepEqual(movies("The Interview (2014)/The Interview (2014).mkv"), [
    { key: "The Interview (2014)", role: "main" },
  ])
  assert.deepEqual(movies("The Interview (2014)/The.Interview.mkv"), [
    { key: "The Interview (2014)", role: "main" },
  ])
  assert.deepEqual(movies("The Interview (2014)/The_Interview.mkv"), [
    { key: "The Interview (2014)", role: "main" },
  ])
  assert.deepEqual(movies("The Interview (2014)/The-Interview.mkv"), [
    { key: "The Interview (2014)", role: "main" },
  ])
  assert.deepEqual(movies("Short Term 12 (2013)/Short Term 12.mkv"), [
    { key: "Short Term 12 (2013)", role: "main" },
  ])
  assert.deepEqual(
    movies(
      "The Big Short (2015)/The.Big.Short.mkv",
      "The Big Short (2015)/The.Big.Short-trailer.mkv",
    ),
    [
      { key: "The Big Short (2015)", role: "main" },
      { key: "The Big Short (2015)", role: "trailer" },
    ],
  )
  assert.deepEqual(
    movies(
      "Movies/Matrix.mkv",
      "Movies/The.Big.Short.mkv",
      "Movies/The.Other.mkv",
    ),
    [
      { key: "Movies/Matrix.mkv", role: "main" },
      { key: "Movies/The.Big.Short.mkv", role: "main" },
      { key: "Movies/The.Other.mkv", role: "main" },
    ],
  )
  // A lone file with an ambiguous hyphenated word stays main, while clearly
  // marked trailers and samples are still extras.
  assert.deepEqual(movies("Loose-Short.mkv"), [
    { key: "Loose-Short.mkv", role: "main" },
  ])
  assert.deepEqual(movies("Dune (2021)/Dune (2021)-trailer.mkv"), [
    { key: "Dune (2021)", role: "trailer" },
  ])
  assert.deepEqual(movies("Dune (2021)/Dune (2021)-sample.mkv"), [
    { key: "Dune (2021)", role: "sample" },
  ])
})

test("show episode suffix extras get their role and no episode numbers", () => {
  assert.deepEqual(
    placeFiles(
      [
        "Lost/Season 1/Lost S01E01.mkv",
        "Lost/Season 1/Lost S01E01-deleted.mkv",
        "Lost/Season 1/Lost S01E01-behindthescenes.mkv",
        "Lost/Season 1/Lost S01E01-featurette.mkv",
        "Lost/Season 1/Lost S01E01-interview.mkv",
        "Lost/Season 1/Lost S01E01-clip.mkv",
        "Lost/Season 1/Lost S01E01-short.mkv",
        "Lost/Season 1/Lost S01E01-sample.mkv",
        "Lost/Season 1/Lost S01E01-extra.mkv",
        "Lost/Lost-trailer.mkv",
        "Lost/Season 1/Lost.S01E05.The.Interview.mkv",
        "Lost/Season 1/Lost - S01E06 - Deleted.mkv",
      ],
      "show",
    ),
    [
      { key: "Lost", role: "main", edition: null, season: 1, episode: 1 },
      {
        key: "Lost",
        role: "deleted_scene",
        edition: null,
        season: null,
        episode: null,
      },
      {
        key: "Lost",
        role: "behind_the_scenes",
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
        role: "interview",
        edition: null,
        season: null,
        episode: null,
      },
      {
        key: "Lost",
        role: "scene",
        edition: null,
        season: null,
        episode: null,
      },
      {
        key: "Lost",
        role: "short",
        edition: null,
        season: null,
        episode: null,
      },
      {
        key: "Lost",
        role: "sample",
        edition: null,
        season: null,
        episode: null,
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
        role: "trailer",
        edition: null,
        season: null,
        episode: null,
      },
      // Real episode titles ending in suffix words stay main with episode numbers.
      { key: "Lost", role: "main", edition: null, season: 1, episode: 5 },
      { key: "Lost", role: "main", edition: null, season: 1, episode: 6 },
    ],
  )
})

test("mixed movie folders keep matching versions grouped while splitting unrelated movies", () => {
  // 2 versions of Dune + 1 unrelated Arrival -> Dune stays grouped under its folder.
  assert.deepEqual(
    movies(
      "Dune (2021)/Dune (2021) - 1080p.mkv",
      "Dune (2021)/Dune (2021) - 4K.mkv",
      "Dune (2021)/Arrival (2016).mkv",
    ),
    [
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)/Arrival (2016).mkv", role: "main" },
    ],
  )

  // Editions and extras stay with the folder's movie even with a stray movie beside them.
  assert.deepEqual(
    movies(
      "Dune (2021)/Dune (2021) - 1080p.mkv",
      "Dune (2021)/Dune (2021) {edition-Extended}.mkv",
      "Dune (2021)/Trailers/Teaser.mkv",
      "Dune (2021)/Dune (2021)-behindthescenes.mkv",
      "Dune (2021)/Arrival (2016).mkv",
      "Dune (2021)/Arrival (2016)-trailer.mkv",
    ),
    [
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)", role: "trailer" },
      { key: "Dune (2021)", role: "behind_the_scenes" },
      { key: "Dune (2021)/Arrival (2016).mkv", role: "main" },
      { key: "Dune (2021)/Arrival (2016).mkv", role: "trailer" },
    ],
  )

  // Multiple versions of the 2021 movie stay grouped while the 1984 remake stays separate.
  assert.deepEqual(
    movies(
      "Dune (2021)/Dune (2021) - 1080p.mkv",
      "Dune (2021)/Dune (2021) - 4K.mkv",
      "Dune (2021)/Dune (1984).mkv",
    ),
    [
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)/Dune (1984).mkv", role: "main" },
    ],
  )

  // Multiple versions inside a generic folder still group together regardless of input order.
  assert.deepEqual(
    movies(
      "Movies/Dune (2021) - 4K.mkv",
      "Movies/Arrival (2016).mkv",
      "Movies/Dune (2021) - 1080p.mkv",
    ),
    [
      { key: "Movies/Dune (2021) - 1080p.mkv", role: "main" },
      { key: "Movies/Arrival (2016).mkv", role: "main" },
      { key: "Movies/Dune (2021) - 1080p.mkv", role: "main" },
    ],
  )

  // A single movie with folder extras keeps the folder key alongside a stray movie.
  assert.deepEqual(
    movies(
      "Dune (2021)/Dune (2021).mkv",
      "Dune (2021)/Trailers/Teaser.mkv",
      "Dune (2021)/Arrival (2016).mkv",
    ),
    [
      { key: "Dune (2021)", role: "main" },
      { key: "Dune (2021)", role: "trailer" },
      { key: "Dune (2021)/Arrival (2016).mkv", role: "main" },
    ],
  )
})
