import assert from "node:assert/strict"
import test from "node:test"

import {
  type AccessPolicy,
  DEVICE_PERMISSIONS,
  MANAGES_NOTHING,
  MAX_PROFILES_LIMIT,
  MIN_BITRATE_LIMIT,
  type ParentalPolicy,
} from "@matinee/contracts"

import {
  allowsTitleByParental,
  resolveParental,
  stricterParental,
} from "./parental"
import {
  ACCOUNT_ONLY_PERMISSIONS,
  allowsPermission,
  clampAccess,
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
    maxProfiles: 0,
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
    allowsPermission(regular, { kind: "session" }, "media.download"),
    true,
  )
  assert.equal(
    allowsPermission(regular, { kind: "session" }, "library.scan"),
    false,
  )

  // API token narrows account permissions.
  assert.equal(
    allowsPermission(
      regular,
      { kind: "apiToken", permissions: ["media.download"] },
      "media.download",
    ),
    true,
  )
  assert.equal(
    allowsPermission(
      regular,
      { kind: "apiToken", permissions: ["media.download"] },
      "request.create",
    ),
    false,
  )

  // API token can never grant a permission the account lost or never had.
  assert.equal(
    allowsPermission(
      regular,
      { kind: "apiToken", permissions: ["all"] },
      "library.scan",
    ),
    false,
  )

  // Admin with a scoped token is still bounded by the token.
  assert.equal(
    allowsPermission(
      admin,
      { kind: "apiToken", permissions: ["library.scan"] },
      "library.scan",
    ),
    true,
  )
  assert.equal(
    allowsPermission(
      admin,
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

test("maxProfiles takes the most generous group and the override", () => {
  assert.equal(mostGenerous([]).maxProfiles, 0)
  assert.equal(
    mostGenerous([policy({ maxProfiles: 2 }), policy({ maxProfiles: 5 })])
      .maxProfiles,
    5,
  )
  const base = policy({ maxProfiles: 3 })
  assert.equal(withOverride(base, {}).maxProfiles, 3)
  assert.equal(withOverride(base, { maxProfiles: 0 }).maxProfiles, 0)
  assert.equal(EVERYTHING.maxProfiles, MAX_PROFILES_LIMIT)
  // An admin may always add the most.
  assert.equal(toAccess(base, true).maxProfiles, MAX_PROFILES_LIMIT)
  assert.equal(toAccess(base, false).maxProfiles, 3)
})

test("a device session only does what DEVICE_PERMISSIONS covers", () => {
  const account = toAccess(
    policy({
      libraries: { all: true, ids: [] },
      downloads: true,
      requests: "ask",
      apiTokens: true,
    }),
  )
  const device = { kind: "session", permissions: DEVICE_PERMISSIONS } as const
  assert.equal(allowsPermission(account, device, "media.play"), true)
  assert.equal(allowsPermission(account, device, "media.download"), true)
  assert.equal(allowsPermission(account, device, "preference.update"), true)
  assert.equal(allowsPermission(account, device, "account.update"), false)
  assert.equal(allowsPermission(account, device, "apiToken.create"), false)
  assert.equal(allowsPermission(account, device, "passkey.create"), false)
  // Nor what the account lacks, though the device scope names it.
  const noDownloads = toAccess(policy({ downloads: false }))
  assert.equal(allowsPermission(noDownloads, device, "media.download"), false)
  // An admin's device session is still a device session.
  const admin = toAccess(EVERYTHING, true)
  assert.equal(allowsPermission(admin, device, "adminUser.delete"), false)
  assert.equal(allowsPermission(admin, device, "media.play"), true)
})

test("the primary profile keeps its account's access as it is", () => {
  const account = toAccess(policy({ maxProfiles: 4, downloads: true }))
  assert.equal(clampAccess(account, null, true), account)
  assert.equal(
    clampAccess(account, { downloads: false, maxStreams: 1 }, true),
    account,
  )
})

test("a profile only narrows its account's access", () => {
  const account = toAccess(
    policy({
      libraries: { all: false, ids: ["movies", "shows"] },
      maxBitrate: 20_000_000,
      transcode: true,
      maxStreams: 4,
      downloads: true,
      requests: "add",
      apiTokens: true,
      maxProfiles: 3,
    }),
  )
  const kid = clampAccess(
    account,
    {
      libraries: { all: false, ids: ["shows", "elsewhere"] },
      maxBitrate: 40_000_000,
      transcode: false,
      maxStreams: 1,
      downloads: false,
      requests: "ask",
    },
    false,
  )
  // Only libraries both open; a limit looser than the account's doesn't lift it.
  assert.deepEqual([...(kid.libraries ?? [])], ["shows"])
  assert.equal(kid.maxBitrate, 20_000_000)
  assert.equal(kid.transcode, false)
  assert.equal(kid.maxStreams, 1)
  assert.equal(kid.maxProfiles, 0)
  const session = { kind: "session" } as const
  assert.equal(allowsPermission(kid, session, "media.download"), false)
  assert.equal(allowsPermission(kid, session, "request.create"), true)
  assert.equal(allowsPermission(kid, session, "request.autoApprove"), false)
  // A profile never looks after the account.
  assert.equal(allowsPermission(kid, session, "apiToken.create"), false)
  for (const permission of ACCOUNT_ONLY_PERMISSIONS) {
    assert.equal(allowsPermission(kid, session, permission), false, permission)
  }
  assert.equal(allowsPermission(kid, session, "media.play"), true)
  assert.equal(allowsPermission(kid, session, "party.create"), true)

  // A profile that asks for more than its account still gets the account's.
  const greedy = clampAccess(
    toAccess(policy({ requests: "off", downloads: false, transcode: false })),
    { requests: "add", downloads: true, transcode: true },
    false,
  )
  assert.equal(allowsPermission(greedy, session, "request.create"), false)
  assert.equal(allowsPermission(greedy, session, "media.download"), false)
  assert.equal(greedy.transcode, false)

  // Kept out of watch parties.
  const solo = clampAccess(account, { parties: false }, false)
  assert.equal(allowsPermission(solo, session, "party.create"), false)
  assert.equal(allowsPermission(solo, session, "party.read"), false)
  assert.equal(allowsPermission(solo, session, "media.play"), true)
})

test("an admin's other profiles are no admins and keep their parental controls", () => {
  const admin = toAccess(EVERYTHING, true)
  const kid = clampAccess(
    admin,
    {
      parental: parental({
        maxContentRating: { country: "US", rating: "PG" },
      }),
    },
    false,
  )
  const session = { kind: "session" } as const
  assert.equal(allowsPermission(kid, session, "all"), false)
  assert.equal(allowsPermission(kid, session, "adminUser.delete"), false)
  assert.equal(allowsPermission(kid, session, "library.scan"), false)
  assert.equal(allowsPermission(kid, session, "media.play"), true)
  assert.ok(kid.parental)
  assert.equal(
    allowsTitleByParental(kid.parental, {
      kind: "movie",
      contentRating: "R",
      tags: [],
    }),
    false,
  )
  assert.equal(
    allowsTitleByParental(kid.parental, {
      kind: "movie",
      contentRating: "G",
      tags: [],
    }),
    true,
  )
})

test("stricterParental keeps every rule of both", () => {
  const account = parental({
    maxContentRating: { country: "US", rating: "PG-13" },
    blockUnratedMovies: true,
    blockedTags: ["Horror"],
    allowedTags: ["Family", "Kids"],
  })
  const profile = parental({
    maxContentRating: { country: "US", rating: "PG" },
    blockUnratedShows: true,
    blockedTags: ["horror", "Gore"],
    allowedTags: ["kids", "Animation"],
  })
  const { policy: both, matchesNothing } = stricterParental(account, profile)
  assert.equal(matchesNothing, false)
  assert.deepEqual(both?.maxContentRating, { country: "US", rating: "PG" })
  assert.equal(both?.blockUnratedMovies, true)
  assert.equal(both?.blockUnratedShows, true)
  assert.deepEqual(both?.blockedTags, ["Horror", "Gore"])
  assert.deepEqual(both?.allowedTags, ["Kids"])

  // One side without a rule leaves the other's.
  assert.deepEqual(stricterParental(null, profile).policy, profile)
  assert.deepEqual(
    stricterParental(parental({ allowedTags: [] }), profile).policy
      ?.allowedTags,
    ["kids", "Animation"],
  )
})

test("allowlists that share no tag let no title through", () => {
  const account = toAccess(
    policy({
      libraries: { all: true, ids: [] },
      parental: parental({ allowedTags: ["Family"] }),
    }),
  )
  const kid = clampAccess(
    account,
    { parental: parental({ allowedTags: ["Anime"] }) },
    false,
  )
  assert.ok(kid.parental)
  assert.equal(kid.parental.matchesNothing, true)
  for (const tags of [["Family"], ["Anime"], ["family", "anime"], []]) {
    assert.equal(
      allowsTitleByParental(kid.parental, {
        kind: "movie",
        contentRating: "G",
        tags,
      }),
      false,
    )
  }
})
