import { randomUUID } from "node:crypto"
import { mkdir, readFile, rm } from "node:fs/promises"
import { join } from "node:path"

import { env } from "../env"
import { log } from "../log"
import { saveLocalArtwork } from "./artwork"
import { runProcess } from "./process"

const CAPTURE_TIMEOUT_MS = 30_000
const tmpDir = join(env.dataDir, "artwork")

/**
 * Timestamp (seconds) for fallback frame grabbing: 10% of `durationSeconds`,
 * or 10 seconds when duration is unknown or under 100s (and scaled back for
 * very short clips so ffmpeg never seeks past EOF).
 */
export function frameCaptureSeekSeconds(
  durationSeconds: number | null,
): number {
  if (
    durationSeconds === null ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return 10
  }
  if (durationSeconds < 12) {
    return Math.max(0, Math.round(durationSeconds * 0.1 * 100) / 100)
  }
  if (durationSeconds < 100) return 10
  return Math.round(durationSeconds * 0.1 * 100) / 100
}

async function runFfmpegCapture(
  args: string[],
  outPath: string,
  signal?: AbortSignal,
): Promise<Uint8Array | null> {
  await mkdir(tmpDir, { recursive: true })
  try {
    await runProcess({
      name: "ffmpeg",
      command: env.MATINEE_FFMPEG_PATH,
      args: ["-hide_banner", "-loglevel", "error", ...args, "-y", outPath],
      timeoutMs: CAPTURE_TIMEOUT_MS,
      signal,
      priority: 10,
    })
    const buf = await readFile(outPath).catch(() => null)
    return buf && buf.byteLength > 0 ? new Uint8Array(buf) : null
  } finally {
    await rm(outPath, { force: true }).catch(() => null)
  }
}

/**
 * Extract an embedded cover-art stream (`attached_pic === 1`) via ffmpeg and
 * save it into the artwork cache. Returns the artwork id, or null on failure.
 */
export async function extractAttachedPic(
  filePath: string,
  streamIndex: number,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!Number.isInteger(streamIndex) || streamIndex < 0) return null
  const outPath = join(tmpDir, `attached-${randomUUID()}.jpg`)
  try {
    const bytes = await runFfmpegCapture(
      [
        "-i",
        filePath,
        "-map",
        `0:${streamIndex}`,
        "-frames:v",
        "1",
        "-c:v",
        "mjpeg",
        "-q:v",
        "2",
      ],
      outPath,
      signal,
    )
    if (!bytes) return null
    return await saveLocalArtwork(bytes, "embedded")
  } catch (cause) {
    if (signal?.aborted) throw cause
    log.debug(`Couldn't extract embedded cover art from ${filePath}`, cause)
    return null
  }
}

/**
 * Grab a single JPEG frame from a video file at 10% of `durationSeconds` (or
 * 10s when duration is unknown/short), retrying at 0s if seeking past EOF on
 * an unprobed short clip, and store it in Matinee's artwork cache.
 */
export async function captureVideoFrame(
  filePath: string,
  durationSeconds: number | null,
  signal?: AbortSignal,
): Promise<string | null> {
  const seek = frameCaptureSeekSeconds(durationSeconds)
  const attempts = seek > 0 ? [seek, 0] : [0]
  for (const timestamp of attempts) {
    const outPath = join(tmpDir, `frame-${randomUUID()}.jpg`)
    try {
      const bytes = await runFfmpegCapture(
        [
          "-ss",
          timestamp.toFixed(2),
          "-i",
          filePath,
          "-map",
          "0:V:0",
          "-frames:v",
          "1",
          "-vf",
          "scale='min(iw,1280)':-2",
          "-q:v",
          "3",
        ],
        outPath,
        signal,
      )
      if (!bytes) continue
      return await saveLocalArtwork(bytes, "frame")
    } catch (cause) {
      if (signal?.aborted) throw cause
      if (timestamp === attempts.at(-1)) {
        log.debug(`Couldn't capture fallback frame from ${filePath}`, cause)
      }
    }
  }
  return null
}
