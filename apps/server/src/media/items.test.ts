import assert from "node:assert/strict"
import test from "node:test"

import type { MediaItemRole } from "@matinee/contracts"
import type { MediaItemRow, TitleRow } from "@matinee/db"

import { itemLabel } from "./title"

// The module prepares its queries on import; these tests never connect.
process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const {
  downloadEpisodes,
  episodeNeighbours,
  playedFiles,
  toItem,
  watchedEpisodes,
} = await import("./items")

const at = new Date("2024-01-01T00:00:00Z")

function file(
  id: string,
  relativePath: string,
  season: number | null,
  episode: number | null,
  role: MediaItemRole = "main",
  edition: string | null = null,
  extra?: {
    episodeEnd?: number | null
    part?: number | null
    linkLocked?: boolean
  },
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
    edition,
    seasonNumber: season,
    episodeNumber: episode,
    episodeEndNumber: extra?.episodeEnd ?? null,
    partNumber: extra?.part ?? null,
    linkLocked: extra?.linkLocked ?? false,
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

function titleRow(
  id: string,
  kind: "movie" | "show",
  name: string,
  year: number | null = 1982,
): TitleRow {
  return {
    id,
    libraryId: "library",
    kind,
    path: name,
    name,
    sortName: name.toLowerCase(),
    originalName: null,
    originalLanguage: null,
    year,
    overview: null,
    tagline: null,
    posterId: null,
    backdropId: null,
    logoId: null,
    genres: [],
    rating: null,
    contentRating: null,
    contentRatings: {},
    releaseDate: null,
    status: null,
    episodeOrder: null,
    runtimeMinutes: null,
    studios: [],
    tags: [],
    trailers: [],
    provider: null,
    providerId: null,
    externalIds: {},
    lockedFields: [],
    refreshedAt: null,
    addedAt: at,
    createdAt: at,
  }
}

test("toItem exposes role and edition and incorporates edition into itemLabel", () => {
  const movieTitle = titleRow("movie", "movie", "Blade Runner", 1982)
  const details = {
    progress: new Map(),
    favorites: new Set<string>(),
    titles: new Map([[movieTitle.id, movieTitle]]),
    episodes: new Map(),
    art: new Map(),
    states: new Map(),
  }
  const directorsCut = toItem(
    {
      ...file(
        "dc",
        "Blade Runner (1982)/Blade Runner (1982) {edition-Director's Cut}.mkv",
        null,
        null,
        "main",
        "Director's Cut",
      ),
      titleId: movieTitle.id,
      title: "Blade Runner (1982)",
    },
    details,
  )
  assert.equal(directorsCut.role, "main")
  assert.equal(directorsCut.edition, "Director's Cut")
  assert.equal(directorsCut.label.title, "Blade Runner · Director's Cut")

  const theatrical = toItem(
    {
      ...file(
        "th",
        "Blade Runner (1982)/Blade Runner (1982).mkv",
        null,
        null,
        "main",
        null,
      ),
      titleId: movieTitle.id,
      title: "Blade Runner (1982)",
    },
    details,
  )
  assert.equal(theatrical.role, "main")
  assert.equal(theatrical.edition, null)
  assert.equal(theatrical.label.title, "Blade Runner")
})

test("movie and show extras keep their own file title instead of the title name", () => {
  const movieTitle = titleRow("movie", "movie", "Blade Runner", 1982)
  const showTitle = titleRow("show", "show", "Severance", 2022)
  const details = {
    progress: new Map(),
    favorites: new Set<string>(),
    titles: new Map([
      [movieTitle.id, movieTitle],
      [showTitle.id, showTitle],
    ]),
    episodes: new Map(),
    art: new Map(),
    states: new Map(),
  }
  const featurette = toItem(
    {
      ...file(
        "feat",
        "Blade Runner (1982)/Featurettes/Dangerous Days.mkv",
        null,
        null,
        "featurette",
      ),
      titleId: movieTitle.id,
      title: "Dangerous Days",
    },
    details,
  )
  assert.equal(featurette.role, "featurette")
  assert.equal(featurette.label.title, "Dangerous Days")
  assert.equal(featurette.label.showName, "Blade Runner")
  assert.equal(featurette.label.code, null)

  const bts = toItem(
    {
      ...file(
        "bts",
        "Severance/Behind the Scenes/Making the Severed Floor.mkv",
        null,
        null,
        "behind_the_scenes",
      ),
      titleId: showTitle.id,
      title: "Making the Severed Floor",
    },
    details,
  )
  assert.equal(bts.role, "behind_the_scenes")
  assert.equal(bts.label.title, "Making the Severed Floor")
  assert.equal(bts.label.showName, "Severance")
})

test("itemLabel strips inline edition tags from episode names and appends edition once", () => {
  const label = itemLabel({
    relativePath:
      "Show (2024)/Season 1/Show - S01E01 - Pilot {edition-Extended}.mkv",
    fileTitle: "Show S01E01",
    role: "main",
    edition: "Extended",
    seasonNumber: 1,
    episodeNumber: 1,
    episodeEndNumber: null,
    episode: null,
    title: {
      id: "show",
      libraryId: "library",
      kind: "show",
      name: "Show",
      year: 2024,
      overview: null,
      images: { poster: null, backdrop: null, logo: null },
      genres: [],
      rating: null,
      contentRating: null,
      runtimeMinutes: null,
      originalLanguage: null,
      favorite: false,
      watched: false,
    },
  })
  assert.equal(label.title, "Pilot · Extended")
  assert.equal(label.code, "S01E01")
})

test("multi-part episode files step sequentially instead of collapsing as versions", () => {
  const p1 = file(
    "p1",
    "Show/Season 1/S01E01 - Part 1.mkv",
    1,
    1,
    "main",
    null,
    {
      part: 1,
    },
  )
  const p2 = file(
    "p2",
    "Show/Season 1/S01E01 - Part 2.mkv",
    1,
    1,
    "main",
    null,
    {
      part: 2,
    },
  )
  const e2 = file("e2", "Show/Season 1/S01E02.mkv", 1, 2)
  const list = [p1, p2, e2]
  assert.deepEqual(neighbours(p1, shows, list), {
    previous: undefined,
    next: "p2",
  })
  assert.deepEqual(neighbours(p2, shows, list), {
    previous: "p1",
    next: "e2",
  })
})

test("toItem exposes episodeEndNumber, partNumber, linkLocked and formats multi-episode codes", () => {
  const showTitle = titleRow("show", "show", "Lost", 2004)
  const details = {
    progress: new Map(),
    favorites: new Set<string>(),
    titles: new Map([[showTitle.id, showTitle]]),
    episodes: new Map(),
    art: new Map(),
    states: new Map(),
  }
  const doubleEp = toItem(
    {
      ...file(
        "dbl",
        "Lost/Season 1/Lost - S01E01-E02 - Pilot.mkv",
        1,
        1,
        "main",
        null,
        {
          episodeEnd: 2,
          part: 1,
          linkLocked: true,
        },
      ),
      titleId: showTitle.id,
      title: "Pilot",
    },
    details,
  )
  assert.equal(doubleEp.episodeNumber, 1)
  assert.equal(doubleEp.episodeEndNumber, 2)
  assert.equal(doubleEp.partNumber, 1)
  assert.equal(doubleEp.linkLocked, true)
  assert.equal(doubleEp.label.code, "S01E01-E02")
  assert.equal(doubleEp.label.shortCode, "E01-E02")
})

test("downloads take one file per episode and drop extras", () => {
  assert.deepEqual(ids(downloadEpisodes(files)), ["s0e1", "e1hd", "e2hd", "e3"])
})

test("downloads keep to the folder of the version picked before", () => {
  const hd = (id: string, n: number) =>
    file(id, `Show/1080p/S01E0${n}.mkv`, 1, n)
  const uhd = (id: string, n: number) =>
    file(id, `Show/2160p/S01E0${n}.mkv`, 1, n)
  // Only the 2160p folder has the first episode; the 1080p versions of the
  // rest come first, but the pick stays in 2160p.
  const list = [
    uhd("u1", 1),
    hd("h2", 2),
    uhd("u2", 2),
    hd("h3", 3),
    uhd("u3", 3),
  ]
  assert.deepEqual(ids(downloadEpisodes(list)), ["u1", "u2", "u3"])
  // With nothing picked before, the first version goes.
  assert.deepEqual(ids(downloadEpisodes([hd("h1", 1), uhd("u1", 1)])), ["h1"])
})

test("downloads keep every stacked part of an episode", () => {
  const p1 = file(
    "p1",
    "Show/Season 1/S01E01 - Part 1.mkv",
    1,
    1,
    "main",
    null,
    {
      part: 1,
    },
  )
  const p2 = file(
    "p2",
    "Show/Season 1/S01E01 - Part 2.mkv",
    1,
    1,
    "main",
    null,
    {
      part: 2,
    },
  )
  const e2 = file("e2", "Show/Season 1/S01E02.mkv", 1, 2)
  assert.deepEqual(ids(downloadEpisodes([p1, p2, e2])), ["p1", "p2", "e2"])
})

test("an episode is watched when any version of it is, and extras never count", () => {
  const watched = watchedEpisodes(files, new Set(["e1uhd", "extra"]))
  assert.deepEqual([...watched], ["1x1"])
})
