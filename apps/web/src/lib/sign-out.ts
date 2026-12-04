import { useMutation, useQueryClient } from "@tanstack/solid-query"
import { useNavigate } from "@tanstack/solid-router"

import { client } from "@/lib/rpc"
import { clearProfile } from "@/stores/profile"

/**
 * Signs out, forgets everything the server sent and the tab's profile, and
 * either redirects to the OIDC provider's end_session_endpoint or goes to
 * the login page with `?local` so auto-redirect doesn't immediately sign
 * the user back in.
 */
export function useSignOut() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  return useMutation(() => ({
    mutationFn: () => client.auth.signOut(),
    onSuccess: async (result) => {
      queryClient.clear()
      // The next sign-in, maybe of someone else, starts without a profile.
      clearProfile()
      if (result.logoutUrl) {
        window.location.assign(result.logoutUrl)
        return
      }
      await navigate({ to: "/login", search: { local: true } })
    },
  }))
}
