import type { GrowthScale } from "@matinee/contracts"

/*
 * The scales of the statistics charts. Both clients draw them, so the
 * server works them out once and they come out the same height on each.
 */

const NICE_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]

/**
 * The smallest round number at or above `value`, for the top of a scale:
 * 1, 1.5, 2, 2.5, 3, 4, 5, 6, or 8 times a power of ten.
 */
export function niceCeiling(value: number): number {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const step = NICE_STEPS.find((s) => s * magnitude >= value) ?? 10
  return step * magnitude
}

/**
 * The top of the watch-time chart, in seconds, for its fullest bucket:
 * whole minutes up to an hour, then hours.
 */
export function watchScaleTop(peakSeconds: number): number {
  const minutes = Math.ceil(peakSeconds / 60)
  if (minutes <= 60) return niceCeiling(Math.max(minutes, 1)) * 60
  return niceCeiling(minutes / 60) * 3600
}

/**
 * The growth chart's scale for its file counts. The libraries only grow
 * by a little of what they hold in most ranges, so from zero the line
 * would run flat along the top. The scale starts a step under the lowest
 * count instead, unless that is near zero anyway.
 */
export function growthScale(counts: number[]): GrowthScale {
  const max = Math.max(0, ...counts)
  const min = Math.min(max, ...counts)
  const fromZero = { bottom: 0, top: Math.ceil(niceCeiling(max)) }
  const step = Math.ceil(niceCeiling(Math.max(max - min, max / 50, 1) / 4))
  const bottom = Math.max(0, (Math.floor(min / step) - 1) * step)
  const top = (Math.floor(max / step) + 1) * step
  return bottom < top / 4 ? fromZero : { bottom, top }
}

/** `part` of `total`, 0 to 1, and 0 when there's no total. */
export function shareOf(part: number, total: number): number {
  if (total <= 0 || part <= 0) return 0
  return Math.min(1, part / total)
}
