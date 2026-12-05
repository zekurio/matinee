import { createReadStream } from "node:fs"
import { Readable } from "node:stream"

/**
 * Convert a Node byte `Readable` (no string encoding) to a Web `ReadableStream`.
 * Centralizes the single boundary cast between Node's `Readable.toWeb` typing
 * and Web Fetch `Response` bodies.
 */
export function toByteStream(stream: Readable): ReadableStream<Uint8Array> {
  // SAFETY: A Node Readable without an encoding yields Buffers, which are Uint8Arrays.
  return Readable.toWeb(stream) as ReadableStream<Uint8Array>
}

/** Open a file on disk as a Web `ReadableStream<Uint8Array>`. */
export function fileByteStream(path: string): ReadableStream<Uint8Array> {
  return toByteStream(createReadStream(path))
}
