export type AccountInactiveReason = "disabled" | "expired"

export const ACCOUNT_DISABLED =
  "This account has been disabled. Ask an admin for help."

export const ACCOUNT_EXPIRED =
  "This account has expired. Ask an admin for help."

/** Why an account cannot sign in or use credentials right now, or null if active. */
export function accountInactiveReason(
  account: { disabledAt: Date | null; expiresAt: Date | null },
  now = new Date(),
): AccountInactiveReason | null {
  if (account.disabledAt !== null) return "disabled"
  if (
    account.expiresAt !== null &&
    account.expiresAt.getTime() <= now.getTime()
  ) {
    return "expired"
  }
  return null
}

export function accountInactiveMessage(reason: AccountInactiveReason): string {
  return reason === "disabled" ? ACCOUNT_DISABLED : ACCOUNT_EXPIRED
}

export function isAccountActive(
  account: { disabledAt: Date | null; expiresAt: Date | null },
  now = new Date(),
): boolean {
  return accountInactiveReason(account, now) === null
}
