import type { RemoteRef, RequestState, TitleKind } from "@matinee/contracts"
import { t } from "@matinee/contracts/schema"
import {
  fulfilmentConnection,
  library,
  profile,
  request,
  requestFollower,
  requestSeason,
  title,
  user,
} from "@matinee/db"
import { ORPCError } from "@orpc/server"
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm"

import type { Access } from "../access/policy"
import type { Viewer } from "../access/viewer"
import { inLibraries, visibleTitles } from "../access/visible"
import { avatarUrl } from "../auth/avatar-url"
import { db, type Tx } from "../db"
import {
  placeholders,
  queueArtwork,
  saveArtwork,
  toArtwork,
} from "../media/artwork"
import { availability, ExternalIds } from "./availability"
import { withCachedDetails } from "./cached-details"
import { allDestinations, followerAccess, seenByAll } from "./destinations"
import { resolveConnection } from "./fulfilment/connections"
import { isWaitingForRelease } from "./fulfilment/release"
import { sources } from "./fulfilment/sources"
import type { FulfilmentSource } from "./fulfilment/types"
import { getDiagnostics } from "./progress"
import { oneByAccount } from "./rules"

export type RequestRow = typeof request.$inferSelect

export function unavailable(): never {
  throw new ORPCError("NOT_FOUND", { message: "This request isn't available." })
}

export async function visibleRequest(
  viewer: Viewer,
  id: string,
  tx: Tx | typeof db = db,
) {
  const [row] = await tx
    .select()
    .from(request)
    .where(and(eq(request.id, id), inLibraries(viewer, request.libraryId)))
    .for("update")
  if (!row) unavailable()
  return row
}

/**
 * When a request got here, as `arrived` and `arrivalTime` have it in
 * SQL: a film when it arrived, a show when the last season it asked for
 * did. A show still missing a season, or waiting for its first new one,
 * hasn't.
 */
export function arrivedAt(
  row: RequestRow,
  seasons: readonly { arrivedAt: Date | null }[],
): Date | null {
  if (row.kind === "movie") return row.arrivedAt
  let last: Date | null = null
  for (const season of seasons) {
    if (!season.arrivedAt) return null
    if (!last || season.arrivedAt > last) last = season.arrivedAt
  }
  return last
}

/**
 * Whether an approved request is waiting for its release or air date: a film
 * waiting on release, or a show whose un-arrived seasons are all waiting on
 * release.
 */
function isUpcoming(
  row: RequestRow,
  seasons: readonly {
    arrivedAt: Date | null
    waitingForRelease: boolean
    releaseDate: string | null
  }[],
): boolean {
  if (row.kind === "movie") return isWaitingForRelease(row)
  const open = seasons.filter((season) => !season.arrivedAt)
  return open.length > 0 && open.every((season) => isWaitingForRelease(season))
}

/**
 * Where a request stands, the same for whoever asked for it and for
 * whoever runs the queue: declined, here once it arrived, waiting while
 * nobody answered, needs attention when sending it failed, upcoming while
 * waiting for a release or air date, else on its way.
 */
function stateOf(
  row: RequestRow,
  seasons: readonly {
    arrivedAt: Date | null
    waitingForRelease: boolean
    releaseDate: string | null
  }[],
): RequestState {
  if (row.status === "declined") return "declined"
  if (arrivedAt(row, seasons)) return "here"
  if (row.status === "asked") return "waiting"
  if (row.fulfilmentState === "failed") return "needsAttention"
  return isUpcoming(row, seasons) ? "upcoming" : "onTheWay"
}

// How far along a season that isn't here is, for picking the one a
// show's card speaks of.
const STAGES = new Map<string, number>([
  ["coming", 4],
  ["release", 3],
  ["asked", 2],
  ["unavailable", 1],
])

/**
 * The season of a show's request furthest along that isn't here yet, the
 * earliest of equals: what "Season 2 on its way" on its card is about.
 */
function furthestSeason<T extends { number: number; state: string }>(
  seasons: T[],
): T | null {
  let pick: T | null = null
  for (const season of seasons) {
    const stage = STAGES.get(season.state) ?? 0
    if (stage === 0) continue
    const best = pick ? (STAGES.get(pick.state) ?? 0) : 0
    if (stage > best || (stage === best && pick && season.number < pick.number))
      pick = season
  }
  return pick
}

async function items(viewer: Viewer, rows: RequestRow[]) {
  if (!rows.length) return []
  const scopes = await db
    .select()
    .from(requestSeason)
    .where(
      inArray(
        requestSeason.requestId,
        rows.map((row) => row.id),
      ),
    )
  // ACCESS: these libraries belong to request rows already filtered for the viewer.
  const libraries = await db
    .select()
    .from(library)
    .where(
      inArray(
        library.id,
        rows.map((row) => row.libraryId),
      ),
    )
  const dests = await allDestinations(viewer)
  const details = await withCachedDetails(
    viewer,
    rows.map((row) => ({
      requestId: row.id,
      ref: {
        kind: row.kind,
        provider: row.provider,
        providerId: row.providerId,
      },
      libraryId: row.libraryId,
      externalIds: ExternalIds.parse(row.externalIds),
    })),
    dests,
  )
  // The backdrop comes from the title's cached details, as its title page
  // shows it, so it's public catalog art like the poster.
  const backdrops = await saveArtwork(
    details.map((detail) => detail.backdrop),
    db,
    { catalog: true },
  )
  const art = await placeholders([
    ...rows.flatMap((row) => (row.posterId ? [row.posterId] : [])),
    ...backdrops.values(),
  ])
  queueArtwork([...backdrops.values()], "low")
  const states = await availability(viewer, details, dests)
  return rows.map((row, index) => {
    const state = states[index]
    const seasons = scopes.filter((scope) => scope.requestId === row.id)
    const destination = libraries.find((entry) => entry.id === row.libraryId)
    if (!state || !destination) unavailable()
    return {
      id: row.id,
      title: {
        ref: state.ref,
        name: row.name,
        year: row.year,
        poster: toArtwork(row.posterId, art),
        availability: state.availability,
      },
      backdrop: toArtwork(
        backdrops.get(details[index]?.backdrop ?? "") ?? null,
        art,
      ),
      library: { id: destination.id, name: destination.name },
      scope:
        row.kind === "show"
          ? {
              seasons: scopes
                .filter((scope) => scope.requestId === row.id)
                .map((scope) => scope.number),
            }
          : null,
      createdAt: row.createdAt,
      arrivedAt: arrivedAt(row, seasons),
      availability: state.availability,
      season: row.kind === "show" ? furthestSeason(state.seasons) : null,
      state: stateOf(row, seasons),
    }
  })
}

export async function itemById(viewer: Viewer, id: string) {
  const row = await visibleRequest(viewer, id)
  const [item] = await items(viewer, [row])
  if (!item) unavailable()
  return item
}

/**
 * The waiting requests whose library already holds their title, as when
 * a show there asks for new seasons. Those stay with the show.
 */
export async function heldInPlace(viewer: Viewer, rows: RequestRow[]) {
  const found = await db
    .select({
      libraryId: title.libraryId,
      provider: title.provider,
      providerId: title.providerId,
    })
    .from(title)
    .where(
      and(
        visibleTitles(viewer),
        or(
          ...rows.map((row) =>
            and(
              eq(title.libraryId, row.libraryId),
              eq(title.provider, row.provider),
              eq(title.providerId, row.providerId),
            ),
          ),
        ),
      ),
    )
  return new Set(
    rows
      .filter((row) =>
        found.some(
          (entry) =>
            entry.libraryId === row.libraryId &&
            entry.provider === row.provider &&
            entry.providerId === row.providerId,
        ),
      )
      .map((row) => row.id),
  )
}

const Cursor = t.object({
  at: t.string().datetime(),
  id: t.uuid(),
  /** In `mine`, whether the last row was in flight, which sort first. */
  open: t.boolean().optional(),
})

function decodeCursor(cursor: string) {
  try {
    return Cursor.parse(JSON.parse(Buffer.from(cursor, "base64url").toString()))
  } catch {
    throw new ORPCError("BAD_REQUEST", {
      message: "Reload this list and try again.",
    })
  }
}

function cursorBefore(
  cursor: string | undefined,
  column: typeof request.createdAt | ReturnType<typeof sql>,
) {
  if (!cursor) return undefined
  const decoded = decodeCursor(cursor)
  return sql`(${column}, ${request.id}) < (${new Date(decoded.at)}, ${decoded.id})`
}

function encodeCursor(cursor: { at: Date; id: string; open?: boolean }) {
  return Buffer.from(JSON.stringify(cursor)).toString("base64url")
}

function nextCursor(rows: RequestRow[], limit: number, open?: boolean) {
  const last = rows[limit - 1]
  return rows.length > limit && last
    ? encodeCursor({ at: last.createdAt, id: last.id, open })
    : null
}

/**
 * A request that got here, as `arrivedAt` has it: a film that arrived,
 * or a show with seasons asked for that all did.
 */
function arrived() {
  const open = db
    .select({ one: sql`1` })
    .from(requestSeason)
    .where(
      and(
        eq(requestSeason.requestId, request.id),
        isNull(requestSeason.arrivedAt),
      ),
    )
  const asked = db
    .select({ one: sql`1` })
    .from(requestSeason)
    .where(eq(requestSeason.requestId, request.id))
  return or(
    and(eq(request.kind, "movie"), sql`${request.arrivedAt} is not null`),
    and(
      ne(request.kind, "movie"),
      sql`exists ${asked}`,
      sql`not exists ${open}`,
    ),
  )
}

/**
 * When a request that got here did, as `arrivedAt` has it: a film's
 * arrival, a show's last season's.
 */
function arrivalTime() {
  const last = db
    .select({ at: sql`max(${requestSeason.arrivedAt})` })
    .from(requestSeason)
    .where(eq(requestSeason.requestId, request.id))
  return sql`case when ${request.kind} = 'movie' then ${request.arrivedAt} else (${last}) end`
}

/** A request not finished yet: not declined, and not here. Waiting ones count. */
function inFlight() {
  return and(ne(request.status, "declined"), sql`not (${arrived()})`)
}

/**
 * UTC day in Postgres, matching `utcDay()` in JS. A `date`, since release
 * dates are `date` columns and Postgres has no `date > text` operator.
 */
const sqlToday = sql`(now() at time zone 'UTC')::date`

/**
 * Whether an approved request is waiting for release, matching `isUpcoming`.
 * Always evaluates to a strict boolean (never NULL) so `not(...)` partitions
 * `upcoming` and `onTheWay` cleanly.
 */
function upcoming() {
  const open = db
    .select({ one: sql`1` })
    .from(requestSeason)
    .where(
      and(
        eq(requestSeason.requestId, request.id),
        isNull(requestSeason.arrivedAt),
      ),
    )
  const ready = db
    .select({ one: sql`1` })
    .from(requestSeason)
    .where(
      and(
        eq(requestSeason.requestId, request.id),
        isNull(requestSeason.arrivedAt),
        eq(requestSeason.waitingForRelease, false),
        or(
          isNull(requestSeason.releaseDate),
          sql`${requestSeason.releaseDate} <= ${sqlToday}`,
        ),
      ),
    )
  return or(
    and(
      eq(request.kind, "movie"),
      or(
        eq(request.waitingForRelease, true),
        and(
          isNotNull(request.releaseDate),
          sql`${request.releaseDate} > ${sqlToday}`,
        ),
      ),
    ),
    and(
      ne(request.kind, "movie"),
      sql`exists ${open}`,
      sql`not exists ${ready}`,
    ),
  )
}

/** The requests in `state`, by `stateOf`'s rule, the one each card shows. */
function inState(state: RequestState) {
  const here = sql`(${arrived()})`
  const approved = eq(request.status, "approved")
  const notFailed = or(
    isNull(request.fulfilmentState),
    ne(request.fulfilmentState, "failed"),
  )
  switch (state) {
    case "declined":
      return eq(request.status, "declined")
    case "here":
      return and(ne(request.status, "declined"), here)
    case "waiting":
      return and(eq(request.status, "asked"), not(here))
    case "needsAttention":
      return and(approved, eq(request.fulfilmentState, "failed"), not(here))
    case "onTheWay":
      return and(approved, notFailed, not(here), not(sql`(${upcoming()})`))
    case "upcoming":
      return and(approved, notFailed, not(here), sql`(${upcoming()})`)
  }
}

type ListFilter = { states: readonly RequestState[]; kind?: TitleKind }

/** Whether `filter` keeps `state`: an empty list keeps every one. */
function keeps(filter: ListFilter, state: RequestState) {
  return !filter.states.length || filter.states.includes(state)
}

/** The requests `filter` keeps, or nothing when it keeps them all. */
function kept(filter: ListFilter) {
  return and(
    filter.kind ? eq(request.kind, filter.kind) : undefined,
    filter.states.length
      ? or(...filter.states.map((state) => inState(state)))
      : undefined,
  )
}

/**
 * The rows after `cursor` in `mine`'s order: in flight first, then
 * finished, each newest first.
 */
function mineAfter(cursor: string | undefined, open: SQL) {
  if (!cursor) return undefined
  const decoded = decodeCursor(cursor)
  const older = sql`(${request.createdAt}, ${request.id}) < (${new Date(decoded.at)}, ${decoded.id})`
  return decoded.open === false
    ? and(sql`not ${open}`, older)
    : or(and(open, older), sql`not ${open}`)
}

/** The requests the viewer's profile asked for or follows, among the libraries they see. */
function followedBy(viewer: Viewer) {
  return and(
    inLibraries(viewer, request.libraryId),
    eq(requestFollower.profileId, viewer.profile.id),
  )
}

/** Where a person opens a sent request in its connection's own app. */
function remoteUrl(
  connection: typeof fulfilmentConnection.$inferSelect,
  source: FulfilmentSource,
  ref: RemoteRef,
) {
  try {
    return source.link?.(resolveConnection(connection), ref) ?? null
  } catch {
    return null
  }
}

export async function mine(
  viewer: Viewer,
  input: ListFilter & {
    cursor?: string
    limit: number
  },
) {
  const open = sql`(${inFlight()})`
  const rows = await db
    .select({ request, open: sql<boolean>`${open}` })
    .from(request)
    .innerJoin(requestFollower, eq(requestFollower.requestId, request.id))
    .where(and(followedBy(viewer), mineAfter(input.cursor, open), kept(input)))
    .orderBy(desc(open), desc(request.createdAt), desc(request.id))
    .limit(input.limit + 1)
  const requests = rows.map((row) => row.request)
  return {
    items: await items(viewer, requests.slice(0, input.limit)),
    nextCursor: nextCursor(requests, input.limit, rows[input.limit - 1]?.open),
  }
}

export async function queue(
  viewer: Viewer,
  input: ListFilter & { cursor?: string; limit: number },
) {
  const visible = and(
    inLibraries(viewer, request.libraryId),
    input.kind ? eq(request.kind, input.kind) : undefined,
  )
  // The lists are the states, by the rule a person's own list has, and
  // done is the two that end one. A state the filter leaves out is empty.
  const open = (
    ["waiting", "needsAttention", "onTheWay", "upcoming"] as const
  ).map((state) => (keeps(input, state) ? and(visible, inState(state)) : null))
  const ends = (["here", "declined"] as const).filter((state) =>
    keeps(input, state),
  )
  const done = ends.length
    ? and(visible, or(...ends.map((state) => inState(state))))
    : null
  // Done, latest first by when it got here or was declined.
  const declined = eq(request.status, "declined")
  const finishedAt =
    sql<Date>`case when ${declined} then ${request.declinedAt} else ${arrivalTime()} end`.mapWith(
      request.declinedAt,
    )
  const lists = await Promise.all(
    open.map(async (filter) =>
      filter
        ? await db
            .select()
            .from(request)
            .where(filter)
            .orderBy(desc(request.createdAt), desc(request.id))
            .limit(10000)
        : [],
    ),
  )
  const finished = done
    ? await db
        .select({ request, at: finishedAt })
        .from(request)
        .where(and(done, cursorBefore(input.cursor, finishedAt)))
        .orderBy(desc(finishedAt), desc(request.id))
        .limit(input.limit + 1)
    : []
  const doneCount = done
    ? ((await db.select({ value: count() }).from(request).where(done))[0]
        ?.value ?? 0)
    : 0
  // Each card's state is the list it's in, by the same rule.
  const decorate = async (rows: RequestRow[]) => {
    const cards = await items(viewer, rows)
    if (!rows.length) return []
    const followers = await db
      .select({
        follower: requestFollower,
        name: profile.name,
        username: user.username,
        avatarId: profile.avatarId,
        avatarUrl: profile.avatarUrl,
      })
      .from(requestFollower)
      .innerJoin(user, eq(user.id, requestFollower.userId))
      .innerJoin(
        profile,
        and(eq(profile.userId, user.id), eq(profile.isPrimary, true)),
      )
      .where(
        inArray(
          requestFollower.requestId,
          rows.map((row) => row.id),
        ),
      )
    const connections = await db.select().from(fulfilmentConnection)
    const asked = rows.filter((row) => row.status === "asked")
    const [dests, following, held] = asked.length
      ? await Promise.all([
          allDestinations(viewer),
          followerAccess(asked.map((row) => row.id)),
          heldInPlace(viewer, asked),
        ])
      : [null, new Map<string, Access[]>(), new Set<string>()]
    const movies = dests?.movie ?? []
    const shows = dests?.show ?? []
    return cards.map((card, index) => {
      const row = rows[index]!
      const connection = connections.find(
        (entry) => entry.id === row.connectionId,
      )
      const source = connection && sources.get(connection.source)
      const choices = seenByAll(
        row.kind === "movie" ? movies : shows,
        following.get(row.id),
      )
      return {
        ...card,
        status: row.status,
        fulfilmentState: row.fulfilmentState,
        error: row.fulfilmentError,
        gaveUp: row.declineReason === "notFound",
        note: row.declineNote,
        declinedAt: row.declinedAt,
        connection: connection
          ? {
              id: connection.id,
              name: connection.name,
              sourceName: source?.name ?? connection.name,
              reportsProgress: !!source?.progress,
            }
          : null,
        // One a person: another profile of an account that asked adds nobody.
        followers: oneByAccount(
          followers
            .filter((f) => f.follower.requestId === row.id)
            .map((f) => ({ ...f, ...f.follower })),
        ).map((f) => ({
          id: f.follower.userId,
          name: f.name,
          username: f.username,
          avatarUrl: avatarUrl(f),
          createdAt: f.follower.createdAt,
        })),
        // Its own library first if nothing fills that any more, so the
        // chooser still says where it is.
        destinations:
          row.status === "asked" && !held.has(row.id)
            ? [
                ...(choices.some((choice) => choice.id === row.libraryId)
                  ? []
                  : [{ ...card.library, connection: connection?.name }]),
                ...choices,
              ].map((choice) => ({
                id: choice.id,
                name: choice.name,
                connection: choice.connection ?? null,
                selected: choice.id === row.libraryId,
              }))
            : [],
        remoteUrl:
          connection && source?.link && row.remoteRef
            ? remoteUrl(connection, source, row.remoteRef)
            : null,
        diagnostics: getDiagnostics(row.id),
      }
    })
  }
  const lastDone = finished[input.limit - 1]
  return {
    waiting: await decorate(lists[0] ?? []),
    needsAttention: await decorate(lists[1] ?? []),
    onTheWay: await decorate(lists[2] ?? []),
    upcoming: await decorate(lists[3] ?? []),
    done: await decorate(
      finished.slice(0, input.limit).map((row) => row.request),
    ),
    doneCount,
    nextCursor:
      finished.length > input.limit && lastDone
        ? encodeCursor({ at: lastDone.at, id: lastDone.request.id })
        : null,
  }
}
