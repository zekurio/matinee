import type { Context } from "hono"

/** Readiness probe endpoint for container orchestrators and reverse proxies. */
export const READY_PATH = "/api/ready"

/** Upper bound on how long a health/readiness DB probe may wait. */
export const HEALTH_DB_TIMEOUT_MS = 2_000

/**
 * Run a short database probe bounded by `timeoutMs`. Rejections and timeouts
 * both resolve to `false` without leaking timers or unhandled rejections.
 */
export function checkDatabase(
  query: () => Promise<void>,
  timeoutMs = HEALTH_DB_TIMEOUT_MS,
  onFailure?: (cause?: unknown) => void,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  let timedOut = false
  const check = Promise.resolve()
    .then(query)
    .then(
      () => true,
      (cause) => {
        if (!timedOut) onFailure?.(cause)
        return false
      },
    )
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      timedOut = true
      onFailure?.(new Error(`Database check timed out after ${timeoutMs}ms`))
      resolve(false)
    }, timeoutMs)
    timer.unref?.()
  })
  return Promise.race([check, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer)
  })
}

export type HealthHandlerOptions = {
  checkDb: () => Promise<boolean>
  contract: () => Promise<string>
}

/** Shared handler for `/api/health` and `/api/ready`. */
export function healthHandler(options: HealthHandlerOptions) {
  return async (c: Context) => {
    const [ok, contract] = await Promise.all([
      options.checkDb(),
      options.contract(),
    ])
    c.header("Cache-Control", "no-store")
    return c.json({ ok, contract }, ok ? 200 : 503)
  }
}
