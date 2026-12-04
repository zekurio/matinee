import type { User, ViewerProfile } from "@matinee/contracts"
import { useQueryClient } from "@tanstack/solid-query"
import { useRouter } from "@tanstack/solid-router"

import { tr } from "@/i18n"
import { client, orpc } from "@/lib/rpc"
import {
  forgetProfileChoice,
  rebuildProfileViews,
  selectProfile,
} from "@/stores/profile"

/*
 * Viewing profiles: one per person on an account, each with its own
 * progress, favorites, and preferences. The server decides what each may
 * do; these only switch between them and word what they are.
 */

/** The account's profiles, which also answer while the active one is locked. */
export function viewingProfilesOptions() {
  return orpc.account.profiles.list.queryOptions()
}

/**
 * Whether the request acts for the whole account: a full sign-in as the
 * primary profile. Only then may it change how the account signs in,
 * approve a device, or manage profiles.
 */
export function actsForAccount(
  user: Pick<User, "sessionScope" | "activeProfile">,
): boolean {
  return user.sessionScope === "full" && user.activeProfile.isPrimary
}

/** "Main profile", "Limited", or nothing, under a profile's name. */
export function profileKind(profile: ViewerProfile): string | null {
  if (profile.isPrimary) return tr("profiles.kind.primary")
  return profile.limits ? tr("profiles.kind.limited") : null
}

/**
 * Forgets what the server sent for the profile before, and asks again as
 * the one now set. Every view under the profile boundary is built again,
 * as a language switch builds them, since a query a view kept watching
 * wouldn't notice it was forgotten; so each query and live stream starts
 * over, and the router asks for the user again.
 */
function useReload() {
  const queryClient = useQueryClient()
  const router = useRouter()
  return async () => {
    queryClient.clear()
    rebuildProfileViews()
    await router.invalidate()
  }
}

/**
 * Switches the tab from the profile `from` to a profile it may act as now:
 * one without a PIN, or one unlocked on this session. Leaving a profile
 * with a PIN locks it on the session first, so switching back takes the
 * PIN again.
 */
export function useSwitchProfile() {
  const reload = useReload()
  return async (
    id: string,
    from: Pick<ViewerProfile, "id" | "hasPin" | "unlocked">,
  ) => {
    if (from.id !== id && from.hasPin && from.unlocked) {
      await client.account.profiles.lock({ id: from.id })
    }
    selectProfile(id)
    await reload()
  }
}

/** Shows "Who's watching?" again, which switches once someone picks. */
export function askWhoIsWatching(): void {
  forgetProfileChoice()
}

/**
 * Locks the profile in use on this session, so getting back in takes its
 * PIN, and shows the picker. A pinned session gets only the PIN prompt.
 */
export function useLockProfile() {
  const reload = useReload()
  return async (user: User) => {
    await client.account.profiles.lock({ id: user.activeProfile.id })
    if (user.pinnedProfileId === null) forgetProfileChoice()
    await reload()
  }
}
