import type { WatchlistEntry, WatchlistState } from "@matinee/contracts"
import { title, watchlistEntry } from "@matinee/db"
import { and, asc, desc, eq, isNotNull, or } from "drizzle-orm"

import { titleFor, visibleTitles } from "../access/visible"
import { db } from "../db"
import { toSummaries } from "../media/items"
import { events } from "../realtime/events"
import { authed, notFound } from "./base"

const TITLE_GONE = "This title isn't in any library."

/**
 * Whether a title's home dismissal hides a Continue Watching or Next Up entry
 * whose latest activity occurred at `latestActivityAt`. Any play recorded
 * strictly after `dismissedFromHomeAt` automatically restores it on Home.
 */
export function isDismissedFromHome(
  dismissedFromHomeAt: Date | null,
  latestActivityAt: Date,
): boolean {
  return (
    dismissedFromHomeAt !== null &&
    dismissedFromHomeAt.getTime() >= latestActivityAt.getTime()
  )
}

export const watchlist = {
  list: authed.watchlist.list.handler(
    async ({ context, input }): Promise<WatchlistEntry[]> => {
      const rows = await db
        .select({
          entry: watchlistEntry,
          title,
        })
        .from(watchlistEntry)
        .innerJoin(title, eq(title.id, watchlistEntry.titleId))
        .where(
          and(
            eq(watchlistEntry.userId, context.user.id),
            visibleTitles(context.user),
            input.status
              ? eq(watchlistEntry.status, input.status)
              : or(
                  isNotNull(watchlistEntry.status),
                  isNotNull(watchlistEntry.score),
                ),
          ),
        )
        .orderBy(desc(watchlistEntry.updatedAt), asc(title.sortName))

      if (rows.length === 0) return []
      const summaries = await toSummaries(
        rows.map((row) => row.title),
        context.user.id,
      )
      return rows.map((row, index) => ({
        title: summaries[index]!,
        status: row.entry.status,
        score: row.entry.score,
        updatedAt: row.entry.updatedAt,
      }))
    },
  ),

  set: authed.watchlist.set.handler(
    async ({ context, input }): Promise<WatchlistState | null> => {
      const visible = await titleFor(context.user, input.titleId)
      if (!visible) throw notFound(TITLE_GONE)

      const saved = await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(watchlistEntry)
          .where(
            and(
              eq(watchlistEntry.userId, context.user.id),
              eq(watchlistEntry.titleId, visible.id),
            ),
          )
          .limit(1)

        const nextStatus =
          input.status === undefined ? (existing?.status ?? null) : input.status
        const nextScore =
          input.score === undefined ? (existing?.score ?? null) : input.score
        const dismissedFromHomeAt = existing?.dismissedFromHomeAt ?? null

        if (
          nextStatus === null &&
          nextScore === null &&
          dismissedFromHomeAt === null
        ) {
          if (existing) {
            await tx
              .delete(watchlistEntry)
              .where(
                and(
                  eq(watchlistEntry.userId, context.user.id),
                  eq(watchlistEntry.titleId, visible.id),
                ),
              )
          }
          return null
        }

        const now = new Date()
        const [row] = await tx
          .insert(watchlistEntry)
          .values({
            userId: context.user.id,
            titleId: visible.id,
            status: nextStatus,
            score: nextScore,
            dismissedFromHomeAt,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [watchlistEntry.userId, watchlistEntry.titleId],
            set: {
              status: nextStatus,
              score: nextScore,
              updatedAt: now,
            },
          })
          .returning()
        return row ?? null
      })

      if (input.score !== undefined || input.status !== undefined) {
        events.publish("recommendations", { userId: context.user.id })
      }

      return saved
        ? {
            status: saved.status,
            score: saved.score,
            dismissedFromHomeAt: saved.dismissedFromHomeAt,
            updatedAt: saved.updatedAt,
          }
        : null
    },
  ),

  dismissFromHome: authed.watchlist.dismissFromHome.handler(
    async ({ context, input }) => {
      const visible = await titleFor(context.user, input.titleId)
      if (!visible) throw notFound(TITLE_GONE)
      const now = new Date()
      await db
        .insert(watchlistEntry)
        .values({
          userId: context.user.id,
          titleId: visible.id,
          status: null,
          score: null,
          dismissedFromHomeAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [watchlistEntry.userId, watchlistEntry.titleId],
          set: {
            dismissedFromHomeAt: now,
          },
        })
    },
  ),

  undismissFromHome: authed.watchlist.undismissFromHome.handler(
    async ({ context, input }) => {
      const visible = await titleFor(context.user, input.titleId)
      if (!visible) throw notFound(TITLE_GONE)
      await db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(watchlistEntry)
          .where(
            and(
              eq(watchlistEntry.userId, context.user.id),
              eq(watchlistEntry.titleId, visible.id),
            ),
          )
          .limit(1)
        if (!existing) return
        if (existing.status === null && existing.score === null) {
          await tx
            .delete(watchlistEntry)
            .where(
              and(
                eq(watchlistEntry.userId, context.user.id),
                eq(watchlistEntry.titleId, visible.id),
              ),
            )
          return
        }
        await tx
          .update(watchlistEntry)
          .set({ dismissedFromHomeAt: null })
          .where(
            and(
              eq(watchlistEntry.userId, context.user.id),
              eq(watchlistEntry.titleId, visible.id),
            ),
          )
      })
    },
  ),
}
