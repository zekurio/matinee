import assert from "node:assert/strict"
import test from "node:test"

import {
  findNextUp,
  type NextUpCandidate,
  type NextUpCursor,
  pathDepth,
  pickNextUp,
  UNNUMBERED_POSITION,
} from "./next-up"

function item(
  id: string,
  seasonNumber: number | null,
  episodeNumber: number | null,
  relativePath: string,
  completed: boolean | null = null,
): NextUpCandidate {
  return { id, seasonNumber, episodeNumber, relativePath, completed }
}

function comparePosition(a: NextUpCursor, b: NextUpCursor): number {
  const sa = a.seasonNumber ?? UNNUMBERED_POSITION
  const sb = b.seasonNumber ?? UNNUMBERED_POSITION
  if (sa !== sb) return sa - sb
  const ea = a.episodeNumber ?? UNNUMBERED_POSITION
  const eb = b.episodeNumber ?? UNNUMBERED_POSITION
  if (ea !== eb) return ea - eb
  const da = pathDepth(a.relativePath)
  const db = pathDepth(b.relativePath)
  if (da !== db) return da - db
  if (a.relativePath !== b.relativePath) {
    return a.relativePath < b.relativePath ? -1 : 1
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** In-memory simulator of the keyset-paginated `filesAfter` SQL query. */
function pagedSource(all: readonly NextUpCandidate[], showSpecials = true) {
  const ordered = [...all]
    .filter((row) => showSpecials || row.seasonNumber !== 0)
    .sort(comparePosition)
  let calls = 0
  const fetchPage = async (cursor: NextUpCursor, limit: number) => {
    calls++
    return ordered
      .filter((row) => comparePosition(row, cursor) > 0)
      .slice(0, limit)
  }
  return {
    fetchPage,
    get calls() {
      return calls
    },
  }
}

test("pathDepth counts folder separators to match SQL episodeOrder", () => {
  assert.equal(pathDepth("Loose.mkv"), 0)
  assert.equal(pathDepth("Show/Clip.mkv"), 1)
  assert.equal(pathDepth("Show/Season 1/S01E01.mkv"), 2)
})

test("skips more than 10 already-watched episodes after lastFinished", async () => {
  const last = item("e1", 1, 1, "Show/Season 1/S01E01.mkv", true)
  const rest: NextUpCandidate[] = []
  for (let ep = 2; ep <= 16; ep++) {
    const code = String(ep).padStart(2, "0")
    rest.push(item(`e${ep}`, 1, ep, `Show/Season 1/S01E${code}.mkv`, true))
  }
  const target = item("e17", 1, 17, "Show/Season 1/S01E17.mkv", null)
  const all = [last, ...rest, target]

  assert.equal(pickNextUp(last, [...rest, target])?.id, "e17")

  // Works across multiple small pages without any 10-row cutoff.
  const small = pagedSource(all)
  const foundSmall = await findNextUp(last, small.fetchPage, { pageSize: 5 })
  assert.equal(foundSmall?.id, "e17")
  assert.equal(small.calls, 4)

  // Also spans past the default 50-row page size cleanly.
  const many: NextUpCandidate[] = [last]
  for (let ep = 2; ep <= 65; ep++) {
    const code = String(ep).padStart(2, "0")
    many.push(item(`m${ep}`, 1, ep, `Show/Season 1/S01E${code}.mkv`, true))
  }
  many.push(item("m66", 1, 66, "Show/Season 1/S01E66.mkv", null))
  const large = pagedSource(many)
  const foundLarge = await findNextUp(last, large.fetchPage)
  assert.equal(foundLarge?.id, "m66")
  assert.equal(large.calls, 2)
})

test("skips more than 10 alternate-version files of lastFinished and watched episodes", async () => {
  const last = item("e1-v00", 1, 1, "Show/Season 1/S01E01 - v00.mkv", true)
  const files: NextUpCandidate[] = [last]

  // 12 unwatched alternate versions of the already-finished episode S01E01.
  for (let v = 1; v <= 12; v++) {
    const tag = String(v).padStart(2, "0")
    files.push(
      item(`e1-v${tag}`, 1, 1, `Show/Season 1/S01E01 - v${tag}.mkv`, null),
    )
  }

  // 5 watched episodes (S01E02..S01E06) with 3 versions each (15 files), where
  // only the last version is marked completed.
  for (let ep = 2; ep <= 6; ep++) {
    const code = String(ep).padStart(2, "0")
    files.push(
      item(`e${ep}-1080`, 1, ep, `Show/Season 1/S01E${code} - 1080p.mkv`, null),
      item(`e${ep}-2160`, 1, ep, `Show/Season 1/S01E${code} - 2160p.mkv`, null),
      item(
        `e${ep}-remux`,
        1,
        ep,
        `Show/Season 1/S01E${code} - remux.mkv`,
        true,
      ),
    )
  }
  files.push(
    item("e7-1080", 1, 7, "Show/Season 1/S01E07 - 1080p.mkv", null),
    item("e7-2160", 1, 7, "Show/Season 1/S01E07 - 2160p.mkv", null),
  )

  const source = pagedSource(files)
  const next = await findNextUp(last, source.fetchPage, { pageSize: 4 })
  assert.equal(next?.id, "e7-1080")
})

test("handles alternate versions of an episode split across a page boundary", async () => {
  const last = item("e1", 1, 1, "Show/Season 1/S01E01.mkv", true)

  // Page size 3: page 1 returns [e2-a(null), e2-b(null), e2-c(null)] and
  // page 2 returns [e2-d(true), e3(null)]. Must wait for e2-d and skip S01E02.
  const watchedAcrossBoundary = pagedSource([
    last,
    item("e2-a", 1, 2, "Show/Season 1/S01E02 - a.mkv", null),
    item("e2-b", 1, 2, "Show/Season 1/S01E02 - b.mkv", null),
    item("e2-c", 1, 2, "Show/Season 1/S01E02 - c.mkv", null),
    item("e2-d", 1, 2, "Show/Season 1/S01E02 - d.mkv", true),
    item("e3", 1, 3, "Show/Season 1/S01E03.mkv", null),
  ])
  assert.equal(
    (await findNextUp(last, watchedAcrossBoundary.fetchPage, { pageSize: 3 }))
      ?.id,
    "e3",
  )

  // Same boundary, except e2-d is in progress (completed: false): must return
  // null (Continue Watching owns S01E02), NOT jump ahead to S01E03.
  const inProgressAcrossBoundary = pagedSource([
    last,
    item("e2-a", 1, 2, "Show/Season 1/S01E02 - a.mkv", null),
    item("e2-b", 1, 2, "Show/Season 1/S01E02 - b.mkv", null),
    item("e2-c", 1, 2, "Show/Season 1/S01E02 - c.mkv", null),
    item("e2-d", 1, 2, "Show/Season 1/S01E02 - d.mkv", false),
    item("e3", 1, 3, "Show/Season 1/S01E03.mkv", null),
  ])
  assert.equal(
    await findNextUp(last, inProgressAcrossBoundary.fetchPage, { pageSize: 3 }),
    null,
  )

  // Same boundary, all versions of S01E02 unstarted: picks the first version.
  const unwatchedAcrossBoundary = pagedSource([
    last,
    item("e2-a", 1, 2, "Show/Season 1/S01E02 - a.mkv", null),
    item("e2-b", 1, 2, "Show/Season 1/S01E02 - b.mkv", null),
    item("e2-c", 1, 2, "Show/Season 1/S01E02 - c.mkv", null),
    item("e2-d", 1, 2, "Show/Season 1/S01E02 - d.mkv", null),
    item("e3", 1, 3, "Show/Season 1/S01E03.mkv", null),
  ])
  assert.equal(
    (await findNextUp(last, unwatchedAcrossBoundary.fetchPage, { pageSize: 3 }))
      ?.id,
    "e2-a",
  )
})

test("stops immediately when the next non-completed episode is in progress", async () => {
  const last = item("e1", 1, 1, "Show/Season 1/S01E01.mkv", true)
  const files: NextUpCandidate[] = [
    last,
    item("e2", 1, 2, "Show/Season 1/S01E02.mkv", false),
  ]
  for (let ep = 3; ep <= 25; ep++) {
    const code = String(ep).padStart(2, "0")
    files.push(item(`e${ep}`, 1, ep, `Show/Season 1/S01E${code}.mkv`, null))
  }
  const source = pagedSource(files)
  const next = await findNextUp(last, source.fetchPage, { pageSize: 5 })
  assert.equal(next, null)
  assert.equal(source.calls, 1)
})

test("respects showSpecials and unnumbered files", async () => {
  const s0e1 = item("s0e1", 0, 1, "Show/Specials/S00E01.mkv", true)
  const s0e2 = item("s0e2", 0, 2, "Show/Specials/S00E02.mkv", null)
  const s1e1 = item("s1e1", 1, 1, "Show/Season 1/S01E01.mkv", null)

  assert.equal(
    pickNextUp(s0e1, [s0e2, s1e1], { showSpecials: true })?.id,
    "s0e2",
  )
  assert.equal(
    pickNextUp(s0e1, [s0e2, s1e1], { showSpecials: false })?.id,
    "s1e1",
  )

  // Unnumbered files stand alone and skip past >10 watched entries.
  const firstClip = item("c01", null, null, "Show/Clip 01.mkv", true)
  const clips: NextUpCandidate[] = [firstClip]
  for (let i = 2; i <= 14; i++) {
    const tag = String(i).padStart(2, "0")
    clips.push(item(`c${tag}`, null, null, `Show/Clip ${tag}.mkv`, true))
  }
  clips.push(item("c15", null, null, "Show/Clip 15.mkv", null))
  const clipSource = pagedSource(clips)
  assert.equal(
    (await findNextUp(firstClip, clipSource.fetchPage, { pageSize: 4 }))?.id,
    "c15",
  )

  // Returns null when every file after lastFinished is completed.
  const doneSource = pagedSource(clips.slice(0, -1))
  assert.equal(
    await findNextUp(firstClip, doneSource.fetchPage, { pageSize: 4 }),
    null,
  )
})

test("rewatching an earlier episode of a completed show advances Next Up", async () => {
  const originalWatch = new Date("2025-01-01T20:00:00Z")
  const rewatchE1 = new Date("2026-06-10T20:00:00Z")
  const rewatchE2 = new Date("2026-06-11T20:00:00Z")

  const ep = (
    id: string,
    num: number,
    completedAt: Date,
    rewatching = false,
  ): NextUpCandidate => ({
    id,
    seasonNumber: 1,
    episodeNumber: num,
    relativePath: `Show/Season 1/S01E0${num}.mkv`,
    completed: true,
    completedAt,
    rewatching,
  })

  const e1 = ep("e1", 1, rewatchE1)
  const e2 = ep("e2", 2, originalWatch)
  const e3 = ep("e3", 3, originalWatch)

  // Finishing S01E01 on a rewatch queues S01E02 because S01E02 was completed earlier.
  const source = pagedSource([e1, e2, e3])
  const next = await findNextUp(e1, source.fetchPage, {
    rewatchAfter: rewatchE1,
  })
  assert.equal(next?.id, "e2")

  // Fallback mode triggers rewatch scan automatically when every subsequent episode is already completed.
  const viaFallback = await findNextUp(e1, source.fetchPage, {
    rewatchFallback: rewatchE1,
  })
  assert.equal(viaFallback?.id, "e2")

  // Pausing S01E02 mid-rewatch gives ownership to Continue Watching (returns null, does NOT skip to S01E03).
  const midRewatchSource = pagedSource([
    e1,
    ep("e2", 2, originalWatch, true),
    e3,
  ])
  assert.equal(
    await findNextUp(e1, midRewatchSource.fetchPage, {
      rewatchAfter: rewatchE1,
    }),
    null,
  )

  // If S01E02 was ALREADY rewatched more recently than S01E01, skip S01E02 and surface S01E03.
  const e2AlreadyRewatched = pagedSource([e1, ep("e2", 2, rewatchE2), e3])
  assert.equal(
    (
      await findNextUp(e1, e2AlreadyRewatched.fetchPage, {
        rewatchAfter: rewatchE1,
      })
    )?.id,
    "e3",
  )

  // Rewatching the final episode of the show returns null.
  assert.equal(
    await findNextUp(e3, pagedSource([e1, e2, e3]).fetchPage, {
      rewatchAfter: rewatchE2,
    }),
    null,
  )
})
