import assert from "node:assert/strict"
import test from "node:test"

// The module reads the database's address on import; these tests never
// connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const {
  parseEdition,
  placeFiles,
  planTitleAssignments,
  resolveEpisodeOrderNumbers,
  staleTitleIds,
} = await import("./titles")
const { normalizeAbsoluteEpisodes, tvdbSeasonType } =
  await import("../metadata/tvdb/details")
const { toAbsoluteEpisodeDetails } = await import("../metadata/tmdb/details")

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
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "other",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "featurette",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "main",
        edition: "Extended",
        season: 1,
        episode: 2,
        episodeEnd: null,
        part: null,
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
      {
        key: "Lost",
        role: "main",
        edition: null,
        season: 1,
        episode: 1,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "deleted_scene",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "behind_the_scenes",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "featurette",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "interview",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "scene",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "short",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "sample",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "other",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "trailer",
        edition: null,
        season: null,
        episode: null,
        episodeEnd: null,
        part: null,
      },
      // Real episode titles ending in suffix words stay main with episode numbers.
      {
        key: "Lost",
        role: "main",
        edition: null,
        season: 1,
        episode: 5,
        episodeEnd: null,
        part: null,
      },
      {
        key: "Lost",
        role: "main",
        edition: null,
        season: 1,
        episode: 6,
        episodeEnd: null,
        part: null,
      },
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

test("multi-part stacked movies group into one title with sequential part numbers", () => {
  assert.deepEqual(
    placeFiles(
      [
        "Lord of the Rings (2001)/Lord of the Rings (2001) - CD1.mkv",
        "Lord of the Rings (2001)/Lord of the Rings (2001) - CD2.mkv",
      ],
      "movie",
    ).map(({ key, role, part }) => ({ key, role, part })),
    [
      { key: "Lord of the Rings (2001)", role: "main", part: 1 },
      { key: "Lord of the Rings (2001)", role: "main", part: 2 },
    ],
  )

  assert.deepEqual(
    placeFiles(
      ["Lord of the Rings (2001)/CD1.mkv", "Lord of the Rings (2001)/CD2.mkv"],
      "movie",
    ).map(({ key, role, part }) => ({ key, role, part })),
    [
      { key: "Lord of the Rings (2001)", role: "main", part: 1 },
      { key: "Lord of the Rings (2001)", role: "main", part: 2 },
    ],
  )

  // Real sequel names with "Part 2" before the year stay separate and unstacked.
  assert.deepEqual(
    placeFiles(
      ["The Godfather Part 2 (1974)/The Godfather Part 2 (1974).mkv"],
      "movie",
    ).map(({ key, part }) => ({ key, part })),
    [{ key: "The Godfather Part 2 (1974)", part: null }],
  )
})

test("show placement captures multi-episode ranges and part numbers", () => {
  assert.deepEqual(
    placeFiles(
      [
        "Lost/Season 1/Lost - S01E01-E02 - Pilot.mkv",
        "Lost/Season 1/Lost - S01E24 - Exodus - Part 1.mkv",
        "Lost/Season 1/Lost - S01E24 - Exodus - Part 2.mkv",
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
        episodeEnd: 2,
        part: null,
      },
      {
        key: "Lost",
        role: "main",
        edition: null,
        season: 1,
        episode: 24,
        episodeEnd: null,
        part: 1,
      },
      {
        key: "Lost",
        role: "main",
        edition: null,
        season: 1,
        episode: 24,
        episodeEnd: null,
        part: 2,
      },
    ],
  )
})

test("planTitleAssignments and staleTitleIds preserve linkLocked files and their titles", () => {
  const now = new Date("2026-01-01T00:00:00Z")
  const items = [
    {
      id: "locked-item",
      relativePath: "Movies/Wrong Name (2020).mkv",
      createdAt: now,
      titleId: "manual-title",
      seasonNumber: null,
      episodeNumber: null,
      episodeEndNumber: null,
      partNumber: 2,
      role: "main" as const,
      edition: "Director's Cut",
      linkLocked: true,
    },
    {
      id: "unlocked-item",
      relativePath: "Movies/Dune (2021).mkv",
      createdAt: now,
      titleId: null,
      seasonNumber: null,
      episodeNumber: null,
      episodeEndNumber: null,
      partNumber: null,
      role: "main" as const,
      edition: null,
      linkLocked: false,
    },
  ]
  const placements = placeFiles(
    items.map((item) => item.relativePath),
    "movie",
  )
  const titleIdsByPath = new Map([
    ["Movies/Dune (2021).mkv", "dune-title"],
    ["Movies/Wrong Name (2020).mkv", "wrong-title"],
  ])

  const { groups, updates } = planTitleAssignments({
    items,
    placements,
    titleIdsByPath,
    kind: "movie",
  })

  // Locked items never create ghost path groups and are never overwritten.
  assert.deepEqual([...groups.keys()], ["Movies/Dune (2021).mkv"])
  assert.deepEqual(updates, [
    {
      id: "unlocked-item",
      titleId: "dune-title",
      season: null,
      episode: null,
      episodeEnd: null,
      part: null,
      role: "main",
      edition: null,
    },
  ])

  // Titles still referenced by locked items are never deleted as stale.
  const stale = staleTitleIds(
    [
      { id: "dune-title", path: "Movies/Dune (2021).mkv" },
      { id: "manual-title", path: "Movies/Split Target" },
      { id: "orphan-title", path: "Movies/Removed.mkv" },
    ],
    new Set(groups.keys()),
    new Set(["manual-title"]),
  )
  assert.deepEqual(stale, ["orphan-title"])
})

test("resolveEpisodeOrderNumbers maps absolute files according to episodeOrder", () => {
  const multiSeason = [
    ...Array.from({ length: 24 }, (_, i) => ({ season: 1, episode: i + 1 })),
    ...Array.from({ length: 24 }, (_, i) => ({ season: 2, episode: i + 1 })),
  ]
  const absoluteList = Array.from({ length: 48 }, (_, i) => ({
    season: 1,
    episode: i + 1,
  }))

  // Aired order maps absolute episode 47 (and 47-48) into Season 2 Episode 23(-24).
  assert.deepEqual(
    resolveEpisodeOrderNumbers(
      "Anime/Anime - 047.mkv",
      "main",
      "aired",
      multiSeason,
    ),
    { season: 2, episode: 23, episodeEnd: null },
  )
  assert.deepEqual(
    resolveEpisodeOrderNumbers(
      "Anime/Anime - 047-048.mkv",
      "main",
      null,
      multiSeason,
    ),
    { season: 2, episode: 23, episodeEnd: 24 },
  )

  // Absolute order keeps season 1 episode 47, even if inside a Season 2 folder.
  assert.deepEqual(
    resolveEpisodeOrderNumbers(
      "Anime/Anime - 047.mkv",
      "main",
      "absolute",
      absoluteList,
    ),
    { season: 1, episode: 47, episodeEnd: null },
  )
  assert.deepEqual(
    resolveEpisodeOrderNumbers(
      "Anime/Season 2/047.mkv",
      "main",
      "absolute",
      absoluteList,
    ),
    { season: 1, episode: 47, episodeEnd: null },
  )
})

test("TVDB and TMDB absolute episode helpers renumber regular episodes while preserving specials", () => {
  assert.equal(tvdbSeasonType(null), "default")
  assert.equal(tvdbSeasonType("aired"), "default")
  assert.equal(tvdbSeasonType("dvd"), "dvd")
  assert.equal(tvdbSeasonType("absolute"), "absolute")

  const tvdb = normalizeAbsoluteEpisodes([
    { name: "OVA", seasonNumber: 0, number: 1, absoluteNumber: null },
    { name: "Ep 1", seasonNumber: 1, number: 1, absoluteNumber: 1 },
    { name: "Ep 2", seasonNumber: 2, number: 1, absoluteNumber: 2 },
    { name: "Ep 3", seasonNumber: 2, number: 2, absoluteNumber: null },
  ])
  assert.deepEqual(
    tvdb.map((ep) => ({
      name: ep.name,
      season: ep.seasonNumber,
      number: ep.number,
    })),
    [
      { name: "OVA", season: 0, number: 1 },
      { name: "Ep 1", season: 1, number: 1 },
      { name: "Ep 2", season: 1, number: 2 },
      { name: "Ep 3", season: 1, number: 3 },
    ],
  )

  const tmdb = toAbsoluteEpisodeDetails([
    {
      season: 0,
      episode: 1,
      name: "OVA",
      overview: null,
      airDate: null,
      runtimeMinutes: null,
      rating: null,
      still: null,
    },
    {
      season: 1,
      episode: 1,
      name: "Ep 1",
      overview: null,
      airDate: null,
      runtimeMinutes: null,
      rating: null,
      still: null,
    },
    {
      season: 2,
      episode: 1,
      name: "Ep 2",
      overview: null,
      airDate: null,
      runtimeMinutes: null,
      rating: null,
      still: null,
    },
  ])
  assert.deepEqual(
    tmdb.map((ep) => ({
      name: ep.name,
      season: ep.season,
      episode: ep.episode,
    })),
    [
      { name: "OVA", season: 0, episode: 1 },
      { name: "Ep 1", season: 1, episode: 1 },
      { name: "Ep 2", season: 1, episode: 2 },
    ],
  )
})
