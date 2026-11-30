import assert from "node:assert/strict"
import test from "node:test"

import type {
  ExistingSessionKey,
  ExportedHistoryRow,
  LibraryMatchItem,
  LibraryMatchTitle,
} from "./portability"

// portability imports db.ts -> env.ts, which validates DATABASE_URL on load.
process.env.DATABASE_URL ??= "postgres://matinee@localhost/matinee"

const {
  dedupeImportEntries,
  matchImportEntries,
  normalizeTitleName,
  parseHistoryImport,
  serializeHistoryCsv,
  serializeHistoryJson,
} = await import("./portability")

const SAMPLE_EXPORT_ROWS: ExportedHistoryRow[] = [
  {
    title: 'Dune: Part Two, "IMAX"',
    year: 2024,
    kind: "movie",
    season: null,
    episode: null,
    episodeTitle: null,
    tmdb: "693134",
    tvdb: null,
    imdb: "tt15239678",
    watchedAt: "2026-02-14T20:15:00.000Z",
    precision: "time",
    watchedSeconds: 9960,
    completed: true,
    marked: false,
    playCount: 2,
  },
  {
    title: "Severance",
    year: 2022,
    kind: "show",
    season: 1,
    episode: 2,
    episodeTitle: "Half Loop",
    tmdb: "95396",
    tvdb: "371980",
    imdb: "tt11280740",
    watchedAt: "2026-02-15",
    precision: "day",
    watchedSeconds: 3300,
    completed: true,
    marked: true,
    playCount: 1,
  },
]

test("Matinee JSON export round-trips cleanly through auto and explicit import", () => {
  const json = serializeHistoryJson(
    SAMPLE_EXPORT_ROWS,
    new Date("2026-03-01T00:00:00Z"),
  )
  const autoEntries = parseHistoryImport(json, "auto")
  const explicitEntries = parseHistoryImport(json, "matinee")

  assert.equal(autoEntries.length, 2)
  assert.equal(explicitEntries.length, 2)
  assert.equal(autoEntries[0]?.kind, "movie")
  assert.equal(autoEntries[0]?.tmdb, "693134")
  assert.equal(autoEntries[0]?.imdb, "tt15239678")
  assert.equal(autoEntries[0]?.watchedSeconds, 9960)
  assert.equal(autoEntries[0]?.precision, "time")
  assert.equal(
    autoEntries[0]?.watchedAt?.toISOString(),
    "2026-02-14T20:15:00.000Z",
  )

  assert.equal(autoEntries[1]?.kind, "show")
  assert.equal(autoEntries[1]?.season, 1)
  assert.equal(autoEntries[1]?.episode, 2)
  assert.equal(autoEntries[1]?.tvdb, "371980")
  assert.equal(autoEntries[1]?.precision, "day")
})

test("Matinee CSV export escapes quotes/commas and round-trips through import", () => {
  const csv = serializeHistoryCsv(SAMPLE_EXPORT_ROWS)
  assert.ok(csv.includes('"Dune: Part Two, ""IMAX"""'))

  const parsed = parseHistoryImport(csv, "auto")
  assert.equal(parsed.length, 2)
  assert.equal(parsed[0]?.title, 'Dune: Part Two, "IMAX"')
  assert.equal(parsed[0]?.tmdb, "693134")
  assert.equal(parsed[0]?.watchedSeconds, 9960)
  assert.equal(parsed[1]?.title, "Severance")
  assert.equal(parsed[1]?.season, 1)
  assert.equal(parsed[1]?.episode, 2)
  assert.equal(parsed[1]?.precision, "day")
})

test("Jellyfin JSON import handles played movies and episodes while skipping unplayed", () => {
  const payload = JSON.stringify({
    Items: [
      {
        Type: "Movie",
        Name: "The Matrix",
        ProductionYear: 1999,
        ProviderIds: { Tmdb: "603", Imdb: "tt0133093" },
        UserData: {
          Played: true,
          PlayCount: 2,
          LastPlayedDate: "2025-11-10T21:00:00Z",
        },
      },
      {
        Type: "Episode",
        SeriesName: "Severance",
        Name: "Good News About Hell",
        ParentIndexNumber: 1,
        IndexNumber: 1,
        ProviderIds: { Tvdb: "371980" },
        UserData: {
          Played: true,
          PlayCount: 1,
          LastPlayedDate: "2025-11-11T19:30:00Z",
        },
      },
      {
        Type: "Movie",
        Name: "Unplayed Film",
        UserData: { Played: false, PlayCount: 0 },
      },
    ],
  })

  const entries = parseHistoryImport(payload, "auto")
  assert.equal(entries.length, 2)
  assert.equal(entries[0]?.kind, "movie")
  assert.equal(entries[0]?.tmdb, "603")
  assert.equal(entries[0]?.imdb, "tt0133093")
  assert.equal(entries[0]?.watchedAt?.toISOString(), "2025-11-10T21:00:00.000Z")
  assert.equal(entries[1]?.kind, "show")
  assert.equal(entries[1]?.season, 1)
  assert.equal(entries[1]?.episode, 1)
  assert.equal(entries[1]?.tvdb, "371980")
})

test("Trakt JSON import parses history, watched movies, and watched shows", () => {
  const traktHistory = JSON.stringify([
    {
      watched_at: "2026-01-05T20:00:00.000Z",
      type: "movie",
      movie: {
        title: "Arrival",
        year: 2016,
        ids: { tmdb: 329865, imdb: "tt2543164" },
      },
    },
    {
      watched_at: "2026-01-06T21:00:00.000Z",
      type: "episode",
      show: {
        title: "Severance",
        year: 2022,
        ids: { tmdb: 95396, tvdb: 371980 },
      },
      episode: { season: 1, number: 2, title: "Half Loop" },
    },
  ])

  const parsedHistory = parseHistoryImport(traktHistory, "auto")
  assert.equal(parsedHistory.length, 2)
  assert.equal(parsedHistory[0]?.tmdb, "329865")
  assert.equal(parsedHistory[0]?.kind, "movie")
  assert.equal(parsedHistory[1]?.kind, "show")
  assert.equal(parsedHistory[1]?.season, 1)
  assert.equal(parsedHistory[1]?.episode, 2)

  const traktShows = JSON.stringify([
    {
      show: { title: "Severance", year: 2022, ids: { tmdb: 95396 } },
      seasons: [
        {
          number: 1,
          episodes: [
            {
              number: 1,
              plays: 2,
              last_watched_at: "2026-01-02T20:00:00.000Z",
            },
          ],
        },
      ],
    },
  ])
  const parsedShows = parseHistoryImport(traktShows, "trakt")
  assert.equal(parsedShows.length, 1)
  assert.equal(parsedShows[0]?.season, 1)
  assert.equal(parsedShows[0]?.episode, 1)
  assert.equal(
    parsedShows[0]?.watchedAt?.toISOString(),
    "2026-01-02T20:00:00.000Z",
  )
})

test("normalizeTitleName, matchImportEntries, and dedupeImportEntries match and skip duplicates", () => {
  assert.equal(normalizeTitleName("Amélie: Special!"), "amelie special")

  const titles: LibraryMatchTitle[] = [
    {
      id: "title-movie",
      kind: "movie",
      name: "The Matrix",
      originalName: null,
      year: 1999,
      provider: "tmdb",
      providerId: "603",
      externalIds: { imdb: "tt0133093" },
    },
    {
      id: "title-show",
      kind: "show",
      name: "Severance",
      originalName: null,
      year: 2022,
      provider: "tvdb",
      providerId: "371980",
      externalIds: { tmdb: "95396" },
    },
  ]
  const items: LibraryMatchItem[] = [
    {
      id: "item-movie",
      titleId: "title-movie",
      seasonNumber: null,
      episodeNumber: null,
      runtimeSeconds: 8160,
    },
    {
      id: "item-ep1",
      titleId: "title-show",
      seasonNumber: 1,
      episodeNumber: 1,
      runtimeSeconds: 3420,
    },
  ]

  const imported = parseHistoryImport(
    JSON.stringify([
      // Matched by IMDb ID.
      {
        watched_at: "2026-01-10T20:00:00.000Z",
        type: "movie",
        movie: { title: "Matrix", year: 1999, ids: { imdb: "tt0133093" } },
      },
      // Duplicate of the entry above within minutes.
      {
        watched_at: "2026-01-10T20:02:00.000Z",
        type: "movie",
        movie: { title: "The Matrix", year: 1999, ids: { tmdb: 603 } },
      },
      // Rewatch on a different day — MUST be kept!
      {
        watched_at: "2026-02-10T20:00:00.000Z",
        type: "movie",
        movie: { title: "The Matrix", year: 1999, ids: {} },
      },
      // Matched by title + year + season/episode.
      {
        watched_at: "2026-01-11T21:00:00.000Z",
        type: "episode",
        show: { title: "Severance", year: 2022, ids: {} },
        episode: { season: 1, number: 1 },
      },
      // Unmatched movie.
      {
        watched_at: "2026-01-12T20:00:00.000Z",
        type: "movie",
        movie: { title: "Missing Film", year: 2020, ids: { tmdb: 99999999 } },
      },
    ]),
    "trakt",
  )

  const { matched, unmatched } = matchImportEntries(imported, titles, items)
  assert.equal(matched.length, 4)
  assert.equal(unmatched.length, 1)
  assert.ok(unmatched[0]?.includes("Missing Film"))

  // Suppose Severance S01E01 was already played on 2026-01-11.
  const existing: ExistingSessionKey[] = [
    {
      mediaItemId: "item-ep1",
      at: new Date("2026-01-11T21:01:00.000Z"),
      precision: "time",
      completed: true,
    },
  ]

  const { toImport, skipped } = dedupeImportEntries(matched, existing)
  // Expect 2 Matrix plays (Jan 10 + Feb 10 rewatch) imported; 1 Matrix dupe + 1 existing Severance play skipped.
  assert.equal(toImport.length, 2)
  assert.equal(skipped, 2)
})
