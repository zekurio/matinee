import assert from "node:assert/strict"
import test from "node:test"

// The auth modules build a pool on import, which pure claim and group helpers
// never ask to connect; they only need DATABASE_URL to exist.
process.env.DATABASE_URL ??= "postgres://matinee@localhost/matinee"

const {
  checkAllowedGroups,
  claimAccess,
  claimGroups,
  claimRole,
  claimString,
  claimValue,
  matchesAnyGroup,
  resolveOidcRole,
} = await import("./oidc-claims")
const { assertAllowedGroups, GROUPS_UNVERIFIED, NOT_IN_ALLOWED_GROUPS } =
  await import("./oidc")
const { buildLogoutUrl, safeEndSessionEndpoint } = await import("./oidc-client")
const { getRecentOidcClaims, recordRecentOidcClaims, sanitizeOidcClaims } =
  await import("./oidc-inspector")
const { matchProviderGroups } = await import("../access/groups")

test("claimValue traverses dotted paths while preferring exact keys and ignoring prototype keys", () => {
  const claims = {
    "a.b": "flat-winner",
    a: { b: "nested-loser" },
    realm_access: { roles: ["offline_access", "admin"] },
    resource_access: {
      matinee: { roles: ["user"] },
    },
    profile: { username: "  ada  ", display: { full: "Ada Lovelace" } },
  }

  assert.equal(claimValue(claims, "a.b"), "flat-winner")
  assert.deepEqual(claimValue(claims, "realm_access.roles"), [
    "offline_access",
    "admin",
  ])
  assert.deepEqual(claimValue(claims, "resource_access.matinee.roles"), [
    "user",
  ])
  assert.equal(claimValue(claims, "profile.username"), "  ada  ")
  assert.equal(claimValue(claims, "profile.display.full"), "Ada Lovelace")
  assert.equal(claimValue(claims, ""), undefined)
  assert.equal(claimValue(claims, "missing.path"), undefined)
  assert.equal(claimValue(claims, "constructor.prototype"), undefined)
  assert.equal(claimValue(claims, "profile.toString"), undefined)
})

test("claimString reads both flat and dotted paths and trims whitespace", () => {
  const claims = {
    preferred_username: "  ada ",
    profile: {
      handle: "  ada.lovelace ",
      name: "   ",
      fullName: "Ada Lovelace",
      count: 42,
    },
  }

  assert.equal(claimString(claims, "preferred_username"), "ada")
  assert.equal(claimString(claims, "profile.handle"), "ada.lovelace")
  assert.equal(claimString(claims, "profile.fullName"), "Ada Lovelace")
  assert.equal(claimString(claims, "profile.name"), undefined)
  assert.equal(claimString(claims, "profile.count"), undefined)
  assert.equal(claimString(claims, ""), undefined)
})

test("claimRole resolves dotted paths and lists with admin taking precedence", () => {
  const keycloakClaims = {
    realm_access: { roles: ["offline_access", "user", "ADMIN"] },
    resource_access: {
      matinee: { roles: ["  user  ", "unrelated"] },
      other: { roles: ["unrelated"] },
    },
  }

  assert.equal(claimRole(keycloakClaims, "realm_access.roles"), "admin")
  assert.equal(
    claimRole(keycloakClaims, "resource_access.matinee.roles"),
    "user",
  )
  assert.equal(
    claimRole(keycloakClaims, "resource_access.other.roles"),
    undefined,
  )
  assert.equal(claimRole({ matinee_role: " admin " }, "matinee_role"), "admin")
  assert.equal(claimRole({ matinee_role: "admin" }, ""), undefined)
})

test("claimGroups traverses dotted paths, deduplicates, and fails safe on userinfo failure", () => {
  const claims = {
    realm_access: {
      roles: [" family ", "kids", "family", "", 123],
    },
  }

  assert.deepEqual(claimGroups(claims, "realm_access.roles", false), [
    "family",
    "kids",
  ])
  assert.deepEqual(claimGroups(claims, "missing.groups", false), [])
  assert.equal(claimGroups(claims, "missing.groups", true), undefined)
  assert.equal(claimGroups(claims, "", false), undefined)
})

test("claimAccess resolves dotted policy claims and respects userinfo failure safety", async () => {
  const claims = {
    custom: {
      policy: JSON.stringify({
        libraries: "all",
        downloads: true,
        maxStreams: 3,
      }),
    },
  }

  const parsed = await claimAccess(claims, "custom.policy", false)
  assert.deepEqual(parsed, {
    libraries: { all: true, ids: [] },
    downloads: true,
    maxStreams: 3,
  })
  assert.equal(await claimAccess(claims, "custom.missing", false), null)
  assert.equal(await claimAccess(claims, "custom.missing", true), undefined)
  assert.equal(await claimAccess(claims, "", false), undefined)
})

test("claimAccess carries maxProfiles and refuses one past the limit", async () => {
  const claims = {
    ok: { libraries: "all", maxProfiles: 4 },
    tooMany: { libraries: "all", maxProfiles: 21 },
  }
  assert.deepEqual(await claimAccess(claims, "ok", false), {
    libraries: { all: true, ids: [] },
    maxProfiles: 4,
  })
  assert.equal(await claimAccess(claims, "tooMany", false), undefined)
})

test("resolveOidcRole maps configured adminGroups case-insensitively and preserves roleClaim compatibility", () => {
  // Pure group-based admin mapping (no roleClaim sent by IdP, e.g. /setup).
  assert.equal(
    resolveOidcRole(
      {},
      { roleClaim: "matinee_role", adminGroups: ["matinee-admins"] },
      ["  Matinee-Admins  ", "family"],
    ),
    "admin",
  )

  // Non-member with verified groups resolves to user so removed admins are demoted.
  assert.equal(
    resolveOidcRole(
      {},
      { roleClaim: "matinee_role", adminGroups: ["matinee-admins"] },
      ["family"],
    ),
    "user",
  )

  // Explicit roleClaim = "admin" still grants admin even outside adminGroups.
  assert.equal(
    resolveOidcRole(
      { resource_access: { matinee: { roles: ["admin"] } } },
      {
        roleClaim: "resource_access.matinee.roles",
        adminGroups: ["matinee-admins"],
      },
      ["family"],
    ),
    "admin",
  )

  // When groups couldn't be verified (userinfo failure), do not demote via adminGroups.
  assert.equal(
    resolveOidcRole(
      {},
      { roleClaim: "matinee_role", adminGroups: ["matinee-admins"] },
      undefined,
    ),
    undefined,
  )

  // With adminGroups empty, existing roleClaim-only behavior stays intact.
  assert.equal(
    resolveOidcRole({}, { roleClaim: "matinee_role", adminGroups: [] }, [
      "family",
    ]),
    undefined,
  )
})

test("checkAllowedGroups and assertAllowedGroups enforce allowlist with admin bypass and userinfo failure safety", () => {
  // Empty allowlist lets everyone in.
  assert.equal(
    checkAllowedGroups(
      { groups: undefined, role: undefined },
      { allowedGroups: [], adminGroups: [] },
    ),
    "allowed",
  )

  const settings = {
    allowedGroups: ["matinee-users", "family"],
    adminGroups: ["matinee-admins"],
  }

  // Case-insensitive trimmed match against allowedGroups.
  assert.equal(
    checkAllowedGroups(
      { groups: ["  MATINEE-USERS "], role: "user" },
      settings,
    ),
    "allowed",
  )

  // Non-member is denied.
  assert.equal(
    checkAllowedGroups({ groups: ["other"], role: "user" }, settings),
    "denied",
  )
  assert.throws(
    () =>
      assertAllowedGroups(
        {
          groups: ["other"],
          role: "user",
          label: "eve",
          subject: "sub-eve",
        },
        settings,
      ),
    { message: NOT_IN_ALLOWED_GROUPS },
  )

  // Admin via adminGroups is implicitly allowed even if not in allowedGroups.
  assert.equal(
    checkAllowedGroups({ groups: ["matinee-admins"], role: "admin" }, settings),
    "allowed",
  )
  // Admin via explicit roleClaim is implicitly allowed even with empty groups.
  assert.equal(
    checkAllowedGroups({ groups: [], role: "admin" }, settings),
    "allowed",
  )
  // Admin group membership alone bypasses even if role wasn't precomputed.
  assert.equal(
    checkAllowedGroups(
      { groups: ["Matinee-Admins"], role: undefined },
      settings,
    ),
    "allowed",
  )

  // Unverified groups (e.g. UserInfo failure) returns "unknown":
  // refresh fails safe, interactive sign-in rejects with a clear error.
  assert.equal(
    checkAllowedGroups({ groups: undefined, role: undefined }, settings),
    "unknown",
  )
  assert.throws(
    () =>
      assertAllowedGroups(
        {
          groups: undefined,
          role: undefined,
          label: "bob",
          subject: "sub-bob",
        },
        settings,
      ),
    { message: GROUPS_UNVERIFIED },
  )
})

test("matchesAnyGroup and matchProviderGroups support many-to-one OIDC group mappings", () => {
  assert.equal(matchesAnyGroup(["Alpha", "Beta"], ["  beta  "]), true)
  assert.equal(matchesAnyGroup(["Alpha"], ["Gamma"]), false)
  assert.equal(matchesAnyGroup([], ["Alpha"]), false)

  const groups = [
    { id: "everyone", everyone: true, providerGroups: ["family"] },
    {
      id: "family-id",
      everyone: false,
      providerGroups: ["family", "household", "9f42-guid"],
    },
    {
      id: "friends-id",
      everyone: false,
      providerGroups: ["friends", "trusted-guests"],
    },
    { id: "manual-id", everyone: false, providerGroups: [] },
  ]

  // Matches any of the configured provider groups case-insensitively and skips Everyone.
  assert.deepEqual(matchProviderGroups(groups, ["  9F42-GUID  "]), [
    "family-id",
  ])
  assert.deepEqual(matchProviderGroups(groups, ["Household", "Friends"]), [
    "family-id",
    "friends-id",
  ])
  assert.deepEqual(matchProviderGroups(groups, ["unknown"]), [])
  assert.deepEqual(matchProviderGroups(groups, []), [])
})

test("RP-initiated logout URL builder validates endpoint safety and appends client_id and post_logout_redirect_uri", () => {
  assert.equal(
    buildLogoutUrl(
      "https://id.example.com/application/o/matinee/end-session/",
      "matinee-client",
      "https://watch.example.com",
      false,
    ),
    "https://id.example.com/application/o/matinee/end-session/?client_id=matinee-client&post_logout_redirect_uri=https%3A%2F%2Fwatch.example.com%2Flogin",
  )

  // Loopback http is allowed even when allowHttp is false.
  assert.equal(
    safeEndSessionEndpoint("http://127.0.0.1:8080/logout", false),
    "http://127.0.0.1:8080/logout",
  )
  // Non-loopback plain http is rejected unless allowHttp is true.
  assert.equal(safeEndSessionEndpoint("http://id.lan:8080/logout", false), null)
  assert.equal(
    safeEndSessionEndpoint("http://id.lan:8080/logout", true),
    "http://id.lan:8080/logout",
  )

  // Unsafe schemes and empty inputs are rejected.
  assert.equal(
    buildLogoutUrl(
      "javascript:alert(1)",
      "matinee",
      "https://watch.test",
      true,
    ),
    null,
  )
  assert.equal(
    buildLogoutUrl(null, "matinee", "https://watch.test", false),
    null,
  )
  assert.equal(
    buildLogoutUrl(
      "https://id.example.com/logout",
      "",
      "https://watch.test",
      false,
    ),
    null,
  )
})

test("sanitizeOidcClaims strips tokens, secrets, and nested sensitive keys while caching recent claims", () => {
  const sanitized = sanitizeOidcClaims({
    sub: "user-123",
    preferred_username: "ada",
    groups: ["admins", "family"],
    access_token: "secret-access",
    id_token: "secret-id",
    refresh_token: "secret-refresh",
    client_secret: "shh",
    at_hash: "hash",
    nested: {
      role: "admin",
      password: "nope",
      custom_token: "hidden",
    },
  })

  assert.equal(sanitized.sub, "user-123")
  assert.equal(sanitized.preferred_username, "ada")
  assert.deepEqual(sanitized.groups, ["admins", "family"])
  assert.equal("access_token" in sanitized, false)
  assert.equal("id_token" in sanitized, false)
  assert.equal("refresh_token" in sanitized, false)
  assert.equal("client_secret" in sanitized, false)
  assert.equal("at_hash" in sanitized, false)
  assert.deepEqual(sanitized.nested, { role: "admin" })

  recordRecentOidcClaims("user-123", {
    sub: "user-123",
    preferred_username: "ada",
    access_token: "must-not-persist",
  })
  const cached = getRecentOidcClaims("user-123")
  assert.ok(cached)
  assert.equal(cached.claims.preferred_username, "ada")
  assert.equal("access_token" in cached.claims, false)
})
