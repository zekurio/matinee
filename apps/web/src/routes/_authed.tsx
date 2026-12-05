import type { User } from "@matinee/contracts"
import type { QueryClient } from "@tanstack/solid-query"
import { createFileRoute, Outlet, redirect } from "@tanstack/solid-router"

import { ProfileGate } from "@/components/profile-picker"
import { identifyBrowser } from "@/lib/client-name"
import { can } from "@/lib/permissions"
import { orpc } from "@/lib/rpc"
import { viewingProfilesOptions } from "@/lib/viewing-profiles"
import {
  adoptProfile,
  isProfileChosen,
  markProfileChosen,
} from "@/stores/profile"

/**
 * Settles which profile the tab acts as before anything renders: the one
 * the server answered as, and for a tab that hasn't picked one yet, the
 * list "Who's watching?" shows, so it doesn't flash the page first. An
 * account with one profile has nothing to pick.
 */
async function settleProfile(queryClient: QueryClient, user: User) {
  adoptProfile(user)
  const locked = !user.activeProfile.unlocked
  if (!locked && (user.pinnedProfileId !== null || isProfileChosen())) return
  const list = await queryClient
    .ensureQueryData(viewingProfilesOptions())
    .catch(() => null)
  if (!locked && list && list.profiles.length <= 1) markProfileChosen()
}

/**
 * Everything below needs a signed-in user. An admin who hasn't finished
 * setup goes back to it.
 */
export const Route = createFileRoute("/_authed")({
  beforeLoad: async ({ context, location }) => {
    const { user } = await context.queryClient.ensureQueryData(
      orpc.auth.session.queryOptions(),
    )
    if (user) {
      await settleProfile(context.queryClient, user)
      identifyBrowser(user)
    }
    // Only someone who can finish setup can have setup left, so nobody else waits for config.
    if (user && !can(user, "serverSetup.update")) return { user }
    const config = await context.queryClient.ensureQueryData(
      orpc.auth.config.queryOptions(),
    )
    if (user) {
      if (config.setup) throw redirect({ to: "/setup" })
      return { user }
    }
    if (config.setup?.accountRequired) throw redirect({ to: "/setup" })
    throw redirect({ to: "/login", search: { redirect: location.href } })
  },
  component: Authed,
})

function Authed() {
  const context = Route.useRouteContext()
  return (
    <ProfileGate user={context().user}>
      <Outlet />
    </ProfileGate>
  )
}
