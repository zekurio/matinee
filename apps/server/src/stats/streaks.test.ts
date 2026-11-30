import assert from "node:assert/strict"
import test from "node:test"

// stats modules transitively import db.ts -> env.ts, which validates DATABASE_URL.
process.env.DATABASE_URL ??= "postgres://matinee@localhost/matinee"

const { watchedPercentage } = await import("./library")
const { normalizeCustomBounds, planBuckets } = await import("./range")
const { computeStreaks } = await import("./streaks")

test("computeStreaks tracks active streaks ending today or yesterday and clips longest to window", () => {
  assert.deepEqual(computeStreaks([], "2026-06-15"), {
    currentStreak: 0,
    longestStreak: 0,
  })

  // Active streak ending today (3 days) and an older 5-day streak.
  const days = [
    "2026-05-01",
    "2026-05-02",
    "2026-05-03",
    "2026-05-04",
    "2026-05-05",
    "2026-06-13",
    "2026-06-14",
    "2026-06-15",
  ]
  assert.deepEqual(computeStreaks(days, "2026-06-15"), {
    currentStreak: 3,
    longestStreak: 5,
  })

  // Still active if last play was yesterday (today hasn't ended yet).
  assert.deepEqual(computeStreaks(["2026-06-13", "2026-06-14"], "2026-06-15"), {
    currentStreak: 2,
    longestStreak: 2,
  })

  // Broken if last play was 2 days ago.
  assert.deepEqual(computeStreaks(["2026-06-12", "2026-06-13"], "2026-06-15"), {
    currentStreak: 0,
    longestStreak: 2,
  })

  // Window clipping limits longestStreak to the selected window while currentStreak stays global.
  assert.deepEqual(
    computeStreaks(days, "2026-06-15", {
      firstDay: "2026-06-01",
      lastDay: "2026-06-30",
    }),
    { currentStreak: 3, longestStreak: 3 },
  )
})

test("normalizeCustomBounds and planBuckets support custom spans and Year-in-Review", () => {
  // Swapped bounds are normalized cleanly.
  assert.deepEqual(
    normalizeCustomBounds({
      range: "30d",
      from: "2025-12-31",
      to: "2025-01-01",
    }),
    { from: "2025-01-01", to: "2025-12-31" },
  )

  // Short 10-day custom window uses daily buckets.
  const shortPlan = planBuckets(
    { range: "30d", from: "2026-03-01", to: "2026-03-10" },
    "2026-06-15",
    "2026-03-01",
  )
  assert.equal(shortPlan.unit, "day")
  assert.equal(shortPlan.starts.length, 10)
  assert.equal(shortPlan.starts[0], "2026-03-01")
  assert.equal(shortPlan.starts.at(-1), "2026-03-10")

  // Year-in-Review (365 days <= WEEKLY_UP_TO) uses weekly buckets across the whole calendar year.
  const yearPlan = planBuckets(
    { range: "all", from: "2025-01-01", to: "2025-12-31" },
    "2026-06-15",
    "2025-02-01",
  )
  assert.equal(yearPlan.unit, "week")
  assert.ok(yearPlan.starts.length >= 52 && yearPlan.starts.length <= 54)
  assert.equal(yearPlan.starts[0], "2024-12-30")
  assert.equal(yearPlan.starts.at(-1), "2025-12-29")

  // Multi-year custom span (> 731 days) switches to monthly buckets.
  const multiYearPlan = planBuckets(
    { range: "all", from: "2023-01-01", to: "2025-12-31" },
    "2026-06-15",
    "2023-01-01",
  )
  assert.equal(multiYearPlan.unit, "month")
  assert.equal(multiYearPlan.starts.length, 36)
  assert.equal(multiYearPlan.starts[0], "2023-01-01")
  assert.equal(multiYearPlan.starts.at(-1), "2025-12-01")
})

test("watchedPercentage rounds to 1 decimal and handles empty libraries", () => {
  assert.equal(watchedPercentage(0, 0), 0)
  assert.equal(watchedPercentage(5, 10), 50)
  assert.equal(watchedPercentage(3, 7), 42.9)
  assert.equal(watchedPercentage(12, 10), 100)
})
