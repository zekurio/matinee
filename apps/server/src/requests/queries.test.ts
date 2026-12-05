import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, test } from "node:test"

import {
  REQUEST_STATES,
  type RequestState,
  type RequestStatus,
} from "@matinee/contracts"
import { library, request, requestSeason } from "@matinee/db"
import { asc, eq } from "drizzle-orm"

import { scratchDatabase } from "../test/database"

const scratch = await scratchDatabase()
after(scratch.drop)
const { db } = await import("../db")
const { inState, stateOf } = await import("./queries")

// Noon UTC, so the days around it are the same days on any clock.
const NOW = Date.UTC(2026, 5, 15, 12)
const YESTERDAY = "2026-06-14"
const TODAY = "2026-06-15"
const TOMORROW = "2026-06-16"

type Season = { releaseDate?: string; waiting?: boolean; arrived?: boolean }

type Case = {
  /** What sets it apart, and the request's name. */
  name: string
  state: RequestState
  kind: "movie" | "show"
  status: RequestStatus
  failed?: boolean
  releaseDate?: string
  waiting?: boolean
  arrived?: boolean
  seasons?: Season[]
}

const CASES: Case[] = [
  {
    name: "a film nobody answered",
    state: "waiting",
    kind: "movie",
    status: "asked",
  },
  {
    name: "a film with no release date",
    state: "onTheWay",
    kind: "movie",
    status: "approved",
  },
  {
    name: "a film out tomorrow",
    state: "upcoming",
    kind: "movie",
    status: "approved",
    releaseDate: TOMORROW,
  },
  {
    name: "a film out today",
    state: "onTheWay",
    kind: "movie",
    status: "approved",
    releaseDate: TODAY,
  },
  {
    name: "a film its connection still waits for, past its date",
    state: "upcoming",
    kind: "movie",
    status: "approved",
    releaseDate: YESTERDAY,
    waiting: true,
  },
  {
    name: "a film that failed to send, out tomorrow",
    state: "needsAttention",
    kind: "movie",
    status: "approved",
    failed: true,
    releaseDate: TOMORROW,
  },
  {
    name: "a film that arrived before its date",
    state: "here",
    kind: "movie",
    status: "approved",
    releaseDate: TOMORROW,
    arrived: true,
  },
  {
    name: "a declined film",
    state: "declined",
    kind: "movie",
    status: "declined",
  },
  {
    name: "a declined film that turned up anyway",
    state: "declined",
    kind: "movie",
    status: "declined",
    arrived: true,
  },
  {
    name: "a show that asked for no season",
    state: "onTheWay",
    kind: "show",
    status: "approved",
  },
  {
    name: "a show with every season here",
    state: "here",
    kind: "show",
    status: "approved",
    seasons: [{ arrived: true }, { arrived: true }],
  },
  {
    name: "a show nobody answered whose seasons are here",
    state: "here",
    kind: "show",
    status: "asked",
    seasons: [{ arrived: true }],
  },
  {
    name: "a show whose one missing season airs tomorrow",
    state: "upcoming",
    kind: "show",
    status: "approved",
    seasons: [{ arrived: true }, { releaseDate: TOMORROW }],
  },
  {
    name: "a show with one season out and one airing tomorrow",
    state: "onTheWay",
    kind: "show",
    status: "approved",
    seasons: [{}, { releaseDate: TOMORROW }],
  },
  {
    name: "a show whose season airs today",
    state: "onTheWay",
    kind: "show",
    status: "approved",
    seasons: [{ releaseDate: TODAY }],
  },
  {
    name: "a show whose season has no air date yet",
    state: "upcoming",
    kind: "show",
    status: "approved",
    seasons: [{ waiting: true }],
  },
  {
    name: "a show its connection still waits for, past its date",
    state: "upcoming",
    kind: "show",
    status: "approved",
    seasons: [{ releaseDate: YESTERDAY, waiting: true }],
  },
  {
    name: "a show that failed to send, airing tomorrow",
    state: "needsAttention",
    kind: "show",
    status: "approved",
    failed: true,
    seasons: [{ releaseDate: TOMORROW }],
  },
]

test("each request is in the one list its card's state names", async () => {
  const at = new Date(NOW)
  const libraryId = randomUUID()
  await db
    .insert(library)
    .values({ id: libraryId, name: "Requests", kind: "movies" })
  for (const [index, entry] of CASES.entries()) {
    const requestId = randomUUID()
    await db.insert(request).values({
      id: requestId,
      libraryId,
      kind: entry.kind,
      provider: "tmdb",
      providerId: String(index),
      name: entry.name,
      status: entry.status,
      declinedAt: entry.status === "declined" ? at : null,
      fulfilmentState: entry.failed ? "failed" : null,
      releaseDate: entry.releaseDate ?? null,
      waitingForRelease: entry.waiting ?? false,
      arrivedAt: entry.arrived ? at : null,
    })
    const seasons = entry.seasons ?? []
    if (seasons.length === 0) continue
    await db.insert(requestSeason).values(
      seasons.map((season, number) => ({
        requestId,
        number,
        releaseDate: season.releaseDate ?? null,
        waitingForRelease: season.waiting ?? false,
        arrivedAt: season.arrived ? at : null,
      })),
    )
  }

  // ACCESS: a test's own rows, with no viewer to filter for.
  const lists = new Map<string, RequestState[]>()
  for (const state of REQUEST_STATES) {
    const listed = await db
      .select({ name: request.name })
      .from(request)
      .where(inState(state, NOW))
    for (const { name } of listed) {
      lists.set(name, [...(lists.get(name) ?? []), state])
    }
  }
  const rows = await db.select().from(request).orderBy(asc(request.createdAt))
  assert.equal(rows.length, CASES.length)
  for (const row of rows) {
    const entry = CASES.find((candidate) => candidate.name === row.name)
    assert.ok(entry)
    const seasons = await db
      .select()
      .from(requestSeason)
      .where(eq(requestSeason.requestId, row.id))
    // The queue's SQL and the card's rule must agree, or a card sits in a
    // list under another state's heading, or in none.
    assert.deepEqual(lists.get(row.name), [entry.state], row.name)
    assert.equal(stateOf(row, seasons, NOW), entry.state, row.name)
  }
})
