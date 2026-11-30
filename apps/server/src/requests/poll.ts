import { RemoteRef } from "@matinee/contracts"
import { fulfilmentConnection, request, requestSeason } from "@matinee/db"
import { and, eq, inArray, isNull } from "drizzle-orm"

import { db } from "../db"
import { defineQueue } from "../jobs/queue"
import { events } from "../realtime/events"
import { failRequest } from "./fail"
import { getSource, resolveConnection } from "./fulfilment/connections"
import { isoDay } from "./fulfilment/release"
import { sources } from "./fulfilment/sources"
import { clearTracked, setTracked } from "./fulfilment/tracked"
import { clearProgress, setDiagnostics, setProgress } from "./progress"

async function activeRequests() {
  const rows = await db
    .select()
    .from(request)
    .where(
      and(eq(request.status, "approved"), eq(request.fulfilmentState, "sent")),
    )
  const pending = await db
    .select({ requestId: requestSeason.requestId })
    .from(requestSeason)
    .where(isNull(requestSeason.arrivedAt))
  const withPending = new Set(pending.map((row) => row.requestId))
  return rows.filter((row) =>
    row.kind === "movie" ? !row.arrivedAt : withPending.has(row.id),
  )
}

export const progressPolls = defineQueue({
  id: "request-progress",
  name: "Request progress",
  description: "Check progress and tracked titles for connected apps.",
  concurrency: 1,
  key: (id: string) => id,
  label: (id) => id,
  run: async (id) => {
    const [connection] = await db
      .select()
      .from(fulfilmentConnection)
      .where(eq(fulfilmentConnection.id, id))
    if (!connection) {
      clearTracked(id)
      return
    }
    const source = getSource(connection.source)
    const resolved = resolveConnection(connection)
    let changed = false

    if (source.tracked) {
      const items = await source.tracked(resolved)
      const stored = items.map((item) => ({
        ...item,
        connectionId: connection.id,
        connectionName: connection.name,
        sourceName: source.name,
        remoteUrl: source.link?.(resolved, item.remoteRef) ?? null,
      }))
      changed = setTracked(connection.id, stored) || changed
    }

    if (source.progress) {
      const rows = (await activeRequests()).filter(
        (row) => row.connectionId === id,
      )
      if (rows.length) {
        const seasons = await db
          .select()
          .from(requestSeason)
          .where(
            inArray(
              requestSeason.requestId,
              rows.map((row) => row.id),
            ),
          )
        const values = await source.progress(
          resolved,
          rows.flatMap((row) =>
            row.remoteRef
              ? [{ requestId: row.id, ref: RemoteRef.parse(row.remoteRef) }]
              : [],
          ),
        )
        for (const value of values) {
          const row = rows.find((entry) => entry.id === value.requestId)
          if (!row) continue
          const seasonRow =
            value.season !== null
              ? seasons.find(
                  (season) =>
                    season.requestId === row.id &&
                    season.number === value.season,
                )
              : undefined
          if (value.season !== null && seasonRow?.arrivedAt) continue
          if (value.problem) {
            clearProgress(row.id)
            await failRequest(row.id, value.problem)
            continue
          }
          setDiagnostics(row.id, value.diagnostics)
          const valueDay = isoDay(value.releaseDate)
          if (value.season === null && row.kind === "movie") {
            const nextDate = value.waitingForRelease
              ? (valueDay ?? row.releaseDate)
              : null
            if (
              row.waitingForRelease !== value.waitingForRelease ||
              row.releaseDate !== nextDate
            ) {
              await db
                .update(request)
                .set({
                  waitingForRelease: value.waitingForRelease,
                  releaseDate: nextDate,
                })
                .where(eq(request.id, row.id))
              row.waitingForRelease = value.waitingForRelease
              row.releaseDate = nextDate
              changed = true
            }
          } else if (value.season !== null && seasonRow) {
            const nextDate = value.waitingForRelease
              ? (valueDay ?? seasonRow.releaseDate)
              : null
            if (
              seasonRow.waitingForRelease !== value.waitingForRelease ||
              seasonRow.releaseDate !== nextDate
            ) {
              await db
                .update(requestSeason)
                .set({
                  waitingForRelease: value.waitingForRelease,
                  releaseDate: nextDate,
                })
                .where(
                  and(
                    eq(requestSeason.requestId, row.id),
                    eq(requestSeason.number, value.season),
                  ),
                )
              seasonRow.waitingForRelease = value.waitingForRelease
              seasonRow.releaseDate = nextDate
              changed = true
            }
          }
          changed =
            setProgress(
              row.id,
              {
                progress: value.fraction,
                etaSeconds: value.etaSeconds,
                waitingForRelease: value.waitingForRelease,
                releaseDate: valueDay ?? value.releaseDate,
                stillLooking:
                  value.stillLooking &&
                  !!row.sentAt &&
                  Date.now() - row.sentAt.getTime() >= 86400000,
              },
              value.season,
            ) || changed
        }
      }
    }
    if (changed) events.publish("requests", undefined)
  },
})

export async function pollProgress() {
  const connections = await db
    .select({
      id: fulfilmentConnection.id,
      source: fulfilmentConnection.source,
    })
    .from(fulfilmentConnection)
  const ids = new Set<string>()
  for (const connection of connections) {
    const source = sources.get(connection.source)
    if (source?.tracked || source?.progress) ids.add(connection.id)
  }
  for (const row of await activeRequests()) {
    if (row.connectionId) ids.add(row.connectionId)
  }
  for (const id of ids) progressPolls.push(id)
}
