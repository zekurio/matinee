import type { CatalogRef, TitleTracking } from "@matinee/contracts"

import { can, type Viewer } from "../../access/viewer"
import { type Seer, seesLibrary } from "../../access/visible"
import type { Routing } from "./connections"
import type { TrackedTitle } from "./types"

/** A tracked title with the connection metadata needed for linking and UI. */
export type StoredTracked = TrackedTitle & {
  connectionId: string
  connectionName: string
  sourceName: string
  remoteUrl: string | null
}

/** Minimal router shape needed to map a connection's folder to a library. */
export type FolderRouter = Pick<Routing, "libraryForFolder">

const byConnection = new Map<string, StoredTracked[]>()

/** Whether any connection has synced tracked titles into memory. */
export function hasTracked(): boolean {
  for (const items of byConnection.values()) {
    if (items.length > 0) return true
  }
  return false
}

/**
 * Replaces the tracked titles cached for one connection.
 * Returns true only when the synced snapshot changed.
 */
export function setTracked(
  connectionId: string,
  items: StoredTracked[],
): boolean {
  const prev = byConnection.get(connectionId)
  if (prev && JSON.stringify(prev) === JSON.stringify(items)) return false
  byConnection.set(connectionId, items)
  return true
}

/** Drops all cached tracked titles for a removed connection. */
export function clearTracked(connectionId: string): boolean {
  return byConnection.delete(connectionId)
}

/** Clears every connection's tracked cache (used by tests). */
export function clearAllTracked(): void {
  byConnection.clear()
}

function matchesExternalIds(
  candidate: Record<string, string>,
  wanted: Record<string, string>,
): boolean {
  for (const [site, id] of Object.entries(wanted)) {
    if (id && candidate[site] === id) return true
  }
  return false
}

/**
 * Finds the best matching tracked title visible to `viewer`.
 *
 * Every candidate's `rootFolderPath` must map through `routing` to a
 * Matinee library the viewer can see, so holdings from hidden libraries
 * never leak into availability, search, or title views.
 */
export function findTrackedForViewer(
  viewer: Seer,
  routing: FolderRouter,
  query: {
    kind: CatalogRef["kind"]
    externalIds: Record<string, string>
    libraryId?: string | null
  },
): { tracked: StoredTracked; libraryId: string } | null {
  let best: { tracked: StoredTracked; libraryId: string } | null = null
  for (const items of byConnection.values()) {
    for (const item of items) {
      if (item.kind !== query.kind) continue
      if (!matchesExternalIds(item.externalIds, query.externalIds)) continue
      const mapped = routing.libraryForFolder(
        item.connectionId,
        item.rootFolderPath,
        item.kind,
      )
      if (!mapped || !seesLibrary(viewer, mapped.id)) continue
      if (query.libraryId && mapped.id !== query.libraryId) continue
      if (!best) {
        best = { tracked: item, libraryId: mapped.id }
        continue
      }
      // Prefer actively downloading or monitored matches over unmonitored ones.
      if (item.downloading && !best.tracked.downloading) {
        best = { tracked: item, libraryId: mapped.id }
      } else if (
        item.monitored &&
        !best.tracked.monitored &&
        !best.tracked.downloading
      ) {
        best = { tracked: item, libraryId: mapped.id }
      }
    }
  }
  return best
}

/**
 * Converts a visible tracked title into the contract's `TitleTracking`.
 * `remoteUrl` is exposed only to viewers allowed to inspect admin requests.
 */
export function toTitleTracking(
  viewer: Viewer,
  tracked: StoredTracked,
): TitleTracking {
  const admin = can(viewer, "adminRequest.read")
  return {
    sourceName: tracked.sourceName,
    monitored: tracked.monitored,
    nextAiring: tracked.nextAiring,
    downloading: tracked.downloading,
    progress: tracked.downloading ? tracked.progress : null,
    etaSeconds: tracked.downloading ? tracked.etaSeconds : null,
    remoteUrl: admin ? tracked.remoteUrl : null,
  }
}
