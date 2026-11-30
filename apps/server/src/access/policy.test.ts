import assert from "node:assert/strict"
import test from "node:test"

import {
  type AccessPolicy,
  MANAGES_NOTHING,
  MIN_BITRATE_LIMIT,
  type ParentalPolicy,
} from "@matinee/contracts"

import { allowsTitleByParental, resolveParental } from "./parental"
import {
  allowsPermission,
  EVERYTHING,
  mostGenerous,
  overridePermissions,
  toAccess,
  withOverride,
} from "./policy"

function policy(overrides: Partial<AccessPolicy> = {}): AccessPolicy {
  return {
    libraries: { all: false, ids: [] },
    maxBitrate: null,
    transcode: true,
    maxStreams: null,
    downloads: false,
    requests: "off",
    requestLimit: null,
    apiTokens: false,
    parental: null,
    manages: MANAGES_NOTHING,
    ...overrides,
  }
}

function parental(overrides: Partial<ParentalPolicy> = {}): ParentalPolicy {
  return {
    maxContentRating: null,
    blockUnratedMovies: false,
    blockUnratedShows: false,
    blockedTags: [],
    allowedTags: [],
    ...overrides,
  }
}

test("empty policy list yields tightest possible defaults", () => {
  const result = mostGenerous([])
  assert.deepEqual(result.libraries, { all: false, ids: [] })
  assert.equal(result.maxBitrate, MIN_BITRATE_LIMIT)
  assert.equal(result.transcode, false)
  assert.equal(result.maxStreams, 1)
  assert.equal(result.downloads, false)
  assert.equal(result.requests, "off")
  assert.equal(result.apiTokens, false)
})

test("a non-library group does not lift streaming limits of library-opening groups", () => {
  // E.g. built-in Everyone has its libraries removed, while a limited group
  // opens one library with strict bitrate and stream caps.
  const everyoneOptIn = policy({
    libraries: { all: false, ids: [] },
    maxBitrate: null,
    transcode: true,
    maxStreams: null,
    apiTokens: true,
    requests: "ask",
  })
  const family = policy({
    libraries: { all: false, ids: ["lib-movies"] },
    maxBitrate: 8_000_000,
    transcode: false,
    maxStreams: 2,
  })

  const combined = mostGenerous([everyoneOptIn, family])
  assert.deepEqual(combined.libraries, { all: false, ids: ["lib-movies"] })
  assert.equal(combined.maxBitrate, 8_000_000)
  assert.equal(combined.transcode, false)
  assert.equal(combined.maxStreams, 2)
  // Non-streaming capabilities still combine across every group.
  assert.equal(combined.apiTokens, true)
  assert.equal(combined.requests, "ask")
})

test("mostGenerous picks highest rate and shorter window for request quotas", () => {
  const slow = policy({
    requests: "ask",
    requestLimit: { titles: 2, days: 14 },
  })
  const fast = policy({ requests: "ask", requestLimit: { titles: 2, days: 7 } })
  const sameRateLong = policy({
    requests: "ask",
    requestLimit: { titles: 4, days: 14 },
  })
  const unlimited = policy({ requests: "add", requestLimit: null })
  const disabledUnlimited = policy({ requests: "off", requestLimit: null })

  // A group that doesn't grant requests does not make the quota unlimited.
  assert.deepEqual(mostGenerous([slow, disabledUnlimited]).requestLimit, {
    titles: 2,
    days: 14,
  })
  // Higher rate wins.
  assert.deepEqual(mostGenerous([slow, fast]).requestLimit, {
    titles: 2,
    days: 7,
  })
  // Equal rate prefers the shorter rolling window.
  assert.deepEqual(mostGenerous([sameRateLong, fast]).requestLimit, {
    titles: 2,
    days: 7,
  })
  // Unlimited on a granting group wins.
  assert.equal(mostGenerous([fast, unlimited]).requestLimit, null)
})

test("withOverride distinguishes explicit null from omitted fields", () => {
  const base = policy({
    libraries: { all: false, ids: ["lib-1"] },
    maxBitrate: 4_000_000,
    maxStreams: 1,
    manages: { ...MANAGES_NOTHING, requests: "view" },
  })

  const updated = withOverride(base, {
    maxBitrate: null,
    manages: { connections: "manage" },
  })
  assert.equal(updated.maxBitrate, null)
  assert.equal(updated.maxStreams, 1)
  assert.equal(updated.manages.requests, "view")
  assert.equal(updated.manages.connections, "manage")
})

test("overridePermissions splits granted and denied permissions for privilege checks", () => {
  const { allow, deny } = overridePermissions({
    downloads: false,
    requests: "ask",
    manages: { requests: "view" },
  })
  assert.equal(allow.includes("request.create"), true)
  assert.equal(allow.includes("adminRequest.read"), true)
  assert.equal(deny.includes("media.download"), true)
  assert.equal(deny.includes("request.autoApprove"), true)
  assert.equal(deny.includes("adminRequest.approve"), true)
  // Unset areas appear in neither allow nor deny.
  assert.equal(allow.includes("library.scan"), false)
  assert.equal(deny.includes("library.scan"), false)
})

test("allowsPermission caps API tokens to the intersection of account and token permissions", () => {
  const regular = toAccess(
    policy({ downloads: true, requests: "ask", apiTokens: true }),
    false,
  )
  const admin = toAccess(EVERYTHING, true)

  // Session holds everything the account holds.
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "session" },
      "media.download",
    ),
    true,
  )
  assert.equal(
    allowsPermission(regular.permissions, { kind: "session" }, "library.scan"),
    false,
  )

  // API token narrows account permissions.
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "apiToken", permissions: ["media.download"] },
      "media.download",
    ),
    true,
  )
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "apiToken", permissions: ["media.download"] },
      "request.create",
    ),
    false,
  )

  // API token can never grant a permission the account lost or never had.
  assert.equal(
    allowsPermission(
      regular.permissions,
      { kind: "apiToken", permissions: ["all"] },
      "library.scan",
    ),
    false,
  )

  // Admin with a scoped token is still bounded by the token.
  assert.equal(
    allowsPermission(
      admin.permissions,
      { kind: "apiToken", permissions: ["library.scan"] },
      "library.scan",
    ),
    true,
  )
  assert.equal(
    allowsPermission(
      admin.permissions,
      { kind: "apiToken", permissions: ["library.scan"] },
      "adminUser.delete",
    ),
    false,
  )
})

test("mostGenerous combines parental policies across library-opening groups", () => {
  // Opt-in Everyone without libraries must not lift a kid group's parental controls.
  const everyoneOptIn = policy({
    libraries: { all: false, ids: [] },
    parental: null,
  })
  const kids = policy({
    libraries: { all: false, ids: ["lib-movies"] },
    parental: parental({
      maxContentRating: { country: "US", rating: "PG" },
      blockUnratedMovies: true,
      blockUnratedShows: true,
      blockedTags: ["Horror", "Gore"],
      allowedTags: ["Kids"],
    }),
  })
  const combinedOptIn = mostGenerous([everyoneOptIn, kids])
  assert.deepEqual(combinedOptIn.parental, {
    maxContentRating: { country: "US", rating: "PG" },
    blockUnratedMovies: true,
    blockUnratedShows: true,
    blockedTags: ["Horror", "Gore"],
    allowedTags: ["Kids"],
  })

  // Combining two library-opening groups takes:
  // - most permissive rating ceiling
  // - unrated allowed if either allows it
  // - blocked tags = intersection (case-insensitive)
  // - allowed tags = union when both restrict
  const teens = policy({
    libraries: { all: false, ids: ["lib-shows"] },
    parental: parental({
      maxContentRating: { country: "US", rating: "PG-13" },
      blockUnratedMovies: false,
      blockUnratedShows: true,
      blockedTags: ["gore", "Adult"],
      allowedTags: ["Family", "kids"],
    }),
  })
  const combined = mostGenerous([kids, teens])
  assert.deepEqual(combined.parental, {
    maxContentRating: { country: "US", rating: "PG-13" },
    blockUnratedMovies: false,
    blockUnratedShows: true,
    blockedTags: ["Gore"],
    allowedTags: ["Kids", "Family"],
  })

  // A library-opening group with no allowlist (allowedTags: []) lifts the allowlist.
  const openTags = policy({
    libraries: { all: false, ids: ["lib-shows"] },
    parental: parental({
      maxContentRating: { country: "US", rating: "PG-13" },
      blockUnratedMovies: true,
      blockUnratedShows: true,
      blockedTags: ["Horror"],
      allowedTags: [],
    }),
  })
  assert.deepEqual(mostGenerous([kids, openTags]).parental?.allowedTags, [])

  // An unrestricted library-opening group lifts parental controls altogether.
  const adult = policy({
    libraries: { all: true, ids: [] },
    parental: null,
  })
  assert.equal(mostGenerous([kids, adult]).parental, null)
})

test("withOverride overrides parental policy and admins remain unrestricted", () => {
  const base = policy({
    libraries: { all: true, ids: [] },
    parental: parental({
      maxContentRating: { country: "US", rating: "PG" },
      blockUnratedMovies: true,
    }),
  })

  // Omitted override inherits from groups.
  assert.deepEqual(withOverride(base, {}).parental, base.parental)

  // Explicit null override clears group parental restrictions.
  assert.equal(withOverride(base, { parental: null }).parental, null)

  // Explicit override replaces group parental controls.
  const custom = parental({
    maxContentRating: { country: "DE", rating: "12" },
    blockedTags: ["NSFW"],
  })
  assert.deepEqual(withOverride(base, { parental: custom }).parental, custom)

  // Admins are never restricted even if a policy carries parental settings.
  assert.equal(toAccess(base, true).parental, null)
  assert.notEqual(toAccess(base, false).parental, null)
})

test("parental enforcement filters by rating ceiling, unrated flags, and tags", () => {
  const kidsResolved = resolveParental(
    parental({
      maxContentRating: { country: "US", rating: "PG-13" },
      blockUnratedMovies: true,
      blockUnratedShows: false,
      blockedTags: ["Horror"],
      allowedTags: [],
    }),
  )
  assert.ok(kidsResolved)

  // Movies: G, PG, PG-13 allowed; R, NC-17 blocked.
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "movie",
      contentRating: "G",
      tags: [],
    }),
    true,
  )
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "movie",
      contentRating: "PG-13",
      tags: [],
    }),
    true,
  )
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "movie",
      contentRating: "R",
      tags: [],
    }),
    false,
  )

  // Shows: cross-kind US mapping allows up to TV-14, blocks TV-MA.
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "show",
      contentRating: "TV-14",
      tags: [],
    }),
    true,
  )
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "show",
      contentRating: "TV-MA",
      tags: [],
    }),
    false,
  )

  // Unrated movies blocked (blockUnratedMovies: true), unrated shows allowed (blockUnratedShows: false).
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "movie",
      contentRating: null,
      tags: [],
    }),
    false,
  )
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "movie",
      contentRating: "NR",
      tags: [],
    }),
    false,
  )
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "show",
      contentRating: null,
      tags: [],
    }),
    true,
  )

  // Blocked tag hides even a G-rated title (case-insensitive).
  assert.equal(
    allowsTitleByParental(kidsResolved, {
      kind: "movie",
      contentRating: "G",
      tags: ["horror"],
    }),
    false,
  )

  // Allowed tags act as an allowlist when non-empty.
  const curated = resolveParental(
    parental({
      allowedTags: ["Kid-Safe", "Educational"],
      blockedTags: ["Scary"],
    }),
  )
  assert.equal(
    allowsTitleByParental(curated, {
      kind: "movie",
      contentRating: "PG",
      tags: ["kid-safe"],
    }),
    true,
  )
  assert.equal(
    allowsTitleByParental(curated, {
      kind: "movie",
      contentRating: "G",
      tags: ["documentary"],
    }),
    false,
  )
  // Blocked tag still wins over an allowed tag.
  assert.equal(
    allowsTitleByParental(curated, {
      kind: "movie",
      contentRating: "G",
      tags: ["Kid-Safe", "scary"],
    }),
    false,
  )
})

test("parental enforcement prefers exact policy country ratings and falls back across ladders", () => {
  const de12 = resolveParental(
    parental({
      maxContentRating: { country: "DE", rating: "12" },
      blockUnratedMovies: true,
    }),
  )
  assert.ok(de12)

  // Exact DE rating wins even when US disagrees (FSK 12 allowed despite US R).
  assert.equal(
    allowsTitleByParental(de12, {
      kind: "movie",
      contentRating: "R",
      contentRatings: { US: "R", DE: "12" },
      tags: [],
    }),
    true,
  )
  // Exact DE rating wins in the stricter direction too (FSK 16 blocked despite US PG).
  assert.equal(
    allowsTitleByParental(de12, {
      kind: "movie",
      contentRating: "PG",
      contentRatings: { US: "PG", DE: "16" },
      tags: [],
    }),
    false,
  )
  // Without a DE certification, cross-country tier fallback allows milder US PG (tier 10 <= 12)
  // and blocks stricter US PG-13 (tier 14 > 12) and TV-MA (tier 17 > 12).
  assert.equal(
    allowsTitleByParental(de12, {
      kind: "movie",
      contentRating: "PG",
      contentRatings: { US: "PG" },
      tags: [],
    }),
    true,
  )
  assert.equal(
    allowsTitleByParental(de12, {
      kind: "movie",
      contentRating: "PG-13",
      contentRatings: { US: "PG-13" },
      tags: [],
    }),
    false,
  )
  assert.equal(
    allowsTitleByParental(de12, {
      kind: "show",
      contentRating: "TV-PG",
      contentRatings: { US: "TV-PG" },
      tags: [],
    }),
    true,
  )
  assert.equal(
    allowsTitleByParental(de12, {
      kind: "show",
      contentRating: "TV-MA",
      contentRatings: { US: "TV-MA" },
      tags: [],
    }),
    false,
  )
})
