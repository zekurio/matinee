import { PasswordSettings } from "@matinee/contracts"

import { env } from "../env"
import { defineSettingStore } from "../settings-store"

/*
 * Whether local username/password authentication is on, over
 * MATINEE_PASSWORDS_ENABLED. Off, stored password hashes stay in place so
 * turning passwords back on restores them, and passwords no longer count as
 * an active sign-in method when checking lockout rules.
 */

const VARIABLES = new Map<keyof PasswordSettings, string>([
  ["enabled", "MATINEE_PASSWORDS_ENABLED"],
  ["allowSignUp", "MATINEE_OPEN_REGISTRATION"],
])

function passwordDefaults(): PasswordSettings {
  return {
    enabled: env.MATINEE_PASSWORDS_ENABLED,
    allowSignUp: env.MATINEE_OPEN_REGISTRATION,
  }
}

const store = defineSettingStore<PasswordSettings>({
  key: "passwords",
  label: "password",
  schema: PasswordSettings.partial(),
  defaults: passwordDefaults,
  overridesOnly: true,
  variables: VARIABLES,
})

/** The settings in use: saved values over the environment's. */
export function passwordSettings(): Promise<PasswordSettings> {
  return store.read()
}

export async function passwordsEnabled(): Promise<boolean> {
  return (await passwordSettings()).enabled
}

/** Whether people may create password accounts without an invite. */
export async function passwordSignUpOpen(): Promise<boolean> {
  return (await passwordSettings()).allowSignUp
}

/** Store only what differs from the environment. */
export async function savePasswords(
  input: PasswordSettings,
): Promise<PasswordSettings> {
  await store.loadSaved()
  return store.save(input)
}

export async function savedPasswordOverrides(): Promise<
  Partial<PasswordSettings>
> {
  return store.loadSaved()
}
