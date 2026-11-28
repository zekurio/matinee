import type { AudioTrack } from "@matinee/contracts"

import { perLocale, tr } from "@/i18n"

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00"
  const s = Math.floor(seconds % 60)
  const m = Math.floor((seconds / 60) % 60)
  const h = Math.floor(seconds / 3600)
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m)
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`
}

// In the interface's language, like the rest of it, but on the viewer's
// own clock: 21:42 where they use 24 hours, 9:42 PM where they don't.
const clock = perLocale(
  (locale) =>
    new Intl.DateTimeFormat(locale, {
      hour: "numeric",
      minute: "2-digit",
      hourCycle: new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
      }).resolvedOptions().hourCycle,
    }),
)

/** The wall-clock time of a moment, like `21:42`. */
export function formatClock(ms: number): string {
  return clock().format(ms)
}

const percents = perLocale(
  (locale) =>
    new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 0,
    }),
)

/** A volume like `0.45` as `45%`, or `45 %` where that's the custom. */
export function formatPercent(fraction: number): string {
  return percents().format(fraction)
}

const delays = perLocale(
  (locale) =>
    new Intl.NumberFormat(locale, {
      signDisplay: "exceptZero",
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }),
)

/** A subtitle delay in milliseconds, like `+0.3 s`, `-1.5 s`, or `0.0 s`. */
export function formatDelay(ms: number): string {
  return tr("player.subtitles.delayValue", {
    seconds: delays().format(ms / 1000),
  })
}

/**
 * `E-AC-3 · 5.1`, `AAC · Stereo`, from the server's detail, which leaves
 * out what the track's title says, with a count no layout fits in the
 * viewer's words.
 */
export function audioDetail(track: AudioTrack): string | undefined {
  const { format, layout, channels } = track.detail
  const parts = [
    format,
    layout ??
      (channels === null ? null : tr("media.channels", { count: channels })),
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(" · ") : undefined
}

export function formatBitrate(bits: number): string {
  return bits >= 1_000_000
    ? tr("player.bitrate.mbps", { value: Math.round(bits / 100_000) / 10 })
    : tr("player.bitrate.kbps", { value: Math.round(bits / 1000) })
}
