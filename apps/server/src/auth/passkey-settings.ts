import { PasskeySettings } from "@matinee/contracts"

import { env } from "../env"
import { log } from "../log"
import { defineSettingStore } from "../settings-store"
import { activeOidc } from "./oidc-settings"
import { passwordsEnabled, savedPasswordOverrides } from "./password-settings"

/*
 * Whether passkeys sign in, over MATINEE_PASSKEYS_ENABLED, as alloy's
 * passkey switch. Off, single sign-on is the only way in, and a passkey no
 * longer counts as a way to sign in when the server checks that someone
 * keeps one. Passkeys stay stored, so turning them back on restores them.
 * Settings load once and change only through `savePasskeys`.
 */

const VARIABLES = new Map<keyof PasskeySettings, string>([
  ["enabled", "MATINEE_PASSKEYS_ENABLED"],
  ["allowSignUp", "MATINEE_OPEN_REGISTRATION"],
])

function passkeyDefaults(): PasskeySettings {
  return {
    enabled: env.MATINEE_PASSKEYS_ENABLED,
    allowSignUp: env.MATINEE_OPEN_REGISTRATION,
  }
}

const store = defineSettingStore<PasskeySettings>({
  key: "passkeys",
  label: "passkey",
  schema: PasskeySettings.partial(),
  defaults: passkeyDefaults,
  overridesOnly: true,
  variables: VARIABLES,
})

/** The settings in use: saved values over the environment's. */
export function passkeySettings(): Promise<PasskeySettings> {
  return store.read()
}

export async function passkeysEnabled(): Promise<boolean> {
  return (await passkeySettings()).enabled
}

/** Whether people may create passkey accounts without an invite. */
export async function passkeySignUpOpen(): Promise<boolean> {
  return (await passkeySettings()).allowSignUp
}

/** Store only what differs from the environment. */
export async function savePasskeys(
  input: PasskeySettings,
): Promise<PasskeySettings> {
  await store.loadSaved()
  return store.save(input)
}

/**
 * Say at start when nobody can sign in. Saving settings refuses to get
 * there, so the environment did: single sign-on came from variables that
 * changed, or passkeys are off by default.
 */
export async function warnWithoutSignIn(): Promise<void> {
  if (
    (await passwordsEnabled()) ||
    (await passkeysEnabled()) ||
    (await activeOidc())
  ) {
    return
  }
  const [savedPasskeys, savedPasswords] = await Promise.all([
    store.loadSaved(),
    savedPasswordOverrides(),
  ])
  const fix =
    savedPasskeys.enabled === false || savedPasswords.enabled === false
      ? "An admin turned local sign-in off. Set up single sign-on again with the MATINEE_OIDC_* variables, or run `recover enable-local-auth` and restart."
      : "Set MATINEE_PASSWORDS_ENABLED=true, MATINEE_PASSKEYS_ENABLED=true, or the MATINEE_OIDC_* variables, and restart."
  log.warn(
    `Passwords and passkeys are off and single sign-on isn't set up, so nobody can sign in. ${fix}`,
  )
}
