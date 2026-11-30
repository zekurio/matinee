import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  isoDay,
  isReleaseAhead,
  isWaitingForRelease,
  radarrRelease,
  sonarrRelease,
} from "./release"

const NOW = Date.parse("2026-11-29T12:00:00Z")

describe("release date helpers", () => {
  test("isoDay extracts YYYY-MM-DD from dates and timestamps", () => {
    assert.equal(isoDay("2026-12-25"), "2026-12-25")
    assert.equal(isoDay("2026-12-25T20:00:00Z"), "2026-12-25")
    assert.equal(isoDay("not-a-date"), null)
    assert.equal(isoDay(""), null)
    assert.equal(isoDay(null), null)
    assert.equal(isoDay(undefined), null)
  })

  test("isReleaseAhead checks strictly after today UTC", () => {
    assert.equal(isReleaseAhead("2026-11-30", NOW), true)
    assert.equal(isReleaseAhead("2026-11-29", NOW), false)
    assert.equal(isReleaseAhead("2026-11-28", NOW), false)
    assert.equal(isReleaseAhead(null, NOW), false)
  })

  test("isWaitingForRelease honors either flag or future release date", () => {
    assert.equal(
      isWaitingForRelease({ waitingForRelease: true, releaseDate: null }, NOW),
      true,
    )
    assert.equal(
      isWaitingForRelease(
        { waitingForRelease: false, releaseDate: "2026-12-25" },
        NOW,
      ),
      true,
    )
    assert.equal(
      isWaitingForRelease(
        { waitingForRelease: false, releaseDate: "2026-11-29" },
        NOW,
      ),
      false,
    )
    assert.equal(
      isWaitingForRelease({ waitingForRelease: false, releaseDate: null }, NOW),
      false,
    )
  })
})

describe("radarrRelease", () => {
  test("stops waiting when available, on disk, or downloading", () => {
    assert.deepEqual(
      radarrRelease(
        { isAvailable: true, digitalRelease: "2026-12-25T00:00:00Z" },
        0,
        NOW,
      ),
      { waitingForRelease: false, releaseDate: null },
    )
    assert.deepEqual(
      radarrRelease(
        {
          isAvailable: false,
          hasFile: true,
          digitalRelease: "2026-12-25T00:00:00Z",
        },
        0,
        NOW,
      ),
      { waitingForRelease: false, releaseDate: null },
    )
    assert.deepEqual(
      radarrRelease(
        { isAvailable: false, digitalRelease: "2026-12-25T00:00:00Z" },
        1,
        NOW,
      ),
      { waitingForRelease: false, releaseDate: null },
    )
  })

  test("prefers earliest future digital or physical release over cinema date", () => {
    assert.deepEqual(
      radarrRelease(
        {
          isAvailable: false,
          inCinemas: "2026-12-05T00:00:00Z",
          digitalRelease: "2027-02-10T00:00:00Z",
          physicalRelease: "2027-01-15T00:00:00Z",
        },
        0,
        NOW,
      ),
      { waitingForRelease: true, releaseDate: "2027-01-15" },
    )
  })

  test("falls back to future cinema date or TBA when home dates are absent", () => {
    assert.deepEqual(
      radarrRelease(
        { isAvailable: false, inCinemas: "2026-12-20T00:00:00Z" },
        0,
        NOW,
      ),
      { waitingForRelease: true, releaseDate: "2026-12-20" },
    )
    assert.deepEqual(radarrRelease({ isAvailable: false }, 0, NOW), {
      waitingForRelease: true,
      releaseDate: null,
    })
  })
})

describe("sonarrRelease", () => {
  test("waits with earliest air date when all missing episodes are in the future", () => {
    assert.deepEqual(
      sonarrRelease(
        {
          seasonNumber: 1,
          missingEpisodes: [
            { airDateUtc: "2027-01-01T02:00:00Z" },
            { airDateUtc: "2026-12-25T02:00:00Z" },
          ],
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: true, releaseDate: "2026-12-25" },
    )
  })

  test("waits when missing episodes have no airDateUtc yet (TBA)", () => {
    // Pins the bug where TBA episodes were treated as already aired and
    // left the request stuck in Processing instead of Upcoming.
    assert.deepEqual(
      sonarrRelease(
        {
          seasonNumber: 1,
          missingEpisodes: [{ airDateUtc: null }, {}],
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: true, releaseDate: null },
    )
    assert.deepEqual(
      sonarrRelease(
        {
          seasonNumber: 1,
          firstAired: "2026-12-25T00:00:00Z",
          missingEpisodes: [{ airDateUtc: null }],
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: true, releaseDate: "2026-12-25" },
    )
  })

  test("does not wait when any missing episode has already aired", () => {
    assert.deepEqual(
      sonarrRelease(
        {
          seasonNumber: 2,
          missingEpisodes: [
            { airDateUtc: "2026-11-20T00:00:00Z" },
            { airDateUtc: "2026-12-25T00:00:00Z" },
          ],
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: false, releaseDate: null },
    )
  })

  test("waits for an announced season with zero episodes listed in Sonarr yet", () => {
    // Pins the bug where an upcoming season with empty missingEpisodes was
    // left in Processing with no files and no aired episodes.
    assert.deepEqual(
      sonarrRelease(
        {
          status: "upcoming",
          firstAired: "2026-12-25",
          seasonNumber: 1,
          stats: { episodeFileCount: 0, episodeCount: 0, totalEpisodeCount: 0 },
          missingEpisodes: [],
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: true, releaseDate: "2026-12-25" },
    )
  })

  test("stops waiting as soon as a file or active download exists", () => {
    assert.deepEqual(
      sonarrRelease(
        {
          status: "upcoming",
          seasonNumber: 1,
          missingEpisodes: [{ airDateUtc: "2026-12-25T02:00:00Z" }],
          activeDownloads: 1,
        },
        NOW,
      ),
      { waitingForRelease: false, releaseDate: null },
    )
    assert.deepEqual(
      sonarrRelease(
        {
          status: "upcoming",
          seasonNumber: 1,
          stats: { episodeFileCount: 1, episodeCount: 0, totalEpisodeCount: 8 },
          missingEpisodes: [],
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: false, releaseDate: null },
    )
  })

  test("evaluates summary-only stats for tracked show sync", () => {
    assert.deepEqual(
      sonarrRelease(
        {
          status: "upcoming",
          seasonNumber: 2,
          stats: {
            nextAiring: "2027-03-01T00:00:00Z",
            episodeFileCount: 0,
            episodeCount: 0,
            totalEpisodeCount: 10,
          },
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: true, releaseDate: "2027-03-01" },
    )
    assert.deepEqual(
      sonarrRelease(
        {
          status: "continuing",
          seasonNumber: 2,
          stats: {
            nextAiring: "2026-12-05T00:00:00Z",
            episodeFileCount: 0,
            episodeCount: 4,
            totalEpisodeCount: 10,
          },
          activeDownloads: 0,
        },
        NOW,
      ),
      { waitingForRelease: false, releaseDate: null },
    )
  })
})
