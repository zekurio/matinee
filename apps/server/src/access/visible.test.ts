import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { after, test } from "node:test"

import type { ParentalPolicy, TitleKind } from "@matinee/contracts"
import { library, libraryFolder, mediaItem, title } from "@matinee/db"

import { scratchDatabase } from "../test/database"
import {
  allowsTitleByParental,
  type ResolvedParental,
  resolveParental,
} from "./parental"

const scratch = await scratchDatabase()
after(scratch.drop)
const { db } = await import("../db")
const { visibleItems, visibleTitles } = await import("./visible")

type Seeded = {
  name: string
  kind: TitleKind
  contentRating: string | null
  contentRatings: Record<string, string>
  tags: string[]
}

// Every way a title's ratings and tags can read, crossed, so each branch
// of the filter meets each kind of value: missing, blank, "not rated",
// padded or lowercase, a country's own rating, and another country's.
const KINDS = ["movie", "show"] as const
const RATINGS = [null, "", "NR", " pg ", "PG-13", "R", "TV-14", "TV-MA", "16"]
const COUNTRY_RATINGS: Record<string, string>[] = [
  {},
  { US: "PG" },
  { US: "R" },
  { US: " tv-ma " },
  { US: "NR" },
  { US: "" },
  { DE: "16" },
]
const TAGS = [[], ["Kids"], [" Scary "], ["kids", "scary"]]

const TITLES: Seeded[] = KINDS.flatMap((kind) =>
  RATINGS.flatMap((contentRating) =>
    COUNTRY_RATINGS.flatMap((contentRatings) =>
      TAGS.map((tags) => ({
        name: JSON.stringify([kind, contentRating, contentRatings, tags]),
        kind,
        contentRating,
        contentRatings,
        tags,
      })),
    ),
  ),
)

const nameOf = (
  kind: TitleKind,
  contentRating: string | null,
  contentRatings: Record<string, string> = {},
) => JSON.stringify([kind, contentRating, contentRatings, []])

const OPEN = {
  maxContentRating: null,
  blockUnratedMovies: false,
  blockUnratedShows: false,
  blockedTags: [],
  allowedTags: [],
} satisfies ParentalPolicy

const US_TEEN = {
  ...OPEN,
  maxContentRating: { country: "US", rating: "PG-13" },
  blockUnratedMovies: true,
  blockUnratedShows: true,
} satisfies ParentalPolicy

const POLICIES = new Map<string, ParentalPolicy>([
  [
    "a US ceiling",
    { ...OPEN, maxContentRating: { country: "US", rating: "PG-13" } },
  ],
  ["a US ceiling that hides the unrated", US_TEEN],
  [
    "a US ceiling named by a show's rating",
    { ...OPEN, maxContentRating: { country: "US", rating: "TV-14" } },
  ],
  [
    "a German ceiling that hides unrated shows",
    {
      ...OPEN,
      maxContentRating: { country: "DE", rating: "12" },
      blockUnratedShows: true,
    },
  ],
  ["only hiding unrated films", { ...OPEN, blockUnratedMovies: true }],
  ["a blocked tag", { ...OPEN, blockedTags: ["scary"] }],
  ["an allowed tag", { ...OPEN, allowedTags: ["KIDS"] }],
  [
    "every rule at once",
    { ...US_TEEN, blockedTags: ["Scary"], allowedTags: ["kids"] },
  ],
])

const openLibrary = randomUUID()
const closedLibrary = randomUUID()
const CLOSED_TITLE = "in the library the viewer can't open"

async function seed() {
  await db.insert(library).values([
    { id: openLibrary, name: "Open", kind: "movies" },
    { id: closedLibrary, name: "Closed", kind: "movies" },
  ])
  const folders = [openLibrary, closedLibrary].map((libraryId) => ({
    id: randomUUID(),
    libraryId,
    path: `/media/${libraryId}`,
  }))
  await db.insert(libraryFolder).values(folders)
  const rows = [
    ...TITLES.map((entry) => ({ ...entry, libraryId: openLibrary })),
    {
      name: CLOSED_TITLE,
      kind: "movie" as const,
      contentRating: "G",
      contentRatings: {},
      tags: ["Kids"],
      libraryId: closedLibrary,
    },
  ].map((entry, index) => ({ ...entry, id: randomUUID(), path: `${index}` }))
  await db
    .insert(title)
    .values(rows.map((row) => ({ ...row, sortName: row.name })))
  // One file each, named as its title, to check files follow their titles.
  await db.insert(mediaItem).values(
    rows.map((row) => ({
      libraryId: row.libraryId,
      folderId:
        folders.find((folder) => folder.libraryId === row.libraryId)?.id ??
        assert.fail(),
      path: `/media/${row.libraryId}/${row.path}.mkv`,
      relativePath: `${row.path}.mkv`,
      name: row.name,
      titleId: row.id,
      container: "mkv",
      sizeBytes: 1,
      modifiedAt: new Date(0),
    })),
  )
}

type Access = {
  libraries: ReadonlySet<string> | null
  parental: ResolvedParental | null
}

/** The names of the titles, and of the files, `access` shows, each sorted. */
async function shown(access: Access) {
  const viewer = { access }
  const [titles, items] = await Promise.all([
    db.select({ name: title.name }).from(title).where(visibleTitles(viewer)),
    db
      .select({ name: mediaItem.name })
      .from(mediaItem)
      .where(visibleItems(viewer)),
  ])
  return {
    titles: titles.map((row) => row.name).toSorted(),
    items: items.map((row) => row.name).toSorted(),
  }
}

await seed()

test("the SQL filter shows the titles the parental rule allows", async () => {
  for (const [name, policy] of POLICIES) {
    const parental = resolveParental(policy, null)
    assert.ok(parental, name)
    const allowed = TITLES.filter((entry) =>
      allowsTitleByParental(parental, entry),
    )
      .map((entry) => entry.name)
      .toSorted()
    // A policy that hid nothing, or everything, would check no rule.
    assert.ok(allowed.length > 0 && allowed.length < TITLES.length, name)
    const seen = await shown({
      libraries: new Set([openLibrary]),
      parental,
    })
    assert.deepEqual(seen.titles, allowed, name)
    assert.deepEqual(seen.items, allowed, `the files under ${name}`)
  }
})

test("a ceiling reads a title's rating in its own country first", async () => {
  const parental = resolveParental(US_TEEN, null)
  const seen = new Set(
    (await shown({ libraries: new Set([openLibrary]), parental })).titles,
  )
  const expected = new Map([
    [nameOf("movie", " pg "), true],
    [nameOf("movie", "R"), false],
    // The US rating decides, whatever the title's own says.
    [nameOf("movie", "R", { US: "PG" }), true],
    [nameOf("movie", " pg ", { US: "R" }), false],
    // "Not rated" in the US falls back to the title's own rating.
    [nameOf("movie", "R", { US: "NR" }), false],
    [nameOf("movie", " pg ", { US: "NR" }), true],
    [nameOf("movie", null), false],
    [nameOf("movie", "NR"), false],
    [nameOf("show", "TV-14"), true],
    [nameOf("show", "TV-MA"), false],
  ])
  for (const [name, visible] of expected) {
    assert.equal(seen.has(name), visible, name)
  }
})

test("a viewer sees only the libraries they may open", async () => {
  const everything = await shown({ libraries: null, parental: null })
  assert.equal(everything.titles.length, TITLES.length + 1)
  assert.equal(everything.items.length, TITLES.length + 1)

  const one = await shown({ libraries: new Set([openLibrary]), parental: null })
  assert.equal(one.titles.length, TITLES.length)
  assert.ok(!one.titles.includes(CLOSED_TITLE))
  assert.ok(!one.items.includes(CLOSED_TITLE))

  const none = await shown({ libraries: new Set(), parental: null })
  assert.deepEqual(none, { titles: [], items: [] })
})

test("a policy that matches nothing shows nothing", async () => {
  const parental = resolveParental(null, null, true)
  assert.ok(parental)
  assert.deepEqual(await shown({ libraries: null, parental }), {
    titles: [],
    items: [],
  })
})
