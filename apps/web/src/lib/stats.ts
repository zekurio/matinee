import {
  PLAYBACK_QUALITIES,
  type PlaybackMethod,
  type PlaybackQuality,
  type StatsRange,
  type StatsUnit,
} from "@matinee/contracts"

import { formatBitrate } from "@/components/player-format"
import { perLocale, tr } from "@/i18n"

import { formatMonth } from "./format"

/** What the range chips say. */
export function rangeName(range: StatsRange): string {
  return tr(`stats.range.${range}`)
}

/** How a sentence ends for the range: "in the last 30 days". */
export function rangePhrase(range: StatsRange): string {
  return tr(`stats.period.${range}`)
}

/** The visitor's time zone, so days and hours match their clock. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
}

export function methodName(method: PlaybackMethod): string {
  return tr(`stats.method.${method}`)
}

/**
 * `1080p, 10 Mbps` for `1080p-10`; `Original` copies the video. The one
 * name a quality has, in settings, statistics, and a party's health, as
 * the app's `playbackQualityPreset` words it.
 */
export function qualityName(quality: PlaybackQuality): string {
  const preset = PLAYBACK_QUALITIES.find((entry) => entry.id === quality)
  if (!preset) return tr("playback.quality.original")
  return tr("playback.quality.preset", {
    height: String(preset.height),
    bitrate: formatBitrate(preset.bitrate),
  })
}

/** A bucket's first day, at noon so no time zone moves it. */
function bucketDate(start: string): Date {
  return new Date(`${start}T12:00:00`)
}

const axisDays = perLocale(
  (locale) =>
    new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }),
)

/** Under a bar: "Nov 5", or "Nov 2025" for months. */
export function bucketAxisLabel(start: string, unit: StatsUnit): string {
  const date = bucketDate(start)
  return unit === "month" ? formatMonth(date) : axisDays().format(date)
}

const longMonths = perLocale(
  (locale) =>
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }),
)

// A day, with its weekday for a day's bucket and its year outside this one.
const dayFormats = perLocale((locale) => {
  const make = (weekday: boolean, year: boolean) =>
    new Intl.DateTimeFormat(locale, {
      weekday: weekday ? "short" : undefined,
      month: "short",
      day: "numeric",
      year: year ? "numeric" : undefined,
    })
  return {
    day: make(true, false),
    dayOtherYear: make(true, true),
    week: make(false, false),
    weekOtherYear: make(false, true),
  }
})

/** A bucket in full: "Wed, Nov 5", "Week of Nov 3", "November 2025". */
export function bucketName(start: string, unit: StatsUnit): string {
  const date = bucketDate(start)
  if (unit === "month") return longMonths().format(date)
  const otherYear = date.getFullYear() !== new Date().getFullYear()
  const formats = dayFormats()
  if (unit === "day") {
    return (otherYear ? formats.dayOtherYear : formats.day).format(date)
  }
  const day = (otherYear ? formats.weekOtherYear : formats.week).format(date)
  return tr("stats.bucket.week", { date: day })
}

/** ISO weekdays, 1 to 7. */
export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

const weekdayFormats = perLocale((locale) => ({
  long: new Intl.DateTimeFormat(locale, { weekday: "long" }),
  short: new Intl.DateTimeFormat(locale, { weekday: "short" }),
}))

/** "Monday", or "Mon" when `short`, for ISO weekday 1. */
export function weekdayName(weekday: number, width: "long" | "short"): string {
  // January 2024 starts on a Monday, so its day numbers are ISO weekdays.
  return weekdayFormats()[width].format(new Date(2024, 0, weekday, 12))
}

const hours = perLocale(
  (locale) => new Intl.DateTimeFormat(locale, { hour: "numeric" }),
)

/** "9 PM" for 21. */
export function hourName(hour: number): string {
  return hours().format(new Date(2000, 0, 1, hour))
}
