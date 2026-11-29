import { ProviderGroupList, UserAccess } from "./access"
import { t } from "./schema"
import { User } from "./schemas"
import { Presence } from "./sessions"

/**
 * The OpenID Connect provider as sign-in uses it. Text fields are "" when
 * unset.
 */
export const OidcSettings = t.object({
  /** Show the sign-in button and accept sign-ins. */
  enabled: t.boolean(),
  /** Shown on the button as "Continue with {displayName}". */
  displayName: t.string(),
  issuerUrl: t.string(),
  clientId: t.string(),
  /** Space-separated. */
  scopes: t.string(),
  /** Claim that suggests the username for new accounts. */
  usernameClaim: t.string(),
  /** Claim that gives new accounts their display name. */
  nameClaim: t.string(),
  /**
   * Claim that holds the account's role, `admin` or `user`, as a string or
   * a list. Synced on every sign-in; setup takes only an admin.
   */
  roleClaim: t.string(),
  /**
   * Claim that lists the account's groups at the provider, as a string or
   * a list. Access groups that name one of them hold the account, synced
   * on every sign-in. Empty leaves groups to admins and invites.
   */
  groupsClaim: t.string(),
  /**
   * Provider group names whose members receive the admin role on sign-in
   * and refresh, including during first-run setup. Empty leaves admin role
   * assignment to `roleClaim` and Matinee admins.
   */
  adminGroups: t.array(t.string()),
  /**
   * Provider group names allowed to sign in or create accounts. Empty allows
   * any account authenticated by the provider. Members of `adminGroups` and
   * accounts resolved as admin are always allowed.
   */
  allowedGroups: t.array(t.string()),
  /**
   * Claim that holds an access override for the account, an object with
   * any of `libraries` (`"all"`, or a list of library names or ids),
   * `maxBitrate`, `transcode`, `downloads`, and `maxStreams`. Synced on
   * every sign-in. Empty leaves overrides to admins.
   */
  policyClaim: t.string(),
  /** Create an account on first sign-in instead of only accepting links. */
  allowSignUp: t.boolean(),
  /** Send visitors on /login straight to the provider unless ?local=1 is set. */
  autoRedirect: t.boolean(),
  /** Keep display name and linked account label in step with the provider. */
  syncProfile: t.boolean(),
  /**
   * Redirect browser sign-out to the provider's `end_session_endpoint` when
   * discovered, signing the account out of the provider as well.
   */
  rpInitiatedLogout: t.boolean(),
  /**
   * Sign an account out everywhere and revoke its API tokens once the
   * provider refuses to refresh it, or removes it from `allowedGroups`. Off,
   * the account keeps its sessions and what it last had. Either way this only
   * reaches accounts the provider gave a refresh token, which takes the
   * `offline_access` scope.
   */
  signOutRefused: t.boolean(),
})
export type OidcSettings = t.infer<typeof OidcSettings>

/**
 * Passkeys as sign-in uses them. Off, single sign-on is the only way in:
 * nobody signs in, signs up, sets up, or adds a passkey with one. Passkeys
 * stay stored for when they're back on.
 */
export const PasskeySettings = t.object({
  enabled: t.boolean(),
  /**
   * Anyone may create an account with a passkey. Off, a new person needs
   * an invite link from an admin.
   */
  allowSignUp: t.boolean(),
})
export type PasskeySettings = t.infer<typeof PasskeySettings>

/** Where the client secret in use comes from, or null when there is none. */
export const SecretSource = t.enum(["saved", "environment"]).nullable()
export type SecretSource = t.infer<typeof SecretSource>

export const AdminAuthSettings = t.object({
  /** Saved values over MATINEE_PASSKEYS_ENABLED and MATINEE_OPEN_REGISTRATION. */
  passkeys: PasskeySettings,
  /** The provider in use: saved values over the environment's. */
  oidc: OidcSettings,
  /** The environment's values, which an empty field falls back to. */
  defaults: OidcSettings,
  clientSecret: t.object({
    source: SecretSource,
    /**
     * MATINEE_OIDC_CLIENT_SECRET is set for the issuer and client ID in
     * use, so dropping the saved secret falls back to it. It belongs to
     * MATINEE_OIDC_ISSUER_URL and MATINEE_OIDC_CLIENT_ID and is never sent
     * to another client.
     */
    environment: t.boolean(),
  }),
  /** The redirect URI to register with the provider. */
  callbackUrl: t.string(),
  /**
   * The provider's `end_session_endpoint` from discovery metadata, or null if
   * not discovered or not advertised.
   */
  endSessionEndpoint: t.string().nullable(),
  /** Whether sign-in works: enabled, with an issuer and client ID. */
  active: t.boolean(),
  /** Accounts with a linked sign-in and no passkey. */
  ssoOnlyUsers: t.number().int(),
  /**
   * Accounts not linked at the provider single sign-on uses now, so they
   * can't sign in while passkeys are off. 0 while single sign-on is off.
   */
  unlinkedUsers: t.number().int(),
})
export type AdminAuthSettings = t.infer<typeof AdminAuthSettings>

/** An empty text field drops the saved value, so the environment's applies. */
const text = (max: number) =>
  t.string().trim().max(max, `Use at most ${max} characters.`)

/** An http or https URL, written out with `://`. */
const isHttpUrl = (value: string) =>
  /^https?:\/\//i.test(value) && URL.canParse(value)

export const OidcSettingsInput = t
  .object({
    enabled: t.boolean(),
    allowSignUp: t.boolean(),
    autoRedirect: t.boolean(),
    syncProfile: t.boolean(),
    rpInitiatedLogout: t.boolean(),
    signOutRefused: t.boolean(),
    displayName: text(64),
    /**
     * https, or http for a provider on localhost. Elsewhere the server
     * refuses http unless MATINEE_OIDC_ALLOW_HTTP is set.
     */
    issuerUrl: text(2048)
      .refine(
        (value) => value === "" || isHttpUrl(value),
        "Enter the issuer as an http or https URL.",
      )
      // The URL parser skips tabs and newlines, so the saved value does too.
      .transform((value) => value.replaceAll(/[\t\n\r]/g, "")),
    clientId: text(512),
    scopes: text(512),
    usernameClaim: text(128),
    nameClaim: text(128),
    roleClaim: text(128),
    groupsClaim: text(128),
    adminGroups: ProviderGroupList,
    allowedGroups: ProviderGroupList,
    policyClaim: text(128),
    /**
     * A new secret, bound to the issuer and client ID saved with it. Null
     * drops the saved one; omitted keeps it, which a change of issuer or
     * client ID refuses, since the secret belongs to the old client.
     */
    clientSecret: t.string().trim().min(1).max(4096).nullable().optional(),
  })
  .refine(
    (input) => !input.scopes || input.scopes.split(/\s+/).includes("openid"),
    { path: ["scopes"], message: "Scopes must include openid." },
  )
export type OidcSettingsInput = t.infer<typeof OidcSettingsInput>

/**
 * Every sign-in method, saved together, so a save can turn one on and the
 * other off at once.
 */
export const AuthSettingsInput = t.object({
  passkeys: PasskeySettings,
  oidc: OidcSettingsInput,
})
export type AuthSettingsInput = t.infer<typeof AuthSettingsInput>

/** An account as the admin's user list shows it. */
export const AdminUser = User.extend({
  createdAt: t.date(),
  /** Latest activity across the user's sessions, to the hour. */
  lastSeenAt: t.date().nullable(),
  /** `now` for the account asking, `signedOut` without `lastSeenAt`. */
  presence: Presence,
  passkeys: t.number().int(),
  /** Has a linked OIDC account. It only signs in while single sign-on is on. */
  oidcLinked: t.boolean(),
  /** Sessions that haven't expired. */
  sessions: t.number().int(),
  /** API tokens the user made. They don't expire. */
  apiTokens: t.number().int(),
  /**
   * When the provider's claims were last read for the account: at a
   * sign-in, or a refresh in the background. Null without a linked
   * account.
   */
  claimsSyncedAt: t.date().nullable(),
  access: UserAccess,
})
export type AdminUser = t.infer<typeof AdminUser>
