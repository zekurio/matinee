import { type Accessor, createEffect, createMemo } from "solid-js"

import { findMoov, fmp4MimeCandidates } from "./fmp4-mime"

/** A fragmented MP4 stream to play. A new `attempt` loads it again. */
export type StreamSource = { url: string; attempt: number }

export type StreamOptions = {
  video: () => HTMLVideoElement | undefined
  source: Accessor<StreamSource | null>
  /**
   * Pending target inside the stream (such as `seekOnLoad`), so the buffer
   * keeps reading past it before throttling.
   */
  target: () => number | null
  /** Called once this attempt is attached to the `<video>` element. */
  onAttach: (attempt: number | null) => void
  /** Called after new data is buffered or the stream reaches EOF. */
  onBuffered: (eof: boolean) => void
  /** Called on a fatal network or decode error, with a `MediaError` code. */
  onError: (code: number) => void
}

// Keep enough buffered ahead for smooth playback and instant forward skips,
// and enough behind for instant skip-back without respawning ffmpeg.
const BUFFER_AHEAD_S = 45
const BUFFER_LOW_S = 30
const BUFFER_BEHIND_S = 60
const EVICT_MARGIN_S = 15
// Safety cap while waiting for the initial `ftyp` + `moov` boxes.
const MAX_INIT_BYTES = 4 * 1024 * 1024

declare global {
  interface Window {
    ManagedMediaSource?: typeof MediaSource
  }
}

function mediaSourceCtor(): {
  Ctor: typeof MediaSource
  managed: boolean
} | null {
  const managed = window.ManagedMediaSource
  if ("MediaSource" in window) {
    return { Ctor: MediaSource, managed: false }
  }
  if (managed) {
    return { Ctor: managed, managed: true }
  }
  return null
}

function concatBytes(
  chunks: readonly Uint8Array<ArrayBuffer>[],
  total: number,
): Uint8Array<ArrayBuffer> {
  if (chunks.length === 1 && chunks[0]) return chunks[0]
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.length
  }
  return merged
}

/** End of the buffered range covering `anchor`, else the furthest buffered end. */
function bufferedAheadEnd(el: HTMLVideoElement, anchor: number): number {
  const { buffered } = el
  if (buffered.length === 0) return 0
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) <= anchor + 0.5 && anchor <= buffered.end(i)) {
      return buffered.end(i)
    }
  }
  return buffered.end(buffered.length - 1)
}

function isQuotaError(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "QuotaExceededError"
}

function waitForUpdateEnd(
  sb: SourceBuffer,
  signal: AbortSignal,
): Promise<void> {
  if (!sb.updating || signal.aborted) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      sb.removeEventListener("updateend", onDone)
      sb.removeEventListener("error", onErr)
      signal.removeEventListener("abort", onDone)
    }
    const onDone = () => {
      cleanup()
      resolve()
    }
    const onErr = () => {
      cleanup()
      reject(new Error("SourceBuffer update failed"))
    }
    sb.addEventListener("updateend", onDone)
    sb.addEventListener("error", onErr)
    signal.addEventListener("abort", onDone, { once: true })
  })
}

async function removeRange(
  sb: SourceBuffer,
  start: number,
  end: number,
  signal: AbortSignal,
): Promise<void> {
  if (end <= start || signal.aborted) return
  await waitForUpdateEnd(sb, signal)
  if (signal.aborted) return
  sb.remove(start, end)
  await waitForUpdateEnd(sb, signal)
}

function waitForBufferNeed(
  el: HTMLVideoElement,
  target: () => number | null,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      const pending = target()
      const anchor = Math.max(el.currentTime, pending ?? 0)
      const end = bufferedAheadEnd(el, anchor)
      if (
        signal.aborted ||
        (pending !== null && end < pending) ||
        end - anchor < BUFFER_LOW_S
      ) {
        cleanup()
        resolve()
      }
    }
    const events = ["timeupdate", "seeking", "waiting"] as const
    const cleanup = () => {
      for (const name of events) el.removeEventListener(name, check)
      signal.removeEventListener("abort", check)
    }
    for (const name of events) el.addEventListener(name, check)
    signal.addEventListener("abort", check, { once: true })
    check()
  })
}

function waitForPlayheadMove(
  el: HTMLVideoElement,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      el.removeEventListener("timeupdate", done)
      el.removeEventListener("seeking", done)
      signal.removeEventListener("abort", done)
      resolve()
    }
    el.addEventListener("timeupdate", done, { once: true })
    el.addEventListener("seeking", done, { once: true })
    signal.addEventListener("abort", done, { once: true })
  })
}

/**
 * Plays a fragmented MP4 stream (`/api/media/:id/play`) through Media Source
 * Extensions so the browser treats its buffered range as seekable and lands
 * seeks (including `seekOnLoad` after a keyframe snap) on the exact frame.
 * Falls back to setting `<video src>` directly when MSE is unavailable or
 * rejects the stream's codecs.
 */
export function useStream(options: StreamOptions) {
  const { video, source, target, onAttach, onBuffered, onError } = options
  const current = createMemo(source, {
    equals: (a, b) => a?.url === b?.url && a?.attempt === b?.attempt,
  })

  createEffect(current, (playing) => {
    const el = video()
    if (!el || !playing) {
      onAttach(null)
      return
    }
    const { url, attempt } = playing
    const mse = mediaSourceCtor()
    if (!mse) {
      el.src = url
      onAttach(attempt)
      return () => {
        if (el.getAttribute("src") === url) el.removeAttribute("src")
        onAttach(null)
      }
    }

    const abort = new AbortController()
    const { signal } = abort
    const ms = new mse.Ctor()
    let blobUrl: string | null = null
    let fellBack = false

    const detachMse = () => {
      if (mse.managed) {
        if (el.srcObject === ms) el.srcObject = null
      } else if (blobUrl !== null && el.getAttribute("src") === blobUrl) {
        el.removeAttribute("src")
      }
      if (blobUrl !== null) {
        URL.revokeObjectURL(blobUrl)
        blobUrl = null
      }
    }

    const fallbackToNative = () => {
      if (signal.aborted || fellBack) return
      fellBack = true
      abort.abort()
      detachMse()
      el.src = url
      onAttach(attempt)
    }

    const opened = new Promise<void>((resolve) => {
      const done = () => {
        ms.removeEventListener("sourceopen", done)
        signal.removeEventListener("abort", done)
        resolve()
      }
      ms.addEventListener("sourceopen", done, { once: true })
      signal.addEventListener("abort", done, { once: true })
    })

    if (mse.managed) {
      el.disableRemotePlayback = true
      el.removeAttribute("src")
      el.srcObject = ms
    } else {
      el.srcObject = null
      blobUrl = URL.createObjectURL(ms)
      el.src = blobUrl
    }
    onAttach(attempt)

    const appendChunk = async (
      sb: SourceBuffer,
      chunk: Uint8Array<ArrayBuffer>,
    ) => {
      let retried = false
      while (!signal.aborted) {
        await waitForUpdateEnd(sb, signal)
        if (signal.aborted || ms.readyState !== "open") return
        try {
          sb.appendBuffer(chunk)
          await waitForUpdateEnd(sb, signal)
          return
        } catch (cause) {
          if (signal.aborted || ms.readyState !== "open") return
          if (!isQuotaError(cause)) throw cause
          const keepAnchor = Math.min(
            el.currentTime,
            target() ?? el.currentTime,
          )
          const start = el.buffered.length > 0 ? el.buffered.start(0) : 0
          const trimTo = keepAnchor - 2
          if (trimTo - start > 1) {
            await removeRange(sb, start, trimTo, signal)
            continue
          }
          if (retried) {
            await waitForPlayheadMove(el, signal)
            continue
          }
          retried = true
        }
      }
    }

    const evictBehind = async (sb: SourceBuffer) => {
      if (
        signal.aborted ||
        ms.readyState !== "open" ||
        el.buffered.length === 0
      )
        return
      const start = el.buffered.start(0)
      const keepAnchor = Math.min(el.currentTime, target() ?? el.currentTime)
      const trimTo = keepAnchor - BUFFER_BEHIND_S
      if (trimTo - start >= EVICT_MARGIN_S) {
        await removeRange(sb, start, trimTo, signal)
      }
    }

    const pump = async () => {
      let response: Response
      try {
        response = await fetch(url, { signal, credentials: "same-origin" })
      } catch {
        if (!signal.aborted) onError(MediaError.MEDIA_ERR_NETWORK)
        return
      }
      if (signal.aborted) return
      if (!response.ok || !response.body) {
        onError(
          response.status >= 500
            ? MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
            : MediaError.MEDIA_ERR_NETWORK,
        )
        return
      }

      const reader = response.body.getReader()
      try {
        // Buffer until the complete `ftyp` + `moov` init segment arrives so we
        // know the exact RFC 6381 codecs for `addSourceBuffer`.
        const initChunks: Uint8Array<ArrayBuffer>[] = []
        let initBytes = 0
        let merged: Uint8Array<ArrayBuffer> | null = null
        let moov = null
        while (!moov) {
          const { done, value } = await reader.read()
          if (signal.aborted) return
          if (done) {
            onError(MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED)
            return
          }
          initChunks.push(value)
          initBytes += value.length
          if (initBytes > MAX_INIT_BYTES) {
            void reader.cancel().catch(() => {})
            fallbackToNative()
            return
          }
          merged = concatBytes(initChunks, initBytes)
          moov = findMoov(merged)
        }
        if (!merged) return

        const mime = fmp4MimeCandidates(merged, moov).find((candidate) =>
          mse.Ctor.isTypeSupported(candidate),
        )
        if (!mime) {
          void reader.cancel().catch(() => {})
          fallbackToNative()
          return
        }

        await opened
        if (signal.aborted || ms.readyState !== "open") return

        const sb = ms.addSourceBuffer(mime)
        await appendChunk(sb, merged)
        if (signal.aborted) return
        onBuffered(false)

        while (!signal.aborted) {
          const anchor = Math.max(el.currentTime, target() ?? 0)
          const end = bufferedAheadEnd(el, anchor)
          if (end - anchor >= BUFFER_AHEAD_S && (target() ?? 0) <= end) {
            await waitForBufferNeed(el, target, signal)
            if (signal.aborted) return
          }
          const { done, value } = await reader.read()
          if (signal.aborted) return
          if (done) {
            await waitForUpdateEnd(sb, signal)
            if (!signal.aborted && ms.readyState === "open" && !el.error) {
              ms.endOfStream()
              onBuffered(true)
            }
            return
          }
          await appendChunk(sb, value)
          if (signal.aborted) return
          await evictBehind(sb)
          if (signal.aborted) return
          onBuffered(false)
        }
      } catch (cause) {
        if (signal.aborted) return
        const code =
          cause instanceof TypeError
            ? MediaError.MEDIA_ERR_NETWORK
            : MediaError.MEDIA_ERR_DECODE
        onError(code)
      } finally {
        void reader.cancel().catch(() => {})
      }
    }

    void pump()

    return () => {
      abort.abort()
      detachMse()
      if (fellBack && el.getAttribute("src") === url) {
        el.removeAttribute("src")
      }
      onAttach(null)
    }
  })
}
