import { argon2, randomBytes, timingSafeEqual } from "node:crypto"

/*
 * Password hashing using Node 24's built-in Argon2id (`node:crypto`), encoded
 * in the standard PHC string format:
 *
 *   $argon2id$v=19$m=65536,t=3,p=1$<salt_b64>$<hash_b64>
 *
 * Parameters follow OWASP's recommended Argon2id baseline (64 MiB memory,
 * 3 iterations, parallelism 1, 16-byte random salt, 32-byte tag).
 */

const ARGON2_VERSION = 19
const DEFAULT_MEMORY_KIB = 65536
const DEFAULT_PASSES = 3
const DEFAULT_PARALLELISM = 1
const SALT_BYTES = 16
const TAG_LENGTH = 32

const MIN_MEMORY_KIB = 8
const MAX_MEMORY_KIB = 262144
const MIN_PASSES = 1
const MAX_PASSES = 20
const MIN_PARALLELISM = 1
const MAX_PARALLELISM = 8
const MIN_SALT_BYTES = 8
const MAX_SALT_BYTES = 64
const MIN_TAG_BYTES = 16
const MAX_TAG_BYTES = 64

const PHC_PATTERN =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/

type Argon2Params = {
  memory: number
  passes: number
  parallelism: number
  tagLength: number
}

export type ParsedPhcHash = {
  memory: number
  passes: number
  parallelism: number
  salt: Buffer
  hash: Buffer
}

function encodeBase64NoPad(bytes: Buffer): string {
  return bytes.toString("base64").replace(/=+$/, "")
}

function decodeBase64Strict(input: string): Buffer | null {
  const unpadded = input.replace(/=+$/, "")
  const bytes = Buffer.from(unpadded, "base64")
  if (bytes.length === 0 || encodeBase64NoPad(bytes) !== unpadded) return null
  return bytes
}

function deriveArgon2id(
  password: string,
  salt: Buffer,
  params: Argon2Params,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      "argon2id",
      {
        message: password,
        nonce: salt,
        memory: params.memory,
        passes: params.passes,
        parallelism: params.parallelism,
        tagLength: params.tagLength,
      },
      (err, derivedKey) => {
        if (err) reject(err)
        else resolve(derivedKey)
      },
    )
  })
}

/** Parse a PHC-encoded Argon2id hash, returning null when malformed or unsafe. */
export function parsePhcArgon2id(encoded: string): ParsedPhcHash | null {
  const match = PHC_PATTERN.exec(encoded)
  if (!match) return null
  const [, rawMemory, rawPasses, rawParallelism, rawSalt, rawHash] = match
  if (!rawMemory || !rawPasses || !rawParallelism || !rawSalt || !rawHash) {
    return null
  }
  const memory = Number.parseInt(rawMemory, 10)
  const passes = Number.parseInt(rawPasses, 10)
  const parallelism = Number.parseInt(rawParallelism, 10)
  if (
    !Number.isSafeInteger(memory) ||
    !Number.isSafeInteger(passes) ||
    !Number.isSafeInteger(parallelism)
  ) {
    return null
  }
  if (
    memory < MIN_MEMORY_KIB ||
    memory > MAX_MEMORY_KIB ||
    passes < MIN_PASSES ||
    passes > MAX_PASSES ||
    parallelism < MIN_PARALLELISM ||
    parallelism > MAX_PARALLELISM ||
    memory < 8 * parallelism
  ) {
    return null
  }
  const salt = decodeBase64Strict(rawSalt)
  const hash = decodeBase64Strict(rawHash)
  if (
    !salt ||
    !hash ||
    salt.length < MIN_SALT_BYTES ||
    salt.length > MAX_SALT_BYTES ||
    hash.length < MIN_TAG_BYTES ||
    hash.length > MAX_TAG_BYTES
  ) {
    return null
  }
  return { memory, passes, parallelism, salt, hash }
}

/** Hash a plaintext password with Argon2id in PHC format. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTES)
  const hash = await deriveArgon2id(password, salt, {
    memory: DEFAULT_MEMORY_KIB,
    passes: DEFAULT_PASSES,
    parallelism: DEFAULT_PARALLELISM,
    tagLength: TAG_LENGTH,
  })
  return `$argon2id$v=${ARGON2_VERSION}$m=${DEFAULT_MEMORY_KIB},t=${DEFAULT_PASSES},p=${DEFAULT_PARALLELISM}$${encodeBase64NoPad(salt)}$${encodeBase64NoPad(hash)}`
}

/** Verify a plaintext password against a PHC-encoded Argon2id hash. */
export async function verifyPassword(
  password: string,
  encoded: string,
): Promise<boolean> {
  const parsed = parsePhcArgon2id(encoded)
  if (!parsed) return false
  const derived = await deriveArgon2id(password, parsed.salt, {
    memory: parsed.memory,
    passes: parsed.passes,
    parallelism: parsed.parallelism,
    tagLength: parsed.hash.length,
  })
  return (
    derived.length === parsed.hash.length &&
    timingSafeEqual(derived, parsed.hash)
  )
}

let dummyHashPromise: Promise<string> | null = null

function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword(randomBytes(24).toString("base64url"))
  return dummyHashPromise
}

/**
 * Verify `password` against `encoded`, or run a dummy Argon2id verify when
 * `encoded` is null so unknown usernames and passwordless accounts take the
 * same time as real verifications.
 */
export async function verifyPasswordOrDummy(
  password: string,
  encoded: string | null,
): Promise<boolean> {
  if (encoded === null) {
    await verifyPassword(password, await dummyHash())
    return false
  }
  return verifyPassword(password, encoded)
}
