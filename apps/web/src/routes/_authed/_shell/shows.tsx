import { createFileRoute, redirect } from "@tanstack/solid-router"

import { KindPage, kindPageLoader } from "@/components/browse/kind-page"
import { KindSearch } from "@/lib/browse-search"
import { reloadOnEnter } from "@/lib/route-loading"
import { isPhone } from "@/lib/viewport"

export const Route = createFileRoute("/_authed/_shell/shows")({
  validateSearch: KindSearch,
  // On a phone this is the Media tab, whose kind is one of its filters.
  beforeLoad: ({ search }) => {
    if (isPhone())
      throw redirect({
        to: "/media",
        search: { ...search, kind: "show" },
        replace: true,
      })
  },
  loaderDeps: ({ search }) => search,
  shouldReload: reloadOnEnter,
  loader: ({ context: { queryClient }, deps }) =>
    kindPageLoader(queryClient, "show", deps),
  component: ShowsPage,
})

function ShowsPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <KindPage
      kind="show"
      search={search()}
      update={(patch) =>
        void navigate({
          search: (prev) => ({ ...prev, ...patch }),
          replace: true,
          resetScroll: false,
        })
      }
    />
  )
}
