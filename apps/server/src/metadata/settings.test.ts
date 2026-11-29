import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import { parseDirectLookup } from "./direct-id"

process.env.DATABASE_URL ??= "postgres://localhost/matinee-test"
const { describeMetadataSecrets, resolveEnvSecret, resolveMetadataSecrets } =
  await import("./settings")

test("resolveEnvSecret hot-reloads *_FILE secrets on disk and falls back cleanly", () => {
  const dir = mkdtempSync(join(tmpdir(), "matinee-metadata-secrets-"))
  try {
    const keyFile = join(dir, "tmdb_key")
    writeFileSync(keyFile, "first-secret-key\n", "utf8")

    const envMap = {
      MATINEE_TMDB_API_KEY_FILE: keyFile,
      MATINEE_TMDB_API_KEY: "env-fallback-key",
    }

    // *_FILE takes precedence over plain env var.
    assert.equal(
      resolveEnvSecret("MATINEE_TMDB_API_KEY", envMap),
      "first-secret-key",
    )

    // Rotating the secret file on disk is picked up on the next read without restart.
    writeFileSync(keyFile, "  rotated-secret-key \n", "utf8")
    assert.equal(
      resolveEnvSecret("MATINEE_TMDB_API_KEY", envMap),
      "rotated-secret-key",
    )

    // Empty file yields null rather than stale data.
    writeFileSync(keyFile, "   \n", "utf8")
    assert.equal(resolveEnvSecret("MATINEE_TMDB_API_KEY", envMap), null)

    // Missing/unreadable *_FILE returns null without throwing.
    assert.equal(
      resolveEnvSecret("MATINEE_TMDB_API_KEY", {
        MATINEE_TMDB_API_KEY_FILE: join(dir, "missing"),
      }),
      null,
    )

    // Plain env var is used when *_FILE is absent.
    assert.equal(
      resolveEnvSecret("MATINEE_TMDB_API_KEY", {
        MATINEE_TMDB_API_KEY: "  plain-env-key ",
      }),
      "plain-env-key",
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("resolveMetadataSecrets applies saved DB override > *_FILE > env var > none", () => {
  const dir = mkdtempSync(join(tmpdir(), "matinee-metadata-precedence-"))
  try {
    const tvdbFile = join(dir, "tvdb_key")
    writeFileSync(tvdbFile, "file-tvdb-key\n", "utf8")
    const envMap = {
      MATINEE_TMDB_API_KEY: "env-tmdb-key",
      MATINEE_TVDB_API_KEY_FILE: tvdbFile,
      MATINEE_TVDB_PIN: "env-pin",
    }

    const withOverride = resolveMetadataSecrets(
      { tmdbApiKey: "db-tmdb-key", tvdbApiKey: null, tvdbPin: null },
      envMap,
    )
    assert.deepEqual(withOverride.tmdbApiKey, {
      value: "db-tmdb-key",
      source: "saved",
      hasEnv: true,
    })
    assert.deepEqual(withOverride.tvdbApiKey, {
      value: "file-tvdb-key",
      source: "env",
      hasEnv: true,
    })
    assert.deepEqual(withOverride.tvdbPin, {
      value: "env-pin",
      source: "env",
      hasEnv: true,
    })

    // Clearing the DB override falls back to the environment key.
    const cleared = resolveMetadataSecrets(
      { tmdbApiKey: null, tvdbApiKey: null, tvdbPin: null },
      envMap,
    )
    assert.deepEqual(cleared.tmdbApiKey, {
      value: "env-tmdb-key",
      source: "env",
      hasEnv: true,
    })

    // Without DB override or env/file, source is "none".
    const empty = resolveMetadataSecrets(
      { tmdbApiKey: null, tvdbApiKey: null, tvdbPin: null },
      {},
    )
    assert.deepEqual(empty.tmdbApiKey, {
      value: null,
      source: "none",
      hasEnv: false,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("describeMetadataSecrets exposes configuration status without ever leaking secrets", () => {
  const status = describeMetadataSecrets(
    {
      tmdbApiKey: "super-secret-tmdb-value",
      tvdbApiKey: null,
      tvdbPin: "secret-pin-999",
    },
    {
      MATINEE_TVDB_API_KEY: "env-secret-tvdb-value",
    },
  )
  assert.deepEqual(status, {
    tmdbConfigured: true,
    tmdbSource: "saved",
    tmdbHasEnv: false,
    tvdbConfigured: true,
    tvdbSource: "env",
    tvdbHasEnv: true,
    tvdbPinConfigured: true,
    tvdbPinSource: "saved",
    tvdbPinHasEnv: false,
  })
  const serialized = JSON.stringify(status)
  assert.ok(!serialized.includes("super-secret-tmdb-value"))
  assert.ok(!serialized.includes("env-secret-tvdb-value"))
  assert.ok(!serialized.includes("secret-pin-999"))
})

test("parseDirectLookup detects prefixes, URLs, bare IMDb IDs, and numeric queries", () => {
  assert.deepEqual(parseDirectLookup("tmdb:603"), {
    kind: "tmdb",
    id: "603",
    explicit: true,
  })
  assert.deepEqual(parseDirectLookup("  TMDB: 603 "), {
    kind: "tmdb",
    id: "603",
    explicit: true,
  })
  assert.deepEqual(parseDirectLookup("{tmdb-603}"), {
    kind: "tmdb",
    id: "603",
    explicit: true,
  })
  assert.deepEqual(parseDirectLookup("tvdb:81189"), {
    kind: "tvdb",
    id: "81189",
    explicit: true,
  })
  assert.deepEqual(parseDirectLookup("[tvdb-81189]"), {
    kind: "tvdb",
    id: "81189",
    explicit: true,
  })
  assert.deepEqual(parseDirectLookup("imdb:TT0133093"), {
    kind: "imdb",
    id: "tt0133093",
    explicit: true,
  })
  assert.deepEqual(parseDirectLookup("tt0133093"), {
    kind: "imdb",
    id: "tt0133093",
    explicit: true,
  })
  assert.deepEqual(
    parseDirectLookup("https://www.themoviedb.org/movie/603-the-matrix"),
    { kind: "tmdb", id: "603", explicit: true },
  )
  assert.deepEqual(
    parseDirectLookup("https://www.themoviedb.org/tv/1396-breaking-bad"),
    { kind: "tmdb", id: "1396", explicit: true },
  )
  assert.deepEqual(
    parseDirectLookup("https://www.imdb.com/title/tt0133093/?ref_=nv_sr"),
    { kind: "imdb", id: "tt0133093", explicit: true },
  )
  assert.deepEqual(
    parseDirectLookup("https://thetvdb.com/dereferrer/series/81189"),
    { kind: "tvdb", id: "81189", explicit: true },
  )
  // Pure numeric query returns explicit: false so "1917" still runs title search.
  assert.deepEqual(parseDirectLookup("1917"), {
    kind: "numeric",
    id: "1917",
    explicit: false,
  })
  assert.equal(parseDirectLookup("The Matrix"), null)
  assert.equal(parseDirectLookup("2001: A Space Odyssey"), null)
  assert.equal(parseDirectLookup("   "), null)
})
