import {
  detachedFavorite,
  detachedWatchState,
  favorite,
  favoriteItem,
  favoriteSeason,
  mediaItem,
  playbackSession,
  title,
  watchProgress,
} from "@matinee/db"
import { lt, type SQL, sql } from "drizzle-orm"

import type { Tx } from "../auth/users"
import { db } from "../db"

/*
 * Watch state that outlives its file, as Jellyfin keeps it. Progress,
 * favorites, and plays belong to a file's row, so deleting the row would
 * take them along, and an upgraded release is a new file with a new row.
 * Before a file goes, what users had on it is parked under the keys of
 * what it was (see `detachedWatchState`), and a file that comes with one
 * of those keys, in the same scan or months later, takes it back.
 * Favorites of a title and its seasons are parked the same way when the
 * title goes (see `detachedFavorite`), under the title's keys.
 */

/** How long parked state waits for its file to come back. */
export const DETACHED_DAYS = 90

/**
 * An episode's numbers, as a key's suffix: empty for a movie, null for an
 * episode without numbers, which no other file could be told apart by.
 */
const suffix = sql`(case when ${title.kind} = 'show' then '/' || ${mediaItem.seasonNumber} || 'x' || ${mediaItem.episodeNumber} else '' end)`

/**
 * Keys from a title's match and the ids it has at other sites, each with
 * `suffix`, in a query that has `title`. None when the suffix is null.
 */
function keysOf(suffix: SQL) {
  return sql`(
    select coalesce(array_agg(distinct ids.site || ':' || ids.id || ${suffix}), '{}'::text[])
    from (
      select ${title.provider} as site, ${title.providerId} as id
      where ${title.provider} is not null and ${title.providerId} is not null
      union all
      select site.key, site.value from jsonb_each_text(${title.externalIds}) as site
    ) as ids
    where ${suffix} is not null
  )`
}

/** A file's keys, in a query that joins `media_item` with its `title`. */
const keys = keysOf(suffix)

/** A title's keys, without an episode's numbers. */
const titleKeys = keysOf(sql`''`)

/**
 * Park what users had on the files `items` selects, a condition on
 * `media_item` and its `title`. Call it in the transaction that deletes
 * them, before the delete.
 */
export async function detachWatchState(tx: Tx, items: SQL): Promise<void> {
  await tx.execute(sql`
    insert into ${detachedWatchState}
      (user_id, keys, position_seconds, completed, progress_at, favorite, session_ids)
    select
      users.user_id,
      gone.keys,
      progress.position_seconds,
      coalesce(progress.completed, false),
      progress.updated_at,
      liked.user_id is not null,
      coalesce(plays.ids, '{}'::uuid[])
    from (
      select ${mediaItem.id} as id, ${keys} as keys
      from ${mediaItem} join ${title} on ${title.id} = ${mediaItem.titleId}
      where ${items}
    ) as gone
    cross join lateral (
      select user_id from ${watchProgress} where media_item_id = gone.id
      union
      select user_id from ${favoriteItem} where media_item_id = gone.id
      union
      select user_id from ${playbackSession} where media_item_id = gone.id
    ) as users
    left join ${watchProgress} as progress
      on progress.media_item_id = gone.id and progress.user_id = users.user_id
    left join ${favoriteItem} as liked
      on liked.media_item_id = gone.id and liked.user_id = users.user_id
    left join lateral (
      select array_agg(s.id) as ids from ${playbackSession} as s
      where s.media_item_id = gone.id and s.user_id = users.user_id
    ) as plays on true
    where cardinality(gone.keys) > 0
  `)
}

/**
 * Give the files `scope` selects, a condition on `media_item` and its
 * `title`, the parked state that shares a key with them. Each parked row
 * goes to one file, the newest, so other versions of a movie don't turn
 * watched. Where the user has progress on that file too, the later one
 * stays. Returns how many parked rows found their file.
 */
export async function reattachWatchState(scope: SQL): Promise<number> {
  const [parked] = await db
    .select({ id: detachedWatchState.id })
    .from(detachedWatchState)
    .limit(1)
  if (!parked) return 0
  const claimed = await db.execute(sql`
    with live as (
      select ${mediaItem.id} as id, ${mediaItem.titleId} as title_id,
        ${mediaItem.createdAt} as created_at, ${keys} as keys
      from ${mediaItem} join ${title} on ${title.id} = ${mediaItem.titleId}
      where ${scope}
    ),
    claims as (
      select distinct on (d.id)
        d.id, d.user_id, live.id as item_id, live.title_id,
        d.position_seconds, d.completed, d.progress_at, d.favorite, d.session_ids
      from ${detachedWatchState} as d
      join live on d.keys && live.keys
      order by d.id, live.created_at desc
    ),
    progress as (
      insert into ${watchProgress}
        (user_id, media_item_id, position_seconds, completed, updated_at)
      select distinct on (user_id, item_id)
        user_id, item_id, position_seconds, completed, progress_at
      from claims
      where position_seconds is not null
      order by user_id, item_id, progress_at desc
      on conflict (user_id, media_item_id) do update set
        position_seconds = excluded.position_seconds,
        completed = excluded.completed,
        updated_at = excluded.updated_at
      where ${watchProgress}.updated_at < excluded.updated_at
    ),
    favorites as (
      insert into ${favoriteItem} (user_id, media_item_id)
      select distinct user_id, item_id from claims where favorite
      on conflict (user_id, media_item_id) do nothing
    ),
    plays as (
      update ${playbackSession} as s set
        media_item_id = claims.item_id,
        title_id = coalesce(s.title_id, claims.title_id)
      from claims
      where s.id = any(claims.session_ids) and s.media_item_id is null
    )
    delete from ${detachedWatchState}
    where id in (select id from claims)
    returning id
  `)
  return claimed.rowCount ?? 0
}

/**
 * Park the favorites users had on the titles `titles` selects, a
 * condition on `title`, and on their seasons. Call it in the transaction
 * that deletes them, before the delete.
 */
export async function detachFavorites(tx: Tx, titles: SQL): Promise<void> {
  await tx.execute(sql`
    insert into ${detachedFavorite}
      (user_id, title_kind, keys, season_number, favorited_at)
    select liked.user_id, gone.kind, gone.keys, liked.season_number, liked.created_at
    from (
      select ${title.id} as id, ${title.kind} as kind, ${titleKeys} as keys
      from ${title}
      where ${titles}
    ) as gone
    cross join lateral (
      select user_id, null::int as season_number, created_at
      from ${favorite} where title_id = gone.id
      union all
      select user_id, season_number, created_at
      from ${favoriteSeason} where title_id = gone.id
    ) as liked
    where cardinality(gone.keys) > 0
  `)
}

/**
 * Give the titles `scope` selects, a condition on `title`, the parked
 * favorites of a title of their kind that shares a key with them. Each
 * parked row goes to one title, the newest. Returns how many found one.
 */
export async function reattachFavorites(scope: SQL): Promise<number> {
  const [parked] = await db
    .select({ id: detachedFavorite.id })
    .from(detachedFavorite)
    .limit(1)
  if (!parked) return 0
  const claimed = await db.execute(sql`
    with live as (
      select ${title.id} as id, ${title.kind} as kind,
        ${title.createdAt} as created_at, ${titleKeys} as keys
      from ${title}
      where ${scope}
    ),
    claims as (
      select distinct on (d.id)
        d.id, d.user_id, live.id as title_id, d.season_number, d.favorited_at
      from ${detachedFavorite} as d
      join live on d.title_kind = live.kind and d.keys && live.keys
      order by d.id, live.created_at desc
    ),
    titles as (
      insert into ${favorite} (user_id, title_id, created_at)
      select distinct on (user_id, title_id) user_id, title_id, favorited_at
      from claims
      where season_number is null
      order by user_id, title_id, favorited_at
      on conflict (user_id, title_id) do nothing
    ),
    seasons as (
      insert into ${favoriteSeason} (user_id, title_id, season_number, created_at)
      select distinct on (user_id, title_id, season_number)
        user_id, title_id, season_number, favorited_at
      from claims
      where season_number is not null
      order by user_id, title_id, season_number, favorited_at
      on conflict (user_id, title_id, season_number) do nothing
    )
    delete from ${detachedFavorite}
    where id in (select id from claims)
    returning id
  `)
  return claimed.rowCount ?? 0
}

/** Drop parked state and favorites that didn't come back in time. */
export async function forgetDetachedWatchState(): Promise<void> {
  const before = new Date(Date.now() - DETACHED_DAYS * 24 * 60 * 60_000)
  await db
    .delete(detachedWatchState)
    .where(lt(detachedWatchState.detachedAt, before))
  await db
    .delete(detachedFavorite)
    .where(lt(detachedFavorite.detachedAt, before))
}
