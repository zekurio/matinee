import assert from "node:assert/strict"
import test from "node:test"

import { Queue, type QueueDefinition } from "./queue"

type Job = { key: string; value: string }

function makeQueue<P, R>(
  overrides: Partial<QueueDefinition<P, R>> &
    Pick<QueueDefinition<P, R>, "run" | "key">,
) {
  return new Queue<P, R>({
    id: "media-probe",
    name: "Test",
    description: "Test queue",
    concurrency: 1,
    label: (payload) => overrides.key(payload),
    ...overrides,
  })
}

test("deduplicates concurrent jobs by key and merges waiting payloads", async () => {
  const gates = new Map<string, PromiseWithResolvers<string>>()
  const started: Job[] = []
  const queue = makeQueue<Job, string>({
    concurrency: 1,
    key: (job) => job.key,
    merge: (waiting, incoming) => ({
      key: waiting.key,
      value: `${waiting.value}+${incoming.value}`,
    }),
    run: (job) => {
      started.push(job)
      const gate = Promise.withResolvers<string>()
      gates.set(job.key, gate)
      return gate.promise
    },
  })

  // Active key deduplication: two callers share one run.
  const a1 = queue.run({ key: "a", value: "1" })
  const a2 = queue.run({ key: "a", value: "2" })
  // Waiting key merges payloads into one execution.
  const b1 = queue.run({ key: "b", value: "x" })
  const b2 = queue.run({ key: "b", value: "y" })

  await Promise.resolve()
  assert.equal(started.length, 1)
  gates.get("a")?.resolve("done-a")
  assert.deepEqual(await Promise.all([a1, a2]), ["done-a", "done-a"])

  await Promise.resolve()
  assert.deepEqual(started[1], { key: "b", value: "x+y" })
  gates.get("b")?.resolve("done-b")
  assert.deepEqual(await Promise.all([b1, b2]), ["done-b", "done-b"])
  await queue.stop()
})

test("joinsRunning: false schedules a follow-up run after the active job finishes", async () => {
  const runs: string[] = []
  const first = Promise.withResolvers<string>()
  const queue = makeQueue<Job, string>({
    concurrency: 1,
    key: (job) => job.key,
    joinsRunning: () => false,
    run: (job) => {
      runs.push(job.value)
      return runs.length === 1
        ? first.promise
        : Promise.resolve(`ok:${job.value}`)
    },
  })

  const p1 = queue.run({ key: "scan", value: "first" })
  const p2 = queue.run({ key: "scan", value: "second" })
  await Promise.resolve()
  assert.deepEqual(runs, ["first"])

  first.resolve("ok:first")
  assert.equal(await p1, "ok:first")
  assert.equal(await p2, "ok:second")
  assert.deepEqual(runs, ["first", "second"])
  await queue.stop()
})

test("priority lanes run high ahead of normal/low and promote waiting jobs without double-running", async () => {
  const order: string[] = []
  const queue = makeQueue<string, string>({
    concurrency: 1,
    key: (k) => k,
    run: async (k) => {
      order.push(k)
      return k
    },
  })

  queue.pause()
  const low = queue.run("low", { priority: "low" })
  const normal = queue.run("normal", { priority: "normal" })
  // Promote `low` to `high`; it must overtake `normal` and only execute once.
  const promoted = queue.run("low", { priority: "high" })
  const high = queue.run("high", { priority: "high" })

  queue.resume()
  await Promise.all([low, normal, promoted, high])
  assert.deepEqual(order, ["low", "high", "normal"])
  await queue.stop()
})

test("remembers failures for retryAfterMs and drops matching waiting jobs on fatal errors", async () => {
  let attempts = 0
  const queue = makeQueue<string, string>({
    concurrency: 1,
    key: (k) => k,
    retryAfterMs: 60_000,
    fatal: (cause) =>
      cause instanceof Error && cause.message === "offline"
        ? { message: "Provider offline", drop: (k) => k.startsWith("net:") }
        : null,
    run: async (k) => {
      attempts++
      if (k === "net:1") throw new Error("offline")
      return k
    },
  })

  queue.pause()
  const p1 = queue.run("net:1")
  const p2 = queue.run("net:2")
  const local = queue.run("local:1")
  queue.resume()

  await assert.rejects(p1, /offline/)
  await assert.rejects(p2, /offline/)
  assert.equal(await local, "local:1")
  assert.equal(queue.hasFailed("net:1"), true)
  // Remembered failure rejects immediately without running again.
  const before = attempts
  await assert.rejects(queue.run("net:1"), /offline/)
  assert.equal(attempts, before)
  await queue.stop()
})

test("stop rejects waiting jobs and aborts running jobs cleanly", async () => {
  let aborted = false
  const running = Promise.withResolvers<void>()
  const queue = makeQueue<string, void>({
    concurrency: 1,
    key: (k) => k,
    run: (_k, { signal }) =>
      new Promise<void>((_resolve, reject) => {
        running.resolve()
        signal.addEventListener("abort", () => {
          aborted = true
          reject(new DOMException("Cancelled", "AbortError"))
        })
      }),
  })

  const active = queue.run("active")
  const waiting = queue.run("waiting")
  await running.promise

  await queue.stop()
  assert.equal(aborted, true)
  await assert.rejects(active, { name: "AbortError" })
  await assert.rejects(waiting, { name: "AbortError" })
  await assert.rejects(queue.run("after-stop"), { name: "AbortError" })
})
