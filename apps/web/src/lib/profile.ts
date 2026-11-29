import type { Profile } from "@matinee/contracts"

import { orpc } from "./rpc"

/** Query options for reading a user profile by username. */
export function profileOptions(username: string) {
  return orpc.profiles.get.queryOptions({ input: { username } })
}

/** The name shown for a profile: display name when set, else username. */
export function profileDisplayName(profile: Profile): string {
  return profile.user.displayName ?? profile.user.username
}
