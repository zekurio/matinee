import { createFileRoute, redirect } from "@tanstack/solid-router"

import { KindPage, kindPageLoader } from "@/components/browse/kind-page"
import { KindSearch } from "@/lib/browse-search"
import { reloadOnEnter } from "@/lib/route-loading"
import { isPhone } from "@/lib/viewport"

export const Route = createFileRoute("/_authed/_shell/movies")({
  validateSearch: KindSearch,
  // On a phone this is the Media tab, whose kind is one of its filters, as in
  // the Flutter app.
  beforeLoad: ({ search }) => {
    if (isPhone())
      throw redirect({
        to: "/media",
        search: { ...search, kind: "movie" },
        replace: true,
      })
  },
  loaderDeps: ({ search }) => search,
  shouldReload: reloadOnEnter,
  loader: ({ context: { queryClient }, deps }) =>
    kindPageLoader(queryClient, "movie", deps),
  component: MoviesPage,
})

function MoviesPage() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <KindPage
      kind="movie"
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
