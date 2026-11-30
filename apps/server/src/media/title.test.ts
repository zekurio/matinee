import assert from "node:assert/strict"
import test from "node:test"

import {
  episodeNumbers,
  itemLabel,
  mapAbsoluteEpisode,
  parsePartNumber,
  stripPartSuffix,
  titleFromFilename,
} from "./title"

test("episodeNumbers parses multi-episode ranges across common patterns", () => {
  assert.deepEqual(episodeNumbers("Show/Season 1/Show - S01E01-E02.mkv"), {
    season: 1,
    episode: 1,
    episodeEnd: 2,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Show/Season 1/Show.S01E01E02.mkv"), {
    season: 1,
    episode: 1,
    episodeEnd: 2,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Show/Season 1/Show S01E01-03.mkv"), {
    season: 1,
    episode: 1,
    episodeEnd: 3,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Show/Season 1/Show S01E01-S01E02.mkv"), {
    season: 1,
    episode: 1,
    episodeEnd: 2,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Show/Season 2/Show 2x04-05.mkv"), {
    season: 2,
    episode: 4,
    episodeEnd: 5,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Show/Season 2/Show 2x04-x06.mkv"), {
    season: 2,
    episode: 4,
    episodeEnd: 6,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Show/Season 3/E07-E08 - Finale.mkv"), {
    season: 3,
    episode: 7,
    episodeEnd: 8,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Anime/Anime - 047-048 [1080p].mkv"), {
    season: 1,
    episode: 47,
    episodeEnd: 48,
    absolute: true,
  })
  assert.deepEqual(episodeNumbers("Anime/01-02 Pilot.mkv"), {
    season: 1,
    episode: 1,
    episodeEnd: 2,
    absolute: true,
  })
})

test("episodeNumbers enforces multi-episode sanity limits and rejects false positives", () => {
  // Span of 10 is accepted (1..11), span of 11 is rejected (1..12).
  assert.equal(episodeNumbers("Show/S01E01-E11.mkv")?.episodeEnd, 11)
  assert.equal(episodeNumbers("Show/S01E01-E12.mkv")?.episodeEnd, null)
  // Inverted or equal ranges keep only the starting episode.
  assert.equal(episodeNumbers("Show/S01E05-E03.mkv")?.episodeEnd, null)
  assert.equal(episodeNumbers("Show/S01E02-E02.mkv")?.episodeEnd, null)
  // Cross-season ranges and resolution suffixes are not treated as end episodes.
  assert.equal(episodeNumbers("Show/S01E01-S02E01.mkv")?.episodeEnd, null)
  assert.equal(episodeNumbers("Show/S01E01-1080p.mkv")?.episodeEnd, null)
})

test("episodeNumbers recognizes absolute anime files, ordinal seasons, and OVAs", () => {
  assert.deepEqual(
    episodeNumbers("One Piece/[Subs] One Piece - 047 [1080p].mkv"),
    {
      season: 1,
      episode: 47,
      episodeEnd: null,
      absolute: true,
    },
  )
  assert.deepEqual(episodeNumbers("Mob Psycho/2nd Season/05.mkv"), {
    season: 2,
    episode: 5,
    episodeEnd: null,
    absolute: false,
  })
  assert.deepEqual(episodeNumbers("Mob Psycho/OVAs/02 - Excursion.mkv"), {
    season: 0,
    episode: 2,
    episodeEnd: null,
    absolute: false,
  })
})

test("parsePartNumber and stripPartSuffix detect stacked multi-part files safely", () => {
  assert.equal(parsePartNumber("Lord of the Rings (2001) - CD1"), 1)
  assert.equal(parsePartNumber("Lord of the Rings (2001).cd2"), 2)
  assert.equal(parsePartNumber("Movie (2010) - Part 1"), 1)
  assert.equal(parsePartNumber("Movie (2010) - pt2"), 2)
  assert.equal(parsePartNumber("Movie (2010) - Disc 1"), 1)
  assert.equal(parsePartNumber("Movie (2010) - Disk 3"), 3)
  assert.equal(parsePartNumber("Movie (2010) - DVD2"), 2)
  assert.equal(parsePartNumber("Movie (2010) - Part A"), 1)
  assert.equal(parsePartNumber("Movie (2010) - part d"), 4)
  assert.equal(parsePartNumber("Movie (2010) - Part 2 [1080p]"), 2)
  assert.equal(parsePartNumber("CD1"), 1)
  assert.deepEqual(stripPartSuffix("Movie (2010) - CD1"), {
    base: "Movie (2010)",
    part: 1,
  })

  // Negative cases: real titles and invalid part numbers.
  assert.equal(parsePartNumber("The Godfather Part 2 (1974)"), null)
  assert.equal(parsePartNumber("Dune Part Two (2024)"), null)
  assert.equal(parsePartNumber("Concept 1"), null)
  assert.equal(parsePartNumber("Movie - CD0"), null)
  assert.equal(parsePartNumber("Movie - Part 100"), null)
})

test("titleFromFilename and itemLabel format multi-episode and multi-part files", () => {
  assert.equal(
    titleFromFilename("Show - S01E01-E02 - The Beginning.mkv"),
    "Show S01E01-E02",
  )
  assert.equal(titleFromFilename("Movie (2001) - CD1.mkv"), "Movie (2001)")
  const label = itemLabel({
    relativePath: "Show/Season 1/Show - S01E01-E02 - The Beginning.mkv",
    fileTitle: "Show S01E01-E02",
    role: "main",
    edition: null,
    seasonNumber: 1,
    episodeNumber: 1,
    episodeEndNumber: 2,
    episode: null,
    title: null,
  })
  assert.equal(label.title, "The Beginning")
  assert.equal(label.code, "S01E01-E02")
  assert.equal(label.shortCode, "E01-E02")
})

test("mapAbsoluteEpisode maps absolute numbers across multi-season lists and skips specials", () => {
  const episodes = [
    { season: 0, episode: 1 },
    { season: 1, episode: 1 },
    { season: 1, episode: 2 },
    { season: 2, episode: 1 },
    { season: 2, episode: 2 },
  ]
  assert.deepEqual(mapAbsoluteEpisode(1, episodes), { season: 1, episode: 1 })
  assert.deepEqual(mapAbsoluteEpisode(3, episodes), { season: 2, episode: 1 })
  assert.deepEqual(mapAbsoluteEpisode(4, episodes), { season: 2, episode: 2 })
  assert.equal(mapAbsoluteEpisode(5, episodes), null)
  assert.equal(mapAbsoluteEpisode(0, episodes), null)
})
