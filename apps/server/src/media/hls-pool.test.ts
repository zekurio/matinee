import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import type { EncodeSpec } from "./hls-encode"
import { createHlsPool, playlist, type HlsProcess } from "./hls-pool"

type FakeRun = {
  runId: number
  start: number
  dir: string
  killed: boolean
  exited: boolean
  process: HlsProcess
  finish: (code: number | null) => void
  writeSegment: (segment: number) => Promise<void>
}

function makeFakeRun(
  start: number,
  dir: string,
  runId: number,
  autoCloseOnKill = true,
): FakeRun {
  const emitter = new EventEmitter()
  let written = 0
  const run: FakeRun = {
    runId,
    start,
    dir,
    killed: false,
    exited: false,
    process: {
      stdin: null,
      stderr: null,
      kill() {
        if (run.killed || run.exited) return
        run.killed = true
        if (autoCloseOnKill) {
          queueMicrotask(() => run.finish(null))
        }
      },
      on(event, listener) {
        emitter.on(event, listener)
      },
      once(event, listener) {
        emitter.once(event, listener)
      },
    },
    finish(code) {
      if (run.exited) return
      run.exited = true
      emitter.emit("close", code)
    },
    async writeSegment(segment) {
      await writeFile(join(dir, `${segment}.m4s`), `seg-${segment}`)
      if (written === 0) {
        await writeFile(join(dir, `init-${runId}.mp4`), `init-${runId}`)
      }
      written++
      const lines = ["#EXTM3U", "#EXT-X-VERSION:7"]
      for (let i = 0; i < written; i++) {
        lines.push("#EXTINF:3.000000,", `${start + i}.m4s`)
      }
      await writeFile(join(dir, `run-${runId}.m3u8`), `${lines.join("\n")}\n`)
    },
  }
  return run
}

function makeSpec(key: string, segmentCount = 40): EncodeSpec {
  return {
    key,
    mode: "transcode",
    itemId: "00000000-0000-4000-8000-000000000001",
    relativePath: "Movies/Example.mkv",
    segmentSeconds: 3,
    targetDuration: 3,
    segments: null,
    segmentCount,
    durationSeconds: segmentCount * 3,
    plan: {
      method: "transcode",
      audioConverted: false,
      videoCodec: "h264",
      audioCodec: "aac",
      videoEncoder: "libx264",
      hardwareEncoding: false,
      hardwareDecoding: false,
      toneMapper: null,
      audioEncoder: null,
      quality: "720p-4",
    },
    pauseKeys: false,
    args: (start, dir, runId) => [String(start), dir, String(runId)],
  }
}

async function createTestHarness(options?: {
  autoCloseOnKill?: boolean
  failureBackoffMs?: number
}) {
  const root = await mkdtemp(join(tmpdir(), "matinee-hls-test-"))
  const spawned: FakeRun[] = []
  let maxConcurrentLive = 0
  const pool = createHlsPool({
    transcodeDir: () => root,
    ffmpegPath: () => "ffmpeg",
    settings: async () => ({
      throttleDelaySeconds: 180,
      enableThrottling: false,
      enableSegmentDeletion: false,
      segmentKeepSeconds: 60,
    }),
    trackStream: () => () => {},
    addEncodeSeconds: async () => {},
    warn: () => {},
    cacheHours: () => 24,
    cacheGb: () => 10,
    spawnRun: (_command, args) => {
      const start = Number(args[0])
      const dir = args[1] ?? root
      const runId = Number(args[2])
      const fake = makeFakeRun(
        start,
        dir,
        runId,
        options?.autoCloseOnKill ?? true,
      )
      spawned.push(fake)
      const liveCount = spawned.filter((r) => !r.killed && !r.exited).length
      if (liveCount > maxConcurrentLive) maxConcurrentLive = liveCount
      return fake.process
    },
    timings: {
      tickMs: 50,
      waitPollMs: 10,
      orphanMs: 500,
      closedGraceMs: 50,
      failureBackoffMs: options?.failureBackoffMs ?? 10_000,
      segmentWaitMs: 2_000,
    },
  })
  return {
    root,
    pool,
    spawned,
    maxConcurrentLive: () => maxConcurrentLive,
    cleanup: async () => {
      pool.stopEncodes()
      await rm(root, { recursive: true, force: true })
    },
  }
}

test("aborted segment requests do not disturb or kill an active seek run", async () => {
  const h = await createTestHarness()
  try {
    const job = await h.pool.openJob(makeSpec("a".repeat(32)))
    const watcher = { key: "session-1", owner: null }

    const activeAbort = new AbortController()
    const activePromise = h.pool.segmentPath(
      job,
      20,
      watcher,
      activeAbort.signal,
    )
    assert.equal(h.spawned.length, 1)
    const activeRun = h.spawned[0]!
    assert.equal(activeRun.start, 20)

    // An older request that was already aborted on the client arrives late.
    const staleAbort = new AbortController()
    staleAbort.abort()
    const staleResult = await h.pool.segmentPath(
      job,
      5,
      watcher,
      staleAbort.signal,
    )
    assert.equal(staleResult, null)
    assert.equal(h.spawned.length, 1)
    assert.equal(activeRun.killed, false)

    await activeRun.writeSegment(20)
    const resolved = await activePromise
    assert.equal(resolved, join(job.dir, "20.m4s"))
  } finally {
    await h.cleanup()
  }
})

test("rapid seeks kill the previous unshared run before spawning the next one", async () => {
  const h = await createTestHarness()
  try {
    const job = await h.pool.openJob(makeSpec("b".repeat(32)))
    const viewerA = { key: "session-a", owner: null }
    const viewerB = { key: "session-b", owner: null }

    const aborts: AbortController[] = []
    const requests: Promise<string | null>[] = []
    for (const seg of [0, 10, 20, 30]) {
      aborts.at(-1)?.abort()
      const ac = new AbortController()
      aborts.push(ac)
      requests.push(h.pool.segmentPath(job, seg, viewerA, ac.signal))
    }

    // Only one live run should ever exist for a single rapidly seeking viewer.
    assert.equal(h.spawned.length, 4)
    assert.equal(h.maxConcurrentLive(), 1)
    assert.equal(h.spawned[0]!.killed, true)
    assert.equal(h.spawned[1]!.killed, true)
    assert.equal(h.spawned[2]!.killed, true)
    assert.equal(h.spawned[3]!.killed, false)

    // A second viewer joins run 30; when viewer A seeks away, run 30 stays alive.
    const bAbort = new AbortController()
    const bPromise = h.pool.segmentPath(job, 30, viewerB, bAbort.signal)
    const aFinalAbort = new AbortController()
    aborts.at(-1)?.abort()
    const aFinalPromise = h.pool.segmentPath(
      job,
      15,
      viewerA,
      aFinalAbort.signal,
    )
    assert.equal(h.spawned[3]!.killed, false)
    assert.equal(h.spawned.length, 5)

    await h.spawned[3]!.writeSegment(30)
    await h.spawned[4]!.writeSegment(15)
    assert.equal(await bPromise, join(job.dir, "30.m4s"))
    assert.equal(await aFinalPromise, join(job.dir, "15.m4s"))
    await Promise.all(requests)
  } finally {
    await h.cleanup()
  }
})

test("re-seeking to the same segment uses unique run files so old cleanup cannot break the new run", async () => {
  const h = await createTestHarness({ autoCloseOnKill: false })
  try {
    const job = await h.pool.openJob(makeSpec("c".repeat(32)))
    const watcher = { key: "session-1", owner: null }

    // 1. Seek to segment 10 (run 1), then away to 25 (kills run 1, close delayed),
    // then immediately back to 10 (spawns run 3 with a fresh runId).
    const a1 = new AbortController()
    const p1 = h.pool.segmentPath(job, 10, watcher, a1.signal)
    const run1 = h.spawned[0]!
    assert.equal(run1.start, 10)

    a1.abort()
    const a2 = new AbortController()
    const p2 = h.pool.segmentPath(job, 25, watcher, a2.signal)
    assert.equal(run1.killed, true)

    a2.abort()
    const a3 = new AbortController()
    const p3 = h.pool.segmentPath(job, 10, watcher, a3.signal)
    const run3 = h.spawned[2]!
    assert.equal(run3.start, 10)
    assert.notEqual(run3.runId, run1.runId)

    // Run 3 writes segment 10 & its init/playlist, then delayed run 1 closes and cleans up.
    await run3.writeSegment(10)
    run1.finish(null)
    h.spawned[1]!.finish(null)

    assert.equal(await p3, join(job.dir, "10.m4s"))
    assert.equal(
      await h.pool.initPath(job, watcher, a3.signal),
      join(job.dir, "init.mp4"),
    )
    await Promise.all([p1, p2])
  } finally {
    await h.cleanup()
  }
})

test("clean EOF past the last frame updates job.end without triggering failure backoff", async () => {
  const h = await createTestHarness({ failureBackoffMs: 60_000 })
  try {
    const job = await h.pool.openJob(makeSpec("d".repeat(32), 40))
    const watcher = { key: "session-1", owner: null }

    // Seek to final segment 39 where ffmpeg finds no frames and exits cleanly with 0.
    const aTail = new AbortController()
    const tailPromise = h.pool.segmentPath(job, 39, watcher, aTail.signal)
    const tailRun = h.spawned[0]!
    tailRun.finish(0)
    assert.equal(await tailPromise, null)
    assert.equal(job.end, 38)
    assert.equal(job.failedAt, 0)

    // Seeking back to an earlier segment succeeds immediately (no 60s backoff).
    const aBack = new AbortController()
    const backPromise = h.pool.segmentPath(job, 10, watcher, aBack.signal)
    assert.equal(h.spawned.length, 2)
    await h.spawned[1]!.writeSegment(10)
    assert.equal(await backPromise, join(job.dir, "10.m4s"))
  } finally {
    await h.cleanup()
  }
})

test("seeking into an already-completed tail stops the replaced run immediately", async () => {
  const h = await createTestHarness()
  try {
    const job = await h.pool.openJob(makeSpec("e".repeat(32), 5))
    const watcher = { key: "session-1", owner: null }

    const a1 = new AbortController()
    const p1 = h.pool.segmentPath(job, 0, watcher, a1.signal)
    const run1 = h.spawned[0]!

    // Mark segment 4 (the final segment) already present on disk.
    await writeFile(join(job.dir, "4.m4s"), "seg-4")
    job.done.add(4)

    a1.abort()
    const a2 = new AbortController()
    const path = await h.pool.segmentPath(job, 4, watcher, a2.signal)
    assert.equal(path, join(job.dir, "4.m4s"))
    assert.equal(run1.killed, true)
    await p1
  } finally {
    await h.cleanup()
  }
})

test("remux playlist emits exact keyframe durations and steps back across <0.25s GOPs", async () => {
  const h = await createTestHarness()
  try {
    const segments = [
      { start: 0, duration: 5 },
      { start: 5, duration: 5 },
      { start: 10, duration: 0.125 },
      { start: 10.125, duration: 4.875 },
      { start: 15, duration: 5 },
    ]
    const spec: EncodeSpec = {
      ...makeSpec("f".repeat(32), segments.length),
      mode: "remux",
      segmentSeconds: 4,
      targetDuration: 5,
      segments,
      durationSeconds: 20,
    }
    const job = await h.pool.openJob(spec)
    const m3u8 = playlist(job, "audio=1&quality=original")
    assert.ok(m3u8.includes("#EXT-X-TARGETDURATION:5"))
    assert.ok(m3u8.includes("#EXTINF:0.125000,"))
    assert.ok(m3u8.includes("#EXTINF:4.875000,"))

    // Segment 1 is already cached; requesting segment 2 (0.125s GOP) steps
    // ffmpeg back to segment 1 without enforce() killing it before writing 2.
    await writeFile(join(job.dir, "1.m4s"), "seg-1")
    job.done.add(1)
    const watcher = { key: "session-1", owner: null }
    const ac = new AbortController()
    const promise = h.pool.segmentPath(job, 2, watcher, ac.signal)
    assert.equal(h.spawned.length, 1)
    const run = h.spawned[0]!
    assert.equal(run.start, 1)
    await run.writeSegment(1)
    await run.writeSegment(2)
    assert.equal(await promise, join(job.dir, "2.m4s"))
    assert.equal(run.killed, false)
  } finally {
    await h.cleanup()
  }
})
