import { type ChildProcess, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"

import { env } from "../env"
import { ShownError } from "../errors"
import type { Queue } from "../jobs/queue"
import { trackStream } from "../stats/sessions"
import type { MatroskaCommand } from "./download-encode"

const STDERR_LINES = 20

export type MatroskaRunJob = {
  key: string
  label: string
  launch: (signal: AbortSignal) => Promise<void>
}

export type MatroskaStreamContext = {
  id: string
  label: string
  queue: Queue<MatroskaRunJob, void>
  acquireUser: () => void
  releaseUser: () => void
  resolveCommand: () => Promise<MatroskaCommand | null>
}

/** Exits with its code once `child` ends, or rejects when it can't start. */
function exited(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve, reject) => {
    child.once("error", reject)
    child.once("close", resolve)
  })
}

/** Keeps the last lines `child` wrote to stderr in `lines`. */
function keepStderr(child: ChildProcess, lines: string[]): void {
  child.stderr?.setEncoding("utf8")
  child.stderr?.on("data", (chunk: string) => {
    lines.push(...chunk.split("\n").filter((line) => line.trim()))
    lines.splice(0, Math.max(0, lines.length - STDERR_LINES))
  })
}

/**
 * A Matroska download as one stream: ffmpeg from the file to the client,
 * once the queue gives it a slot, with a run of its own for an encoded
 * video. ffmpeg waits while the client is behind, and stops when it goes.
 * It errors, rather than ends, when a run fails, so a client never takes
 * a cut-off file for a whole one. Nothing of it stays on disk, so it
 * can't resume.
 *
 * Null when the queue gave it no slot within `waitMs`: Matroska has
 * nothing to send while it waits, so the request answers that the server
 * is busy instead.
 */
export async function streamMatroskaDownload(
  context: MatroskaStreamContext,
  signal: AbortSignal,
  waitMs: number,
): Promise<ReadableStream<Uint8Array> | null> {
  const key = `${context.id}:${randomUUID()}`
  const children: ChildProcess[] = []
  // True once the queue gives the run its turn, false once it never will.
  const turn = Promise.withResolvers<boolean>()
  let released = false
  const kill = () => {
    for (const child of children) child.kill("SIGKILL")
  }
  const release = () => {
    if (released) return
    released = true
    context.releaseUser()
    kill()
  }
  /** The client left, or stopped waiting: out of the queue too. */
  const leave = () => {
    release()
    context.queue.cancel(key)
    turn.resolve(false)
  }
  context.acquireUser()
  signal.addEventListener("abort", leave, { once: true })

  /** The runs, writing into `controller` until they end. */
  const launch = async (
    controller: ReadableStreamDefaultController<Uint8Array>,
    queueSignal: AbortSignal,
  ): Promise<void> => {
    if (released || queueSignal.aborted) return
    turn.resolve(true)
    const command = await context.resolveCommand()
    if (!command) throw new Error("The download changed.")
    if (released || queueSignal.aborted) return
    const stderr: string[] = []
    const video = command.video
      ? spawn(env.MATINEE_FFMPEG_PATH, command.video, {
          stdio: ["ignore", "pipe", "pipe"],
        })
      : null
    const mux = spawn(env.MATINEE_FFMPEG_PATH, command.mux, {
      stdio: ["pipe", "pipe", "pipe"],
    })
    if (video) children.push(video)
    children.push(mux)
    const untrack = trackStream(null)
    queueSignal.addEventListener("abort", kill, { once: true })
    // The mux run going away ends the pipe; the exit codes tell.
    mux.stdin.on("error", () => {})
    if (video) {
      keepStderr(video, stderr)
      video.stdout.pipe(mux.stdin)
    } else mux.stdin.end()
    keepStderr(mux, stderr)
    mux.stdout.on("data", (chunk: Buffer) => {
      if (released) return
      controller.enqueue(
        new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength),
      )
      // Until the client reads; `pull` carries on.
      if ((controller.desiredSize ?? 1) <= 0) mux.stdout.pause()
    })
    try {
      const [videoCode, muxCode] = await Promise.all([
        video ? exited(video) : Promise.resolve(0),
        exited(mux),
      ])
      if (released) return
      // A video run that broke off leaves the mux run a short input,
      // which it takes for the end.
      if (videoCode !== 0 || muxCode !== 0) {
        throw new ShownError(
          `ffmpeg stopped (exit ${videoCode !== 0 ? videoCode : muxCode}).`,
          { cause: new Error(stderr.join("\n")) },
        )
      }
      release()
      controller.close()
    } finally {
      untrack()
      queueSignal.removeEventListener("abort", kill)
      kill()
    }
  }

  const stream = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        context.queue
          .run({
            key,
            label: context.label,
            launch: (queueSignal) => launch(controller, queueSignal),
          })
          .catch((cause: unknown) => {
            turn.resolve(false)
            if (released) return
            release()
            controller.error(cause)
          })
      },
      pull() {
        for (const child of children) child.stdout?.resume()
      },
      cancel: leave,
    },
    // About a megabyte of ffmpeg's 64 KiB reads.
    new CountQueuingStrategy({ highWaterMark: 16 }),
  )
  const timer = setTimeout(() => turn.resolve(false), waitMs)
  const started = await turn.promise
  clearTimeout(timer)
  if (started) return stream
  leave()
  return null
}
