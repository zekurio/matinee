import type { AdminUser, CreatedRecoveryLink } from "@matinee/contracts"
import { createSignal } from "solid-js"

/** What the users panel asks about before it does it. */
export type UserAction =
  | "role"
  | "disable"
  | "enable"
  | "sign-out"
  | "revoke-tokens"
  | "unlink-oidc"
  | "delete"

/**
 * The users panel's dialogs. Each panel makes its own, so one opened again
 * starts with them closed. Signals rather than a store, so the dialogs get
 * the account as the list sent it.
 */
export function createUsersPanelStore() {
  /**
   * The action waiting for a yes, and whose account it's on. Kept after the
   * dialog closes, so its words stay put while it fades.
   */
  const [confirming, setConfirming] = createSignal<{
    action: UserAction
    user: AdminUser
  } | null>(null)
  const [confirmOpen, setConfirmOpen] = createSignal(false)
  /** The account whose access is open, kept the same way. */
  const [accessUserId, setAccessUserId] = createSignal<string | null>(null)
  const [accessOpen, setAccessOpen] = createSignal(false)
  /** The account whose profiles are open, kept the same way. */
  const [profilesUser, setProfilesUser] = createSignal<AdminUser | null>(null)
  const [profilesOpen, setProfilesOpen] = createSignal(false)
  /** Create-user dialog visibility. */
  const [createOpen, setCreateOpen] = createSignal(false)
  /** One-time recovery link shown after creation. */
  const [recoveryLink, setRecoveryLink] = createSignal<{
    name: string
    link: CreatedRecoveryLink
  } | null>(null)
  const [recoveryOpen, setRecoveryOpen] = createSignal(false)

  return {
    confirming,
    confirmOpen,
    accessUserId,
    accessOpen,
    profilesUser,
    profilesOpen,
    createOpen,
    recoveryLink,
    recoveryOpen,
    openConfirm: (action: UserAction, user: AdminUser) => {
      setConfirming({ action, user })
      setConfirmOpen(true)
    },
    closeConfirm: () => setConfirmOpen(false),
    openAccess: (user: AdminUser) => {
      setAccessUserId(user.id)
      setAccessOpen(true)
    },
    closeAccess: () => setAccessOpen(false),
    openProfiles: (user: AdminUser) => {
      setProfilesUser(user)
      setProfilesOpen(true)
    },
    closeProfiles: () => setProfilesOpen(false),
    openCreate: () => setCreateOpen(true),
    closeCreate: () => setCreateOpen(false),
    openRecoveryLink: (name: string, link: CreatedRecoveryLink) => {
      setRecoveryLink({ name, link })
      setRecoveryOpen(true)
    },
    closeRecoveryLink: () => setRecoveryOpen(false),
  }
}
