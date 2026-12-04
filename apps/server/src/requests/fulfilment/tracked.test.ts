import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, test } from "node:test"

import type { Permission } from "@matinee/contracts"
import type { LibraryRow } from "@matinee/db"

import type { Viewer } from "../../access/viewer"
import type { FolderRouter, StoredTracked } from "./tracked"

process.env.DATABASE_URL ??= "postgres://matinee@localhost/matinee"
const {
  clearAllTracked,
  clearTracked,
  findTrackedForViewer,
  hasTracked,
  setTracked,
  toTitleTracking,
} = await import("./tracked")

function makeTracked(overrides: Partial<StoredTracked> = {}): StoredTracked {
  return {
    connectionId: "conn-1",
    connectionName: "Sonarr",
    sourceName: "Sonarr",
    remoteUrl: "https://sonarr.example/series/harry-potter",
    kind: "show",
    remoteId: 42,
    remoteRef: { id: 42, slug: "harry-potter" },
    externalIds: { tvdb: "429754", tmdb: "253905" },
    rootFolderPath: "/media/tv",
    monitored: true,
    hasFile: false,
    status: "upcoming",
    waitingForRelease: true,
    releaseDate: "2026-12-25",
    nextAiring: "2026-12-25",
    downloading: false,
    progress: null,
    etaSeconds: null,
    seasons: [],
    ...overrides,
  }
}

function makeViewer(options: {
  libraries: ReadonlySet<string> | null
  permissions: readonly Permission[]
  tokenPermissions?: readonly Permission[]
}): Viewer {
  const now = new Date("2026-11-01T00:00:00Z")
  const access = {
    libraries: options.libraries,
    maxBitrate: null,
    transcode: true,
    requestLimit: null,
    maxStreams: null,
    permissions: options.permissions,
    withheld: [],
    maxProfiles: 0,
    parental: null,
  }
  return {
    id: "user-1",
    username: "alice",
    displayName: "Alice",
    role: "user",
    accessOverride: null,
    accessOverrideSource: "manual",
    avatarId: null,
    avatarSource: "provider",
    avatarUrl: null,
    shareFavorites: false,
    shareStats: false,
    passwordHash: null,
    disabledAt: null,
    expiresAt: null,
    createdAt: now,
    updatedAt: now,
    credential: options.tokenPermissions
      ? {
          kind: "apiToken",
          id: "tok-1",
          permissions: options.tokenPermissions,
          profileId: null,
        }
      : {
          kind: "session",
          id: "sess-1",
          scope: "full",
          pinnedProfileId: null,
        },
    clientName: null,
    access,
    accountAccess: access,
    profile: {
      id: "profile-1",
      userId: "user-1",
      isPrimary: true,
      name: "Alice",
      avatarId: null,
      avatarSource: "none",
      avatarUrl: null,
      pinHash: null,
      pinFailures: 0,
      pinLockedUntil: null,
      playbackPreferences: null,
      showSpecials: true,
      limits: null,
      createdAt: now,
      updatedAt: now,
    },
    profileUnlocked: true,
    showSpecials: true,
  }
}

function makeLibrary(id: string, name: string): LibraryRow {
  const now = new Date("2026-11-01T00:00:00Z")
  return {
    id,
    name,
    kind: "shows",
    metadataLanguage: "en",
    ratingCountry: null,
    metadataProvider: null,
    lastScannedAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

const folderMap = new Map<string, LibraryRow>([
  ["conn-1:/media/tv", makeLibrary("lib-tv", "TV")],
  ["conn-1:/media/private-tv", makeLibrary("lib-private", "Private TV")],
  ["conn-2:/media/tv", makeLibrary("lib-tv", "TV")],
])

const routing: FolderRouter = {
  libraryForFolder(connectionId, folder) {
    if (!folder) return null
    return folderMap.get(`${connectionId}:${folder}`) ?? null
  },
}

beforeEach(() => clearAllTracked())
afterEach(() => clearAllTracked())

describe("tracked cache visibility and matching", () => {
  test("tracks snapshot changes and connection clearing", () => {
    const item = makeTracked()
    assert.equal(hasTracked(), false)
    assert.equal(setTracked("conn-1", [item]), true)
    assert.equal(setTracked("conn-1", [item]), false)
    assert.equal(hasTracked(), true)
    assert.equal(clearTracked("conn-1"), true)
    assert.equal(hasTracked(), false)
  })

  test("never leaks titles tracked in libraries hidden from the viewer", () => {
    setTracked("conn-1", [makeTracked({ rootFolderPath: "/media/private-tv" })])
    const restricted = {
      access: { libraries: new Set(["lib-tv"]), parental: null },
    }
    const allowed = {
      access: { libraries: new Set(["lib-private"]), parental: null },
    }
    const query = { kind: "show" as const, externalIds: { tvdb: "429754" } }

    assert.equal(findTrackedForViewer(restricted, routing, query), null)
    const hit = findTrackedForViewer(allowed, routing, query)
    assert.equal(hit?.libraryId, "lib-private")
    assert.equal(hit?.tracked.remoteId, 42)
  })

  test("ignores titles whose root folder maps to no Matinee library", () => {
    setTracked("conn-1", [
      makeTracked({ rootFolderPath: "/unmapped/downloads" }),
    ])
    const allLibraries = { access: { libraries: null, parental: null } }
    assert.equal(
      findTrackedForViewer(allLibraries, routing, {
        kind: "show",
        externalIds: { tvdb: "429754" },
      }),
      null,
    )
  })

  test("scopes lookup by libraryId and prefers downloading or monitored entries", () => {
    setTracked("conn-1", [
      makeTracked({
        remoteId: 10,
        monitored: false,
        downloading: false,
        rootFolderPath: "/media/tv",
      }),
    ])
    setTracked("conn-2", [
      makeTracked({
        connectionId: "conn-2",
        remoteId: 20,
        monitored: true,
        downloading: true,
        progress: 0.4,
        rootFolderPath: "/media/tv",
      }),
    ])
    const allLibraries = { access: { libraries: null, parental: null } }

    const best = findTrackedForViewer(allLibraries, routing, {
      kind: "show",
      externalIds: { tmdb: "253905" },
    })
    assert.equal(best?.tracked.remoteId, 20)

    assert.equal(
      findTrackedForViewer(allLibraries, routing, {
        kind: "show",
        externalIds: { tmdb: "253905" },
        libraryId: "lib-other",
      }),
      null,
    )
  })
})

describe("toTitleTracking", () => {
  test("exposes remoteUrl only to viewers holding adminRequest.read", () => {
    const tracked = makeTracked({
      downloading: true,
      progress: 0.5,
      etaSeconds: 120,
    })

    const regular = makeViewer({ libraries: null, permissions: [] })
    const admin = makeViewer({
      libraries: null,
      permissions: ["adminRequest.read"],
    })
    const narrowedToken = makeViewer({
      libraries: null,
      permissions: ["adminRequest.read"],
      tokenPermissions: ["request.create"],
    })

    assert.equal(toTitleTracking(regular, tracked).remoteUrl, null)
    assert.equal(toTitleTracking(narrowedToken, tracked).remoteUrl, null)
    assert.equal(
      toTitleTracking(admin, tracked).remoteUrl,
      "https://sonarr.example/series/harry-potter",
    )
    assert.equal(toTitleTracking(regular, tracked).progress, 0.5)
    assert.equal(toTitleTracking(regular, tracked).etaSeconds, 120)
  })
})
