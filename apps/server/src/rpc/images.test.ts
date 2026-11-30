import assert from "node:assert/strict"
import test from "node:test"

process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { filterAndRankRemoteImages } = await import("./images")
import type { TaggedImageCandidate } from "./images"

const sampleCandidates: TaggedImageCandidate[] = [
  {
    slot: "poster",
    provider: "tmdb",
    url: "https://tmdb.test/en-high.jpg",
    preview: null,
    width: 2000,
    height: 3000,
    language: "en",
    score: 8.5,
    votes: 20,
    voteAverage: 8.5,
    voteCount: 20,
  },
  {
    slot: "poster",
    provider: "tmdb",
    url: "https://tmdb.test/en-low-res.jpg",
    preview: null,
    width: 500,
    height: 750,
    language: "en",
    score: 7.2,
    votes: 10,
    voteAverage: 7.2,
    voteCount: 10,
  },
  {
    slot: "poster",
    provider: "tvdb",
    url: "https://tvdb.test/en-top.jpg",
    preview: null,
    width: 1000,
    height: 1500,
    language: "en",
    score: 100050,
    votes: 0,
    voteAverage: 100050,
    voteCount: null,
  },
  // Duplicate URL across providers should be deduplicated cleanly.
  {
    slot: "poster",
    provider: "tvdb",
    url: "https://tmdb.test/en-high.jpg",
    preview: null,
    width: 2000,
    height: 3000,
    language: "en",
    score: 100999,
    votes: 0,
    voteAverage: 100999,
    voteCount: null,
  },
  {
    slot: "poster",
    provider: "tmdb",
    url: "https://tmdb.test/textless.jpg",
    preview: null,
    width: 1400,
    height: 2100,
    language: null,
    score: 6.4,
    votes: 5,
    voteAverage: 6.4,
    voteCount: 5,
  },
  {
    slot: "poster",
    provider: "tvdb",
    url: "https://tvdb.test/ja.jpg",
    preview: null,
    width: 1200,
    height: 1800,
    language: "ja",
    score: 100010,
    votes: 0,
    voteAverage: 100010,
    voteCount: null,
  },
  {
    slot: "backdrop",
    provider: "tmdb",
    url: "https://tmdb.test/backdrop.jpg",
    preview: null,
    width: 1920,
    height: 1080,
    language: null,
    score: 9,
    votes: 30,
  },
]

test("filterAndRankRemoteImages deduplicates URLs and interleaves TMDB and TVDB fairly", () => {
  const ranked = filterAndRankRemoteImages(sampleCandidates, {
    slot: "poster",
    libraryLanguage: "en-US",
    allLanguages: false,
    primaryProvider: "tmdb",
  })

  // Japanese poster omitted when allLanguages=false; backdrop omitted by slot; duplicate dropped.
  assert.deepEqual(
    ranked.map((img) => img.url),
    [
      "https://tmdb.test/en-high.jpg",
      "https://tvdb.test/en-top.jpg",
      "https://tmdb.test/en-low-res.jpg",
      "https://tmdb.test/textless.jpg",
    ],
  )
  assert.equal(ranked[0]?.provider, "tmdb")
  assert.equal(ranked[1]?.provider, "tvdb")
})

test("filterAndRankRemoteImages supports provider, specific language, textless null, and minWidth filters", () => {
  const tvdbOnly = filterAndRankRemoteImages(sampleCandidates, {
    slot: "poster",
    libraryLanguage: "en-US",
    allLanguages: true,
    primaryProvider: "tmdb",
    provider: "tvdb",
  })
  assert.ok(tvdbOnly.every((img) => img.provider === "tvdb"))
  assert.equal(tvdbOnly.length, 3)

  const japanese = filterAndRankRemoteImages(sampleCandidates, {
    slot: "poster",
    libraryLanguage: "en-US",
    allLanguages: false,
    primaryProvider: "tmdb",
    language: "ja-JP",
  })
  assert.deepEqual(
    japanese.map((img) => img.url),
    ["https://tvdb.test/ja.jpg"],
  )

  const textless = filterAndRankRemoteImages(sampleCandidates, {
    slot: "poster",
    libraryLanguage: "en-US",
    allLanguages: false,
    primaryProvider: "tmdb",
    language: "null",
  })
  assert.deepEqual(
    textless.map((img) => img.url),
    ["https://tmdb.test/textless.jpg"],
  )

  const hdOnly = filterAndRankRemoteImages(sampleCandidates, {
    slot: "poster",
    libraryLanguage: "en-US",
    allLanguages: true,
    primaryProvider: "tmdb",
    minWidth: 1000,
  })
  assert.ok(hdOnly.every((img) => img.width !== null && img.width >= 1000))
  assert.ok(
    !hdOnly.some((img) => img.url === "https://tmdb.test/en-low-res.jpg"),
  )
})

test("filterAndRankRemoteImages puts season posters ahead of parent series posters", () => {
  const candidates: TaggedImageCandidate[] = [
    {
      slot: "poster",
      provider: "tmdb",
      url: "https://tmdb.test/season-1.jpg",
      preview: null,
      width: 1000,
      height: 1500,
      language: "en",
      score: 5,
      votes: 2,
      fromParent: false,
    },
    {
      slot: "poster",
      provider: "tmdb",
      url: "https://tmdb.test/series-main.jpg",
      preview: null,
      width: 2000,
      height: 3000,
      language: "en",
      score: 9.5,
      votes: 100,
      fromParent: true,
    },
    {
      slot: "poster",
      provider: "tmdb",
      url: "https://tmdb.test/season-1.jpg",
      preview: null,
      width: 1000,
      height: 1500,
      language: "en",
      score: 5,
      votes: 2,
      fromParent: true,
    },
  ]

  const ranked = filterAndRankRemoteImages(candidates, {
    slot: "poster",
    libraryLanguage: "en-US",
    allLanguages: false,
    primaryProvider: "tmdb",
  })

  assert.deepEqual(
    ranked.map((img) => img.url),
    ["https://tmdb.test/season-1.jpg", "https://tmdb.test/series-main.jpg"],
  )
})
