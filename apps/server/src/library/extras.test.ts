import assert from "node:assert/strict"
import { test } from "node:test"

import { movieKey, showExtra } from "./extras"
import { movieFolders } from "./movie-versions"

test("a movie's extras belong to its folder", () => {
  const movies = movieFolders([
    "Heat (1995)/Heat.mkv",
    "Heat (1995)/Trailers/Teaser.mkv",
    "Heat (1995)/Trailers/Final.mkv",
  ])
  assert.deepEqual(movieKey("Heat (1995)/Heat.mkv", movies), {
    key: "Heat (1995)",
    extra: false,
  })
  assert.deepEqual(movieKey("Heat (1995)/Trailers/Teaser.mkv", movies), {
    key: "Heat (1995)",
    extra: true,
  })
  assert.deepEqual(
    movieKey("Heat (1995)/extras/Deleted Scenes/Bank.mkv", movies),
    { key: "Heat (1995)", extra: true },
  )
})

test("an extras folder with no movie above is no extra", () => {
  assert.deepEqual(movieKey("Trailers/Teaser.mkv", new Set()), {
    key: "Trailers/Teaser.mkv",
    extra: false,
  })
})

test("a folder of movies keeps each file its own title", () => {
  const movies = movieFolders(["Collection/Alien.mkv", "Collection/Heat.mkv"])
  assert.deepEqual(movieKey("Collection/Alien.mkv", movies), {
    key: "Collection/Alien.mkv",
    extra: false,
  })
})

test("a show's extras sit below any of its folders", () => {
  assert.equal(showExtra("Show/Extras/Gag Reel.mkv"), true)
  assert.equal(showExtra("Show/Season 1/featurettes/Making Of.mkv"), true)
  assert.equal(showExtra("Show/Season 1/Show S01E01.mkv"), false)
  // The show's own folder may be called anything.
  assert.equal(showExtra("Extras/Season 1/Extras S01E01.mkv"), false)
  assert.equal(showExtra("Show S01E01.mkv"), false)
})
