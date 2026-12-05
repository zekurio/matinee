/*
 * The reads behind an admin's screens, run against a real database.
 *
 * A query Postgres refuses still typechecks. It fails only when it runs,
 * as a 500 or as the error event of a live stream, and then the screen
 * that asked stays on its skeleton. So this asks, over the REST API with
 * a session as a browser has one, and expects an answer.
 */
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, test } from "node:test"

import { contract, OPENAPI_PATH } from "@matinee/contracts"
import {
  collection,
  collectionItem,
  credit,
  episode,
  favorite,
  library,
  libraryFolder,
  mediaItem,
  person,
  playbackSession,
  request,
  requestFollower,
  requestSeason,
  season,
  title,
  watchProgress,
} from "@matinee/db"
import { traverseContractProcedures } from "@orpc/server"

import { scratchDatabase } from "../test/database"

// The answers must not depend on the ffmpeg of the machine running the
// test, and finding out what one can encode takes seconds. With none to
// run, the server reports that it can't transcode, which is an answer.
process.env.MATINEE_FFMPEG_PATH = "no-ffmpeg-in-tests"
process.env.MATINEE_FFPROBE_PATH = "no-ffprobe-in-tests"

const scratch = await scratchDatabase()
after(scratch.drop)
const { db } = await import("../db")
const { createApp } = await import("../app")
const { primaryProfileOf } = await import("../auth/profiles")
const { createSession, SESSION_COOKIE } = await import("../auth/session")
const { insertUser } = await import("../auth/users")

/** How long a live stream has to send its first event. */
const FIRST_EVENT_MS = 5000

/**
 * Reads that ask the machine and not the database, which differs from
 * one machine to the next: ffmpeg's encoders, the disks, the log files.
 */
const HOST_READS = ["system.", "admin.transcoding.", "admin.ops."]

const ids = {
  movies: randomUUID(),
  shows: randomUUID(),
  movie: randomUUID(),
  show: randomUUID(),
  movieFile: randomUUID(),
  episodeFile: randomUUID(),
  collection: randomUUID(),
}

/**
 * A film that was watched, a show half watched, a person credited, a
 * collection, a favorite, and a request of each kind waiting for its
 * release: enough that no read stops early for want of rows.
 */
async function seed(): Promise<{ token: string }> {
  const admin = await db.transaction((tx) =>
    insertUser(tx, { username: "admin", role: "admin" }),
  )
  const profile = await primaryProfileOf(admin.id)
  await db.insert(library).values([
    { id: ids.movies, name: "Movies", kind: "movies" },
    { id: ids.shows, name: "Shows", kind: "shows" },
  ])
  const movieFolder = randomUUID()
  const showFolder = randomUUID()
  await db.insert(libraryFolder).values([
    { id: movieFolder, libraryId: ids.movies, path: "/media/movies" },
    { id: showFolder, libraryId: ids.shows, path: "/media/shows" },
  ])
  await db.insert(title).values([
    {
      id: ids.movie,
      libraryId: ids.movies,
      kind: "movie",
      path: "Heat (1995)",
      name: "Heat",
      sortName: "heat",
      year: 1995,
      rating: 8.3,
      runtimeMinutes: 170,
      contentRating: "R",
      contentRatings: { US: "R" },
      releaseDate: "1995-12-15",
      originalLanguage: "en",
      genres: ["Crime"],
      studios: ["Regency"],
      tags: ["heist"],
      provider: "tmdb",
      providerId: "949",
    },
    {
      id: ids.show,
      libraryId: ids.shows,
      kind: "show",
      path: "Dark",
      name: "Dark",
      sortName: "dark",
      year: 2017,
      contentRating: "TV-MA",
      originalLanguage: "de",
      genres: ["Mystery"],
      provider: "tmdb",
      providerId: "70523",
    },
  ])
  await db.insert(season).values({ titleId: ids.show, number: 1 })
  await db.insert(episode).values([
    { titleId: ids.show, seasonNumber: 1, episodeNumber: 1 },
    { titleId: ids.show, seasonNumber: 1, episodeNumber: 2 },
  ])
  const file = {
    container: "mkv",
    sizeBytes: 1000,
    modifiedAt: new Date(0),
    durationSeconds: 3600,
  }
  await db.insert(mediaItem).values([
    {
      ...file,
      id: ids.movieFile,
      libraryId: ids.movies,
      folderId: movieFolder,
      path: "/media/movies/Heat (1995)/Heat.mkv",
      relativePath: "Heat (1995)/Heat.mkv",
      name: "Heat",
      titleId: ids.movie,
    },
    ...[1, 2].map((number) => ({
      ...file,
      id: number === 1 ? ids.episodeFile : randomUUID(),
      libraryId: ids.shows,
      folderId: showFolder,
      path: `/media/shows/Dark/S01E0${number}.mkv`,
      relativePath: `Dark/S01E0${number}.mkv`,
      name: `S01E0${number}`,
      titleId: ids.show,
      seasonNumber: 1,
      episodeNumber: number,
    })),
  ])
  const actor = randomUUID()
  await db.insert(person).values({ id: actor, name: "Al Pacino" })
  await db
    .insert(credit)
    .values({ titleId: ids.movie, position: 0, personId: actor, kind: "actor" })
  await db.insert(watchProgress).values([
    {
      profileId: profile.id,
      mediaItemId: ids.movieFile,
      positionSeconds: 3500,
      completed: true,
    },
    {
      profileId: profile.id,
      mediaItemId: ids.episodeFile,
      positionSeconds: 600,
    },
  ])
  await db.insert(playbackSession).values({
    id: randomUUID(),
    userId: admin.id,
    profileId: profile.id,
    mediaItemId: ids.movieFile,
    titleId: ids.movie,
    watchedSeconds: 3500,
    completed: true,
  })
  const film = randomUUID()
  const series = randomUUID()
  await db.insert(request).values([
    {
      id: film,
      libraryId: ids.movies,
      kind: "movie",
      provider: "tmdb",
      providerId: "1",
      name: "A film not out yet",
      status: "approved",
      releaseDate: "2999-01-01",
    },
    {
      id: series,
      libraryId: ids.shows,
      kind: "show",
      provider: "tmdb",
      providerId: "2",
      name: "A show not aired yet",
      status: "approved",
    },
  ])
  await db
    .insert(requestSeason)
    .values({ requestId: series, number: 1, releaseDate: "2999-01-01" })
  await db.insert(requestFollower).values(
    [film, series].map((requestId) => ({
      requestId,
      userId: admin.id,
      profileId: profile.id,
    })),
  )
  await db
    .insert(collection)
    .values({ id: ids.collection, name: "Heists", sortName: "heists" })
  await db
    .insert(collectionItem)
    .values({ collectionId: ids.collection, titleId: ids.movie })
  await db
    .insert(favorite)
    .values({ profileId: profile.id, titleId: ids.movie })
  return { token: await createSession(admin.id) }
}

const { token } = await seed()
const app = createApp()

type Answer = { status: number; body: string }

/** A live stream's events up to its first one, past the comment that opens it. */
async function firstEvent(response: Response): Promise<string> {
  const reader = response.body?.getReader()
  assert.ok(reader)
  const decoder = new TextDecoder()
  const deadline = AbortSignal.timeout(FIRST_EVENT_MS)
  const late = new Promise<never>((_, reject) => {
    deadline.addEventListener("abort", () =>
      reject(new Error("The stream sent no event.")),
    )
  })
  let text = ""
  try {
    while (!/^event:.*\n(?:.*\n)*\n/m.test(text)) {
      const chunk = await Promise.race([reader.read(), late])
      if (chunk.done) break
      text += decoder.decode(chunk.value, { stream: true })
    }
  } finally {
    await reader.cancel()
  }
  return text
}

/** Ask as the admin's browser would. A POST sends the empty filter, `{}`. */
async function read(method: "GET" | "POST", path: string): Promise<Answer> {
  const closed = new AbortController()
  const response = await app.request(`${OPENAPI_PATH}${path}`, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=${token}`,
      "content-type": "application/json",
    },
    body: method === "POST" ? "{}" : undefined,
    signal: closed.signal,
  })
  const live = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
  try {
    const body = live ? await firstEvent(response) : await response.text()
    // A stream has answered 200 before its first query runs, so its
    // failure arrives as an event.
    const failed = live && /^event: error$/m.test(body)
    return { status: failed ? 500 : response.status, body }
  } finally {
    closed.abort()
  }
}

test("no read that takes no input fails", async () => {
  const reads: { name: string; path: string }[] = []
  traverseContractProcedures(
    { router: contract, path: [] },
    ({ contract: procedure, path }) => {
      const route = procedure["~orpc"].route
      const name = path.join(".")
      if (route.method !== "GET" || !route.path || route.path.includes("{"))
        return
      if (HOST_READS.some((prefix) => name.startsWith(prefix))) return
      reads.push({ name, path: route.path })
    },
  )
  // The walk found the API, and not an empty contract.
  assert.ok(reads.length > 30, `${reads.length} reads`)
  const failures: string[] = []
  for (const { name, path } of reads) {
    // One that needs a query string answers 400, which is an answer.
    const answer = await read("GET", path)
    if (answer.status >= 500) failures.push(`${name}: ${answer.body}`)
  }
  assert.deepEqual(failures, [])
})

test("the reads behind each screen answer", async () => {
  const screens: [name: string, method: "GET" | "POST", path: string][] = [
    ["libraries.get", "GET", `/libraries/${ids.movies}`],
    ["media.list", "GET", `/libraries/${ids.movies}/media`],
    ["media.shelf", "GET", `/libraries/${ids.shows}/shelf`],
    ["titles.browse", "POST", "/titles/browse"],
    ["titles.get of a film", "GET", `/titles/${ids.movie}`],
    ["titles.get of a show", "GET", `/titles/${ids.show}`],
    ["titles.items", "POST", `/titles/${ids.show}/items`],
    ["titles.images", "GET", `/titles/${ids.movie}/images`],
    ["media.get", "GET", `/media/${ids.movieFile}`],
    ["media.subtitles", "GET", `/media/${ids.movieFile}/subtitles`],
    ["media.audio", "GET", `/media/${ids.movieFile}/audio`],
    ["playback.getSegments", "GET", `/media/${ids.episodeFile}/segments`],
    ["people.get", "GET", "/people/Al%20Pacino"],
    ["search.query", "GET", "/search?query=heat"],
    ["collections.get", "GET", `/collections/${ids.collection}`],
    ["profiles.get", "GET", "/profiles/admin"],
    ["profiles.stats", "GET", "/profiles/admin/stats"],
    ["profiles.recent", "GET", "/profiles/admin/recent"],
    ["profiles.favorites", "GET", "/profiles/admin/favorites"],
    ["requests.mine", "POST", "/requests/mine"],
    ["requests.mineLive", "POST", "/requests/mine/live"],
    ["admin.requests.queue", "POST", "/admin/requests"],
    ["admin.requests.live", "POST", "/admin/requests/live"],
  ]
  for (const [name, method, path] of screens) {
    const answer = await read(method, path)
    assert.equal(answer.status, 200, `${name}: ${answer.body}`)
  }
})
