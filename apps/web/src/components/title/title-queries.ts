import type { Title } from "@matinee/contracts"
import {
  type QueryClient,
  QueryObserver,
  type QueryObserverResult,
  useQueryClient,
} from "@tanstack/solid-query"
import { createMemo, from } from "solid-js"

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
  const queryClient = useQueryClient()
  return createMemo(() => {
    const options = titleOptions(id())
    return from<QueryObserverResult<Title>>((next) => {
      const observer = new QueryObserver(queryClient, options)
      const unsubscribe = observer.subscribe(next)
      next(observer.getCurrentResult())
      return unsubscribe
    })
  })
}

export function seasonItemsOptions(id: string, season: number | null) {
  return orpc.titles.items.queryOptions({ input: { id, season } })
}

/** A title's extras, which no season's files include. */
export function extrasOptions(id: string) {
  return orpc.titles.items.queryOptions({ input: { id, extras: true } })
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
