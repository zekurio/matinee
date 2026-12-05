import type { QueryClient } from "@tanstack/solid-query"

import { useLiveQuery } from "@/lib/live-query"
import { orpc } from "@/lib/rpc"

import { onlySeason } from "./seasons"

export function titleOptions(id: string) {
  return orpc.titles.get.queryOptions({ input: { id } })
}

/**
 * Keep the last title visible through refetches. The Solid Query RC's
 * async data projection can restart on successive mutation invalidations.
 */
export function useTitle(id: () => string) {
  return useLiveQuery(() => titleOptions(id()))
}

export function seasonItemsOptions(id: string, season: number | null) {
  return orpc.titles.items.queryOptions({ input: { id, season } })
}

export async function preloadTitle(queryClient: QueryClient, id: string) {
  const options = titleOptions(id)
  const title = await queryClient
    .ensureQueryData({
      ...options,
      revalidateIfStale: true,
    })
    .catch(() => undefined)
  // Only a show with one season lists its episodes on its own page.
  const season = title ? onlySeason(title) : undefined
  if (season)
    await queryClient.prefetchQuery(seasonItemsOptions(id, season.number))
}
