import { setTimeout as sleep } from "node:timers/promises"

import { ExternalIdSite, RemoteRef } from "@matinee/contracts"
import {
  library,
  request,
  requestFollower,
  requestSeason,
  user,
} from "@matinee/db"
import { and, asc, eq, sql } from "drizzle-orm"

import { db } from "../db"
import { ShownError, shownMessage } from "../errors"
import { defineQueue } from "../jobs/queue"
import { log } from "../log"
import { sources } from "../metadata/sources"
import { ProviderError } from "../metadata/types"
import { events } from "../realtime/events"
import { ExternalIds } from "./availability"
import { failRequest } from "./fail"
import {
  connectionById,
  getSource,
  resolveConnection,
  sendingFor,
} from "./fulfilment/connections"
import { UNREACHABLE } from "./fulfilment/types"
import { progressPolls } from "./poll"

/**
 * How long a request waits after its approval before it is sent. A client
 * offers "Undo" for a few seconds after an ask, and for someone whose asks
 * need no approval that only works while nothing has gone out.
 */
export const UNDO_MS = 10_000

/** Requests waiting out `UNDO_MS`, so each gets one timer. */
const held = new Set<string>()

/** Stored when a delivery fails for a reason nobody wrote a message for. */
const DELIVERY_FAILED =
  "Request delivery failed. Check the connection and retry."

/** A connection that didn't answer, which delivery tries again. */
function unreachable(cause: unknown): boolean {
  return (
    cause instanceof Error &&
    (cause.message === UNREACHABLE ||
      cause.message.includes("fetch failed") ||
      cause.message.includes("timed out"))
  )
}

export const dispatch = defineQueue({
  id: "request-dispatch",
  name: "Request delivery",
  description: "Send accepted titles to their library connection.",
  concurrency: 2,
  key: (id: string) => id,
  label: (id) => id,
  joinsRunning: () => false,
  run: async (id, { signal }) => {
    const [loaded] = await db
      .select({
        row: request,
        version: sql<string>`${request.updatedAt}::text`,
      })
      .from(request)
      .where(eq(request.id, id))
    const row = loaded?.row
    if (!row || row.status !== "approved" || row.fulfilmentState !== "queued")
      return
    // With no connection to send it through, an accepted request waits
    // for its file to turn up in a library scan.
    if (!row.connectionId) {
      const marked = await db
        .update(request)
        .set({
          sentAt: new Date(),
          fulfilmentState: "sent",
          fulfilmentError: null,
        })
        .where(
          and(
            eq(request.id, id),
            sql`${request.updatedAt} = ${loaded.version}::timestamptz`,
            eq(request.fulfilmentState, "queued"),
          ),
        )
        .returning({ id: request.id })
      if (marked.length) events.publish("requests", undefined)
      return
    }
    try {
      const sending = await sendingFor(row)
      if (!sending || !row.options)
        throw new ShownError(
          "Choose a usable fulfilment connection for this library.",
        )
      const { source, connection } = sending
      const options = row.options
      const [requester] = await db
        .select({ id: user.id, username: user.username })
        .from(requestFollower)
        .innerJoin(user, eq(user.id, requestFollower.userId))
        .where(eq(requestFollower.requestId, id))
        .orderBy(asc(requestFollower.createdAt))
        .limit(1)
      // ACCESS: internal dispatch reads the destination of the approved request.
      const [destination] = await db
        .select()
        .from(library)
        .where(eq(library.id, row.libraryId))
      const ids = ExternalIds.parse(row.externalIds)
      ids[row.provider] = row.providerId
      for (const site of source.needs) {
        if (ids[site]) continue
        const provider = Object.values(sources).find(
          (entry) => entry.id === site,
        )
        const resolved = await provider?.lookup(ids, {
          kind: row.kind,
          language: destination?.metadataLanguage ?? "en-US",
        })
        if (!resolved)
          throw new ShownError(
            "Cannot resolve the title identity. Check its metadata match and retry.",
          )
        ids[site] = resolved
      }
      // The update trigger moves `updatedAt` with this write, so the send
      // below compares against the version it returns. A request changed
      // since it was read is left alone: the change queued it again.
      const [resolved] = await db
        .update(request)
        .set({ externalIds: ids })
        .where(
          and(
            eq(request.id, id),
            sql`${request.updatedAt} = ${loaded.version}::timestamptz`,
          ),
        )
        .returning({ version: sql<string>`${request.updatedAt}::text` })
      if (!resolved) return
      const seasons = await db
        .select()
        .from(requestSeason)
        .where(eq(requestSeason.requestId, id))
      const externalIds = new Map<ExternalIdSite, string>()
      for (const [site, value] of Object.entries(ids)) {
        const parsed = ExternalIdSite.safeParse(site)
        if (parsed.success) externalIds.set(parsed.data, value)
      }
      for (let attempt = 0; ; attempt++) {
        try {
          const ref = RemoteRef.parse(
            await source.submit(connection, {
              requestId: id,
              ref: {
                kind: row.kind,
                provider: row.provider,
                providerId: row.providerId,
              },
              externalIds,
              name: row.name,
              year: row.year,
              scope:
                row.kind === "show"
                  ? { seasons: seasons.map((season) => season.number) }
                  : null,
              options,
              requester: requester ?? null,
              sent: row.remoteRef ? RemoteRef.parse(row.remoteRef) : null,
            }),
          )
          // A scope edit during submission must remain queued for another
          // idempotent send, which the edit itself queued.
          const marked = await db
            .update(request)
            .set({
              remoteRef: ref,
              connectionId: connection.id,
              sentAt: new Date(),
              fulfilmentState: "sent",
              fulfilmentError: null,
            })
            .where(
              and(
                eq(request.id, id),
                sql`${request.updatedAt} = ${resolved.version}::timestamptz`,
                eq(request.fulfilmentState, "queued"),
              ),
            )
            .returning({ id: request.id })
          // Publishing for a request still queued would send it again at
          // once, and again, for as long as it stays that way.
          if (marked.length) {
            events.publish("requests", undefined)
            if (source.progress || source.tracked)
              progressPolls.push(connection.id)
          }
          break
        } catch (cause) {
          if (signal.aborted) throw cause
          const transient = unreachable(cause)
          if (!transient || attempt >= 3) throw cause
          await sleep(5000 * 2 ** attempt, undefined, { signal })
        }
      }
    } catch (cause) {
      if (signal.aborted) throw cause
      // The stored text is the user's; the log has the cause in full.
      log.warn(`Couldn't deliver request ${id}`, cause)
      // A provider's own failure names its API paths, which mean nothing
      // to the person who asked, so it reads as a failed delivery.
      const message = unreachable(cause)
        ? UNREACHABLE
        : cause instanceof ProviderError
          ? DELIVERY_FAILED
          : shownMessage(cause, DELIVERY_FAILED)
      await failRequest(id, message)
    }
  },
})

/**
 * Queues again the accepted requests whose delivery ended on a
 * connection that didn't answer, once it answers. A delivery gives up
 * after half a minute, which a restart or an update of the connection's
 * server outlasts, and nobody should have to press Retry on each request
 * for that. Each such connection is asked once, and its requests stay
 * failed while it's still out, so they don't hold the queue up.
 */
export async function retryUnreachable() {
  const stranded = and(
    eq(request.status, "approved"),
    eq(request.fulfilmentState, "failed"),
    eq(request.fulfilmentError, UNREACHABLE),
  )
  const rows = await db
    .selectDistinct({ connectionId: request.connectionId })
    .from(request)
    .where(stranded)
  for (const { connectionId } of rows) {
    if (!connectionId) continue
    try {
      const connection = await connectionById(connectionId)
      await getSource(connection.source).test(resolveConnection(connection))
    } catch {
      // Still out, or set up wrong. Its requests wait for the next look.
      continue
    }
    const queued = await db
      .update(request)
      .set({
        fulfilmentState: "queued",
        fulfilmentError: null,
        updatedAt: new Date(),
      })
      .where(and(stranded, eq(request.connectionId, connectionId)))
      .returning({ id: request.id })
    // The subscriber in `tasks.ts` sends what is queued.
    if (queued.length) events.publish("requests", undefined)
  }
}

export async function dispatchQueued() {
  const rows = await db
    .select({ id: request.id, approvedAt: request.approvedAt })
    .from(request)
    .where(
      and(
        eq(request.status, "approved"),
        eq(request.fulfilmentState, "queued"),
      ),
    )
  for (const row of rows) {
    const wait = (row.approvedAt?.getTime() ?? 0) + UNDO_MS - Date.now()
    if (wait <= 0) {
      dispatch.push(row.id)
    } else if (!held.has(row.id)) {
      held.add(row.id)
      // The job reads the request again, so one taken back in the
      // meantime is simply gone.
      void sleep(wait, undefined, { ref: false }).then(() => {
        held.delete(row.id)
        dispatch.push(row.id)
      })
    }
  }
}
