import type { QueryClient } from "@tanstack/solid-query"
import { createRootRouteWithContext, Outlet } from "@tanstack/solid-router"

import { useNewBuildNotice } from "@/components/new-build-notice"
import { RouteError, RouteNotFound } from "@/components/route-error"
import { Toaster } from "@/kit/toast"

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    component: Root,
    errorComponent: RouteError,
    notFoundComponent: RouteNotFound,
  },
)

function Root() {
  useNewBuildNotice()
  return (
    <>
      <Outlet />
      <Toaster
        mobileOffset={{
          bottom:
            "calc(env(safe-area-inset-bottom) + 16px + var(--tab-bar-space, 0px))",
        }}
      />
    </>
  )
}
