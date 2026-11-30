import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

import {
  discoverLocalArtwork,
  importLocalArtwork,
  type LocalMediaFile,
} from "./local-artwork"

// Minimal valid JPEG and PNG headers for testing sniff/import.
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
])

async function withTempRoots(
  fn: (roots: { library: string; outside: string }) => Promise<void>,
): Promise<void> {
  const base = await mkdtemp(join(tmpdir(), "matinee-local-art-"))
  const library = join(base, "library")
  const outside = join(base, "outside")
  await mkdir(library, { recursive: true })
  await mkdir(outside, { recursive: true })
  try {
    await fn({ library, outside })
  } finally {
    await rm(base, { recursive: true, force: true })
  }
}

test("discoverLocalArtwork finds movie poster, backdrop, and logo with expected priority", async () => {
  await withTempRoots(async ({ library }) => {
    const movieDir = join(library, "The Matrix (1999)")
    await mkdir(movieDir, { recursive: true })
    const video = join(movieDir, "The Matrix (1999).mkv")
    await writeFile(video, "video")
    // Both folder.jpg and poster.jpg: poster.jpg must win.
    await writeFile(join(movieDir, "folder.jpg"), JPEG_BYTES)
    await writeFile(join(movieDir, "poster.jpg"), JPEG_BYTES)
    await writeFile(join(movieDir, "background.jpg"), JPEG_BYTES)
    await writeFile(join(movieDir, "fanart.jpg"), JPEG_BYTES)
    // Both logo.jpg and clearlogo.png: clearlogo.png must win.
    await writeFile(join(movieDir, "logo.jpg"), JPEG_BYTES)
    await writeFile(join(movieDir, "clearlogo.png"), PNG_BYTES)

    const found = await discoverLocalArtwork({
      kind: "movie",
      titlePath: "The Matrix (1999)",
      files: [
        {
          rootPath: library,
          filePath: video,
          role: "main",
          seasonNumber: null,
          episodeNumber: null,
        },
      ],
    })

    const realDir = await realpath(movieDir)
    assert.equal(found.poster, join(realDir, "poster.jpg"))
    assert.equal(found.backdrop, join(realDir, "fanart.jpg"))
    assert.equal(found.logo, join(realDir, "clearlogo.png"))
  })
})

test("discoverLocalArtwork handles loose movie files without colliding with root poster.jpg", async () => {
  await withTempRoots(async ({ library }) => {
    const video = join(library, "Inception (2010).mkv")
    await writeFile(video, "video")
    // Generic poster at library root must NOT be attributed to a loose movie.
    await writeFile(join(library, "poster.jpg"), JPEG_BYTES)
    await writeFile(join(library, "Inception (2010)-poster.webp"), JPEG_BYTES)
    await writeFile(join(library, "Inception (2010)-backdrop.jpg"), JPEG_BYTES)
    await writeFile(join(library, "Inception (2010)-clearlogo.png"), PNG_BYTES)

    const found = await discoverLocalArtwork({
      kind: "movie",
      titlePath: "Inception (2010).mkv",
      files: [
        {
          rootPath: library,
          filePath: video,
          role: "main",
          seasonNumber: null,
          episodeNumber: null,
        },
      ],
    })

    const realLib = await realpath(library)
    assert.equal(found.poster, join(realLib, "Inception (2010)-poster.webp"))
    assert.equal(found.backdrop, join(realLib, "Inception (2010)-backdrop.jpg"))
    assert.equal(found.logo, join(realLib, "Inception (2010)-clearlogo.png"))
  })
})

test("discoverLocalArtwork discovers show, season, and episode artwork accurately", async () => {
  await withTempRoots(async ({ library }) => {
    const showDir = join(library, "Severance")
    const s1Dir = join(showDir, "Season 1")
    const s2Dir = join(showDir, "Season 2")
    const specialsDir = join(showDir, "Specials")
    await mkdir(s1Dir, { recursive: true })
    await mkdir(s2Dir, { recursive: true })
    await mkdir(specialsDir, { recursive: true })

    const ep1 = join(s1Dir, "Severance - S01E01 - Good News About Hell.mkv")
    const ep2 = join(s1Dir, "Severance - S01E02 - Half Loop.mkv")
    const ep3 = join(s2Dir, "Severance - S02E01.mkv")
    await writeFile(ep1, "v1")
    await writeFile(ep2, "v2")
    await writeFile(ep3, "v3")

    // Show artwork (using fallback names + extrafanart).
    await writeFile(join(showDir, "cover.jpg"), JPEG_BYTES)
    await mkdir(join(showDir, "extrafanart"), { recursive: true })
    await writeFile(join(showDir, "extrafanart", "extra1.jpg"), JPEG_BYTES)
    await writeFile(join(showDir, "logo.png"), PNG_BYTES)

    // Season artwork:
    // Season 0 via season-specials-poster.jpg
    await writeFile(join(showDir, "season-specials-poster.jpg"), JPEG_BYTES)
    // Season 1 has both root season01-poster.jpg and Season 1/poster.jpg -> Season 1/poster.jpg wins.
    await writeFile(join(showDir, "season01-poster.jpg"), JPEG_BYTES)
    await writeFile(join(s1Dir, "poster.jpg"), JPEG_BYTES)
    // Season 2 has Season 2/folder.jpg
    await writeFile(join(s2Dir, "folder.jpg"), JPEG_BYTES)
    // Season 3 has root season03-poster.png only.
    await writeFile(join(showDir, "season03-poster.png"), PNG_BYTES)

    // Episode stills: ep1 has both -thumb.jpg and .jpg (-thumb wins); ep2 has .png only.
    await writeFile(
      join(s1Dir, "Severance - S01E01 - Good News About Hell.jpg"),
      JPEG_BYTES,
    )
    await writeFile(
      join(s1Dir, "Severance - S01E01 - Good News About Hell-thumb.jpg"),
      JPEG_BYTES,
    )
    await writeFile(
      join(s1Dir, "Severance - S01E02 - Half Loop.png"),
      PNG_BYTES,
    )

    const files: LocalMediaFile[] = [
      {
        rootPath: library,
        filePath: ep1,
        role: "main",
        seasonNumber: 1,
        episodeNumber: 1,
      },
      {
        rootPath: library,
        filePath: ep2,
        role: "main",
        seasonNumber: 1,
        episodeNumber: 2,
      },
      {
        rootPath: library,
        filePath: ep3,
        role: "main",
        seasonNumber: 2,
        episodeNumber: 1,
      },
    ]

    const found = await discoverLocalArtwork({
      kind: "show",
      titlePath: "Severance",
      files,
    })

    const realShow = await realpath(showDir)
    assert.equal(found.poster, join(realShow, "cover.jpg"))
    assert.equal(found.backdrop, join(realShow, "extrafanart", "extra1.jpg"))
    assert.equal(found.logo, join(realShow, "logo.png"))

    assert.equal(
      found.seasons.get(0),
      join(realShow, "season-specials-poster.jpg"),
    )
    assert.equal(found.seasons.get(1), join(realShow, "Season 1", "poster.jpg"))
    assert.equal(found.seasons.get(2), join(realShow, "Season 2", "folder.jpg"))
    assert.equal(found.seasons.get(3), join(realShow, "season03-poster.png"))

    assert.equal(
      found.episodes.get("1x1"),
      join(
        realShow,
        "Season 1",
        "Severance - S01E01 - Good News About Hell-thumb.jpg",
      ),
    )
    assert.equal(
      found.episodes.get("1x2"),
      join(realShow, "Season 1", "Severance - S01E02 - Half Loop.png"),
    )
    assert.equal(found.episodes.get("2x1"), undefined)
  })
})

test("discoverLocalArtwork rejects symlinks escaping the library root", async () => {
  await withTempRoots(async ({ library, outside }) => {
    const secretPoster = join(outside, "secret.jpg")
    const secretSeasonDir = join(outside, "secret-season")
    await mkdir(secretSeasonDir, { recursive: true })
    await writeFile(secretPoster, JPEG_BYTES)
    await writeFile(join(secretSeasonDir, "poster.jpg"), JPEG_BYTES)

    const showDir = join(library, "Leaky Show")
    await mkdir(showDir, { recursive: true })
    const video = join(showDir, "S01E01.mkv")
    await writeFile(video, "video")

    // Symlink file pointing outside library root -> must be ignored.
    await symlink(secretPoster, join(showDir, "poster.jpg"))
    // Symlink season folder pointing outside library root -> must be ignored.
    await symlink(secretSeasonDir, join(showDir, "Season 1"))
    // Valid internal symlink pointing inside library root -> allowed.
    const internalArt = join(showDir, "real-fanart.jpg")
    await writeFile(internalArt, JPEG_BYTES)
    await symlink(internalArt, join(showDir, "fanart.jpg"))

    const found = await discoverLocalArtwork({
      kind: "show",
      titlePath: "Leaky Show",
      files: [
        {
          rootPath: library,
          filePath: video,
          role: "main",
          seasonNumber: 1,
          episodeNumber: 1,
        },
      ],
    })

    assert.equal(found.poster, null)
    assert.equal(found.seasons.get(1), undefined)
    assert.equal(found.backdrop, await realpath(internalArt))
  })
})

test("importLocalArtwork hashes file contents and skips empty files", async () => {
  await withTempRoots(async ({ library }) => {
    const movieDir = join(library, "Arrival (2016)")
    await mkdir(movieDir, { recursive: true })
    const posterPath = join(movieDir, "poster.jpg")
    const emptyPath = join(movieDir, "fanart.jpg")
    await writeFile(posterPath, JPEG_BYTES)
    await writeFile(emptyPath, new Uint8Array())

    const imported = await importLocalArtwork(
      {
        poster: posterPath,
        backdrop: emptyPath,
        logo: null,
        seasons: new Map(),
        episodes: new Map(),
      },
      async (bytes) =>
        createHash("sha256").update(bytes).digest("hex").slice(0, 32),
    )

    const expectedHash = createHash("sha256")
      .update(JPEG_BYTES)
      .digest("hex")
      .slice(0, 32)
    assert.equal(imported.posterId, expectedHash)
    assert.equal(imported.backdropId, null)
    assert.equal(imported.logoId, null)
  })
})
