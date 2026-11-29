import assert from "node:assert/strict"
import test from "node:test"

import { HEALTH_PATH } from "@matinee/contracts"
import { Hono } from "hono"

import { checkDatabase, healthHandler, READY_PATH } from "./health"

test("healthHandler returns 200 on /api/health and /api/ready when database is reachable", async () => {
  const app = new Hono()
  const handler = healthHandler({
    checkDb: () => checkDatabase(async () => {}),
    contract: async () => "deadbeef01234567",
  })
  app.get(HEALTH_PATH, handler)
  app.get(READY_PATH, handler)

  for (const path of [HEALTH_PATH, READY_PATH]) {
    const response = await app.request(path)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("cache-control"), "no-store")
    assert.deepEqual(await response.json(), {
      ok: true,
      contract: "deadbeef01234567",
    })
  }
})

test("healthHandler returns 503 when the database query fails", async () => {
  const failures: unknown[] = []
  const app = new Hono()
  const handler = healthHandler({
    checkDb: () =>
      checkDatabase(
        async () => {
          throw new Error("ECONNREFUSED")
        },
        100,
        (cause) => failures.push(cause),
      ),
    contract: async () => "deadbeef01234567",
  })
  app.get(HEALTH_PATH, handler)
  app.get(READY_PATH, handler)

  const response = await app.request(READY_PATH)
  assert.equal(response.status, 503)
  assert.equal(response.headers.get("cache-control"), "no-store")
  assert.deepEqual(await response.json(), {
    ok: false,
    contract: "deadbeef01234567",
  })
  assert.equal(failures.length, 1)
  assert.ok(failures[0] instanceof Error)
  assert.match(failures[0].message, /ECONNREFUSED/)
})

test("checkDatabase times out hung probes and swallows late rejections", async () => {
  const failures: unknown[] = []
  const deferred = Promise.withResolvers<void>()

  const ok = await checkDatabase(
    () => deferred.promise,
    25,
    (cause) => failures.push(cause),
  )

  assert.equal(ok, false)
  assert.equal(failures.length, 1)
  assert.ok(failures[0] instanceof Error)
  assert.match(failures[0].message, /timed out/)

  // Rejecting after timeout must not trigger a duplicate callback or unhandled rejection.
  deferred.reject(new Error("late failure"))
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(failures.length, 1)
})
