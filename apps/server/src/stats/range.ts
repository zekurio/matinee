import {
  DEFAULT_PLAYBACK_RULES,
  type ActivityCell,
  type StatsBucket,
  type StatsRange,
  type StatsUnit,
} from "@matinee/contracts"
import { playbackSession } from "@matinee/db"
import { and, eq, type SQL, type SQLWrapper, sql } from "drizzle-orm"

import { db } from "../db"
import { playCountFor, watchedSum } from "./sql"

/** Fixed range preset, optionally overridden by explicit YYYY-MM-DD bounds. */
export type DateWindow = {
  range: StatsRange
  from?: string
  to?: string
}

const RANGE_DAYS = new Map<StatsRange, number>([
  ["7d", 7],
  ["30d", 30],
  ["90d", 90],
  ["365d", 365],
])

// "All time", a year, and custom spans start at the first day with data and
// switch to longer buckets past these spans, in days.
const MIN_DAYS = 7
const DAILY_UP_TO = 92
const WEEKLY_UP_TO = 731

const zones = new Map<string, boolean>()

/** The zone, if Postgres knows it as well as the browser did. Else UTC. */
export async function knownZone(zone: string): Promise<string> {
  if (zone === "UTC") return zone
  let known = zones.get(zone)
  if (known === undefined) {
    const result = await db.execute(
      sql`select 1 from pg_timezone_names where name = ${zone} limit 1`,
    )
    known = result.rows.length > 0
    zones.set(zone, known)
  }
  return known ? zone : "UTC"
}

/** Ordered custom YYYY-MM-DD bounds. */
export type CustomBounds = {
  from?: string
  to?: string
}

/** Normalize optional custom `from` / `to` bounds so `from <= to`. */
export function normalizeCustomBounds(window: DateWindow): CustomBounds {
  const { from, to } = window
  if (from && to && from > to) return { from: to, to: from }
  return { from, to }
}

/** Whether a window uses explicit calendar bounds rather than a preset range. */
export function hasCustomBounds(window: DateWindow): boolean {
  return window.from !== undefined || window.to !== undefined
}

/** When the session started, on the clock of `zone`. */
function localStart(zone: string): SQL {
  return sql`(${playbackSession.startedAt} at time zone ${zone})`
}

/** Plays that have a day, which anything over time needs. */
export const dated = sql`${playbackSession.precision} <> 'none'`

/** Plays with their hour too, for when in the day watching happens. */
const timed = sql`${playbackSession.precision} = 'time'`

/**
 * `time` falls inside `window`: either custom inclusive `[from, to]` days in
 * `zone`, or the rolling preset `range` ending now. Undefined for all time.
 */
export function timeWindow(
  time: SQLWrapper,
  window: DateWindow,
  zone: string,
): SQL | undefined {
  if (hasCustomBounds(window)) {
    const { from, to } = normalizeCustomBounds(window)
    const lower = from
      ? sql`${time} >= ((${from}::date)::timestamp at time zone ${zone})`
      : undefined
    const upper = to
      ? sql`${time} < (((${to}::date + 1)::timestamp) at time zone ${zone})`
      : undefined
    return and(lower, upper)
  }
  return sinceStart(time, window.range, zone)
}

/**
 * Sessions in the window, and of one profile if given. A play without a day
 * belongs to no bounded window, only all time.
 */
export function scopeOf(
  window: DateWindow,
  zone: string,
  profileId: string | undefined,
): SQL | undefined {
  const bounds = timeWindow(playbackSession.startedAt, window, zone)
  return and(
    bounds ? and(bounds, dated) : undefined,
    profileId === undefined
      ? undefined
      : eq(playbackSession.profileId, profileId),
  )
}

/**
 * `time` falls in the range: from midnight in the zone, `days - 1` days
 * before today. Undefined for all time.
 */
export function sinceStart(
  time: SQLWrapper,
  range: StatsRange,
  zone: string,
): SQL | undefined {
  const days = RANGE_DAYS.get(range)
  return days
    ? sql`${time} >= (${rangeStartDay(days, zone)} at time zone ${zone})`
    : undefined
}

/** Midnight of the range's first day, on the clock of `zone`. */
function rangeStartDay(days: number, zone: string): SQL {
  return sql`(date_trunc('day', now() at time zone ${zone}) - make_interval(days => ${days - 1}))`
}

/** The window's first day as a date in `zone`; -infinity for unbounded start. */
export function rangeFirstDay(window: DateWindow, zone: string): SQL {
  if (hasCustomBounds(window)) {
    const { from } = normalizeCustomBounds(window)
    return from ? sql`${from}::date` : sql`'-infinity'::date`
  }
  const days = RANGE_DAYS.get(window.range)
  return days ? sql`${rangeStartDay(days, zone)}::date` : sql`'-infinity'::date`
}

/** The window's last day as a date in `zone`; infinity for unbounded end. */
export function rangeLastDay(window: DateWindow): SQL {
  if (hasCustomBounds(window)) {
    const { to } = normalizeCustomBounds(window)
    return to ? sql`${to}::date` : sql`'infinity'::date`
  }
  return sql`'infinity'::date`
}

/** A YYYY-MM-DD day as a UTC date, for calendar math. */
function dayDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`)
}

function dayString(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addDays(day: string, days: number): string {
  const date = dayDate(day)
  date.setUTCDate(date.getUTCDate() + days)
  return dayString(date)
}

/** Inclusive YYYY-MM-DD day range bounds for streak math. */
export type DayBounds = {
  firstDay?: string
  lastDay?: string
}

/** Resolve `[firstDay, lastDay]` bounds as `YYYY-MM-DD` strings for streak math. */
export function dayRangeBounds(window: DateWindow, today: string): DayBounds {
  if (hasCustomBounds(window)) {
    const { from, to } = normalizeCustomBounds(window)
    return { firstDay: from, lastDay: to }
  }
  const days = RANGE_DAYS.get(window.range)
  return days ? { firstDay: addDays(today, -(days - 1)) } : {}
}

/** The first day of the bucket holding `day`, as Postgres's date_trunc. */
function bucketOf(day: string, unit: StatsUnit): string {
  if (unit === "day") return day
  if (unit === "month") return `${day.slice(0, 7)}-01`
  // ISO weeks start on Monday.
  const weekday = (dayDate(day).getUTCDay() + 6) % 7
  return addDays(day, -weekday)
}

function nextBucket(start: string, unit: StatsUnit): string {
  if (unit === "day") return addDays(start, 1)
  if (unit === "week") return addDays(start, 7)
  const date = dayDate(start)
  date.setUTCMonth(date.getUTCMonth() + 1)
  return dayString(date)
}

function unitFor(window: DateWindow, spanDays: number): StatsUnit {
  if (
    !hasCustomBounds(window) &&
    window.range !== "all" &&
    window.range !== "365d"
  ) {
    return "day"
  }
  if (spanDays <= DAILY_UP_TO) return "day"
  return spanDays <= WEEKLY_UP_TO ? "week" : "month"
}

/**
 * The bucket length and every bucket's first day, from the window's first day
 * through its last day. `first` is the earliest day with data, where all time
 * and a year start. Custom date windows span `[from, to]` directly (defaulting
 * missing `from` to `first` and missing `to` to `today`). Days are YYYY-MM-DD.
 */
export function planBuckets(window: DateWindow, today: string, first: string) {
  let from: string
  let end: string

  if (hasCustomBounds(window)) {
    const custom = normalizeCustomBounds(window)
    end = custom.to ?? today
    from = custom.from ?? (first < end ? first : end)
    if (from > end) [from, end] = [end, from]
  } else {
    end = today
    const days = RANGE_DAYS.get(window.range)
    const weekAgo = addDays(today, -(MIN_DAYS - 1))
    const rangeStart = days ? addDays(today, -(days - 1)) : undefined
    const earliest = first < weekAgo ? first : weekAgo
    from =
      rangeStart === undefined
        ? earliest
        : window.range === "365d" && earliest > rangeStart
          ? earliest
          : rangeStart
  }

  const spanDays =
    (dayDate(end).getTime() - dayDate(from).getTime()) / 86_400_000 + 1
  const unit = unitFor(window, spanDays)
  const starts: string[] = []
  const last = bucketOf(end, unit)
  for (
    let start = bucketOf(from, unit);
    start <= last;
    start = nextBucket(start, unit)
  ) {
    starts.push(start)
  }
  return { unit, starts }
}

/** Today, YYYY-MM-DD on the clock of `zone`. */
export function todayIn(zone: string): SQL<string> {
  return sql<string>`to_char(now() at time zone ${zone}, 'YYYY-MM-DD')`
}

/**
 * Watch time per bucket, from the window's first day through its last day.
 * Plays without a date count in all-time totals but have no bucket.
 */
export async function bucketsOf(
  window: DateWindow,
  zone: string,
  where: SQL | undefined,
  playMinSeconds = DEFAULT_PLAYBACK_RULES.playMinSeconds,
): Promise<{ unit: StatsUnit; buckets: StatsBucket[] }> {
  const local = localStart(zone)
  const [span] = await db
    .select({
      first: sql<string>`to_char(coalesce(min(${local}), now() at time zone ${zone}), 'YYYY-MM-DD')`,
      today: todayIn(zone),
    })
    .from(playbackSession)
    .where(and(where, dated))
  const today = span?.today ?? dayString(new Date())
  const { unit, starts } = planBuckets(window, today, span?.first ?? today)

  const rows = await db
    .select({
      start: sql<string>`to_char(date_trunc(${unit}, ${local}), 'YYYY-MM-DD')`,
      watchSeconds: watchedSum(),
      plays: playCountFor(playMinSeconds),
    })
    .from(playbackSession)
    .where(and(where, dated))
    .groupBy(sql`1`)
  const byStart = new Map(rows.map((row) => [row.start, row]))
  return {
    unit,
    buckets: starts.map(
      (start) => byStart.get(start) ?? { start, watchSeconds: 0, plays: 0 },
    ),
  }
}

/** Watch time by weekday and hour, of plays whose hour is known. */
export async function activityOf(
  zone: string,
  where: SQL | undefined,
): Promise<ActivityCell[]> {
  const local = localStart(zone)
  const rows = await db
    .select({
      weekday: sql<number>`extract(isodow from ${local})::int`.mapWith(Number),
      hour: sql<number>`extract(hour from ${local})::int`.mapWith(Number),
      watchSeconds: watchedSum(),
    })
    .from(playbackSession)
    .where(and(where, timed))
    .groupBy(sql`1, 2`)
  return rows.filter((row) => row.watchSeconds > 0)
}
