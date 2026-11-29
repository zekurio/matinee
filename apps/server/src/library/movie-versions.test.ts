import assert from "node:assert/strict"
import { test } from "node:test"

import { movieKey } from "./extras"
import {
  areVersions,
  compareVersions,
  movieFolders,
  versionName,
} from "./movie-versions"

// Cases from Jellyfin's tests, Jellyfin.Naming.Tests/Video/MultiVersionTests.cs.

/** The files of one folder in version order, or null when they aren't versions. */
function versions(folder: string, files: string[]): string[] | null {
  const paths = files.map((file) => `${folder}/${file}`)
  if (!movieFolders(paths).has(folder)) return null
  return paths
    .toSorted(compareVersions)
    .map((path) => path.slice(folder.length + 1))
}

test("the file named like the folder comes first, then by resolution", () => {
  assert.deepEqual(
    versions("X-Men Apocalypse (2016)", [
      "X-Men Apocalypse (2016) - Theatrical Release.mkv",
      "X-Men Apocalypse (2016) - Directors Cut.mkv",
      "X-Men Apocalypse (2016) - 1080p.mkv",
      "X-Men Apocalypse (2016) - 2160p.mkv",
      "X-Men Apocalypse (2016) - 1080p Directors Cut.mkv",
      "X-Men Apocalypse (2016) - 2160p Remux.mkv",
      "X-Men Apocalypse (2016) - 1080p Theatrical Release.mkv",
      "X-Men Apocalypse (2016) - 720p.mkv",
      "X-Men Apocalypse (2016) - 1080p Remux.mkv",
      "X-Men Apocalypse (2016) - 720p Directors Cut.mkv",
      "X-Men Apocalypse (2016) - 1080p High Bitrate.mkv",
      "X-Men Apocalypse (2016).mkv",
    ]),
    [
      "X-Men Apocalypse (2016).mkv",
      "X-Men Apocalypse (2016) - 2160p.mkv",
      "X-Men Apocalypse (2016) - 2160p Remux.mkv",
      "X-Men Apocalypse (2016) - 1080p.mkv",
      "X-Men Apocalypse (2016) - 1080p Directors Cut.mkv",
      "X-Men Apocalypse (2016) - 1080p High Bitrate.mkv",
      "X-Men Apocalypse (2016) - 1080p Remux.mkv",
      "X-Men Apocalypse (2016) - 1080p Theatrical Release.mkv",
      "X-Men Apocalypse (2016) - 720p.mkv",
      "X-Men Apocalypse (2016) - 720p Directors Cut.mkv",
      "X-Men Apocalypse (2016) - Directors Cut.mkv",
      "X-Men Apocalypse (2016) - Theatrical Release.mkv",
    ],
  )
})

test("versions without a resolution go by name", () => {
  assert.deepEqual(
    versions("Iron Man", [
      "Iron Man.mkv",
      "Iron Man-720p.mkv",
      "Iron Man-test.mkv",
      "Iron Man-bluray.mkv",
      "Iron Man-3d.mkv",
      "Iron Man-3d-hsbs.mkv",
      "Iron Man[test].mkv",
    ]),
    [
      "Iron Man.mkv",
      "Iron Man-720p.mkv",
      "Iron Man-3d.mkv",
      "Iron Man-3d-hsbs.mkv",
      "Iron Man-bluray.mkv",
      "Iron Man-test.mkv",
      "Iron Man[test].mkv",
    ],
  )
  // Without a file named like the folder, the highest resolution leads.
  assert.deepEqual(
    versions("Heat (1995)", [
      "Heat (1995) - 1080p.mkv",
      "Heat (1995) - 2160p.mkv",
    ]),
    ["Heat (1995) - 2160p.mkv", "Heat (1995) - 1080p.mkv"],
  )
  // Numbers compare by value.
  assert.deepEqual(
    versions("Movie", ["Movie-10.mkv", "Movie-2.mkv", "Movie.mkv"]),
    ["Movie.mkv", "Movie-2.mkv", "Movie-10.mkv"],
  )
})

test("separators and tags after the folder's name make versions", () => {
  assert.ok(
    versions("Movie (2020)", ["Movie (2020)_4K.mkv", "Movie (2020)_1080p.mkv"]),
  )
  assert.ok(
    versions("Movie (2020)", [
      "Movie (2020).UHD.mkv",
      "Movie (2020).1080p.mkv",
    ]),
  )
  assert.ok(
    versions("Blade Runner (1982)", [
      "Blade Runner (1982) [Final Cut] [1080p HEVC AAC].mkv",
      "Blade Runner (1982) [EE by ADM] [480p HEVC AAC,AAC,AAC].mkv",
    ]),
  )
  assert.ok(
    versions("X-Men Apocalypse (2016)", [
      "X-Men Apocalypse (2016) [1080p] Blu-ray.x264.DTS.mkv",
      "X-Men Apocalypse (2016) [2160p] Blu-ray.x265.AAC.mkv",
    ]),
  )
  // The folder's name may hold brackets and dashes of its own.
  assert.ok(
    versions("John Wick - Kapitel 3 (2019) [imdbid=tt6146586]", [
      "John Wick - Kapitel 3 (2019) [imdbid=tt6146586] - Version 1.mkv",
      "John Wick - Kapitel 3 (2019) [imdbid=tt6146586] - Version 2.mkv",
    ]),
  )
  // Case doesn't matter.
  assert.ok(versions("Heat", ["heat - 1080p.mkv", "HEAT - 720p.mkv"]))
})

test("one file that doesn't fit keeps every file its own movie", () => {
  assert.equal(
    versions("Iron Man", [
      "Iron Man.mkv",
      "Iron Man-720p.mkv",
      "Iron Man 2.mkv",
    ]),
    null,
  )
  assert.equal(
    versions("Movie", ["Movie 1.mkv", "Movie 2.mkv", "Movie 3.mkv"]),
    null,
  )
  assert.equal(versions("M", ["M-1.mkv", "M-2.mkv"]), null)
  assert.equal(
    versions("Collection", ["Alien (1979).mkv", "Aliens (1986).mkv"]),
    null,
  )
  // An unclosed bracket isn't a tag.
  assert.equal(
    versions("John Wick - Chapter 3 (2019)", [
      "John Wick - Chapter 3 (2019) [Version 1].mkv",
      "John Wick - Chapter 3 (2019) [Version 2.mkv",
    ]),
    null,
  )
})

test("files of different years aren't versions", () => {
  assert.equal(
    versions("Iron Man", [
      "Iron Man.mkv",
      "Iron Man (2008).mkv",
      "Iron Man (2009).mkv",
    ]),
    null,
  )
  assert.equal(
    versions("Iron Man", [
      "Iron Man - B (2006).mkv",
      "Iron Man - C (2007).mkv",
    ]),
    null,
  )
  // A year after the separator isn't the file's year.
  assert.ok(
    versions("The Phantom of the Opera (1925)", [
      "The Phantom of the Opera (1925) - 1925 version.mkv",
      "The Phantom of the Opera (1925) - 1929 version.mkv",
    ]),
  )
  assert.ok(areVersions("Heat", ["Heat - 1080p"]))
})

test("versions and extras share the folder's title", () => {
  const paths = [
    "Heat (1995)/Heat (1995) - 1080p.mkv",
    "Heat (1995)/Heat (1995) - 2160p.mkv",
    "Heat (1995)/Trailers/Heat.mkv",
    "Heat (1995)/extras/Deleted Scenes/Bank.mkv",
  ]
  const movies = movieFolders(paths)
  assert.deepEqual(
    paths.map((path) => movieKey(path, movies)),
    [
      { key: "Heat (1995)", extra: false },
      { key: "Heat (1995)", extra: false },
      { key: "Heat (1995)", extra: true },
      { key: "Heat (1995)", extra: true },
    ],
  )
  // Loose files at the top stand alone.
  assert.equal(movieFolders(["Heat - 1080p.mkv", "Heat - 720p.mkv"]).size, 0)
})

test("a version is called what follows the folder's name", () => {
  assert.equal(versionName("Heat (1995)/Heat (1995) - 1080p.mkv"), "1080p")
  assert.equal(
    versionName("Heat (1995)/Heat (1995) - Director's Cut.mkv"),
    "Director's Cut",
  )
  assert.equal(versionName("Movie (2020)/Movie (2020)_4K.mkv"), "4K")
  assert.equal(versionName("Movie (2020)/Movie (2020).UHD.mkv"), "UHD")
  assert.equal(versionName("Heat/Heat [Final Cut].mkv"), "Final Cut")
  assert.equal(
    versionName(
      "Blade Runner (1982)/Blade Runner (1982) [Final Cut] [1080p].mkv",
    ),
    "[Final Cut] [1080p]",
  )
  assert.equal(versionName("Heat (1995)/Heat (1995).mkv"), null)
  assert.equal(versionName("Collection/Alien.mkv"), null)
})
