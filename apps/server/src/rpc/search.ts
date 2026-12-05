import type { PersonSummary } from "@matinee/contracts"
import { credit, person, profile, title, user } from "@matinee/db"
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm"

import { type Seer, visibleTitles } from "../access/visible"
import { profileUser } from "../auth/session"
import { db } from "../db"
import { placeholders, toArtwork } from "../media/artwork"
import { toSummaries } from "../media/items"
import { authed } from "./base"
import { tagCounts } from "./browse"
import { escapeLike, looselyContains, looselyStartsWith } from "./like"

/**
 * Cast and crew whose name contains `escaped`: those it starts, then those
 * with a word it starts, like a family name, then the rest. Among those,
 * people with more titles first.
 */
async function findPeople(
  viewer: Seer,
  escaped: string,
  limit: number,
): Promise<PersonSummary[]> {
  const titleCount = sql<number>`count(distinct ${credit.titleId})`.mapWith(
    Number,
  )
  const nameKey = sql`lower(${person.name})`
  const shownName = sql<string>`min(${person.name})`
  const rows = await db
    .select({
      name: shownName,
      // Ties go to the first kind in order, which matches `CREDIT_KINDS`.
      kind: sql`mode() within group (order by ${credit.kind})`.mapWith(
        credit.kind,
      ),
      // The portrait from the credit billed highest.
      photoId: sql<
        string | null
      >`(array_agg(${person.photoId} order by ${credit.position}) filter (where ${person.photoId} is not null))[1]`,
      titleCount,
    })
    .from(person)
    .innerJoin(credit, eq(credit.personId, person.id))
    .innerJoin(title, eq(title.id, credit.titleId))
    .where(and(visibleTitles(viewer), ilike(person.name, `%${escaped}%`)))
    // Case-insensitively by name, matching `people.get`, so one person
    // two providers know is one result.
    .groupBy(nameKey)
    .orderBy(
      sql`${shownName} ilike ${`${escaped}%`} desc`,
      sql`${shownName} ilike ${`% ${escaped}%`} desc`,
      desc(titleCount),
      asc(nameKey),
    )
    .limit(limit)
  const art = await placeholders(rows.map((row) => row.photoId))
  return rows.map(({ photoId, ...row }) => ({
    ...row,
    photo: toArtwork(photoId, art),
  }))
}

export const search = {
  /**
   * Each kind of result is its own query, run side by side. Everyone on the
   * server can see each other's profiles, so people are fair game.
   */
  query: authed.search.query.handler(async ({ context, input }) => {
    const escaped = escapeLike(input.query)
    // One more than asked, to tell a full list from a cut one.
    const limit = input.limit + 1
    const anywhere = `%${escaped}%`
    const start = `${escaped}%`
    const [titles, users, people, genres, studios] = await Promise.all([
      // The path matches too much across every library; a library's own
      // search still looks there.
      db
        .select()
        .from(title)
        .where(
          and(
            visibleTitles(context.user),
            or(
              looselyContains(title.name, input.query),
              looselyContains(title.originalName, input.query),
              sql`exists (select 1 from unnest(${title.tags}) as _t(tag) where _t.tag ilike ${anywhere})`,
            ),
          ),
        )
        .orderBy(
          sql`${looselyStartsWith(title.name, input.query)} desc`,
          asc(title.sortName),
          asc(title.year),
        )
        .limit(limit),
      db
        .select({ user, primary: profile })
        .from(user)
        .innerJoin(
          profile,
          and(eq(profile.userId, user.id), eq(profile.isPrimary, true)),
        )
        .where(
          or(ilike(user.username, anywhere), ilike(profile.name, anywhere)),
        )
        .orderBy(
          sql`(${user.username} ilike ${start} or ${profile.name} ilike ${start}) desc`,
          asc(sql`lower(${user.username})`),
        )
        .limit(limit),
      findPeople(context.user, escaped, limit),
      tagCounts(context.user, title.genres, {
        match: input.query,
        limit,
      }),
      tagCounts(context.user, title.studios, {
        match: input.query,
        limit,
      }),
    ])
    const capped = [titles, users, people, genres, studios].some(
      (list) => list.length > input.limit,
    )
    const shown = titles.slice(0, input.limit)
    return {
      titles: await toSummaries(shown, context.user),
      // In the order of each library's first title, its best match.
      libraries: [...new Set(shown.map((row) => row.libraryId))],
      users: users
        .slice(0, input.limit)
        .map((entry) => profileUser(entry.user, entry.primary)),
      people: people.slice(0, input.limit),
      genres: genres.slice(0, input.limit),
      studios: studios.slice(0, input.limit),
      cappedAt: capped ? input.limit : null,
    }
  }),
}
