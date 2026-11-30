import type {
  AuthenticationExtensionsClientOutputs,
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/browser"

import { LoginBackdrop } from "./branding"
import { t } from "./schema"
import { ThemeAccents } from "./theme"
import { Password } from "./users"

/**
 * How setup creates the admin account. With single sign-on set up, only an
 * admin at the provider can; otherwise passwords and/or passkeys, after the
 * setup token.
 */
export const SETUP_MODES = ["local", "password", "passkey", "oidc"] as const
export const SetupMode = t.enum(SETUP_MODES)
export type SetupMode = t.infer<typeof SetupMode>

export const AuthConfig = t.object({
  /**
   * First-run setup, until the admin finishes it; null after. The first
   * account becomes the admin, who then sets up transcoding and libraries.
   */
  setup: t
    .object({
      /** No account exists yet. */
      accountRequired: t.boolean(),
      /**
       * Null when nothing can create the admin: passwords and passkeys are
       * off and single sign-on isn't set up.
       */
      mode: SetupMode.nullable(),
      /** A local admin needs the token the server printed to its log. */
      tokenRequired: t.boolean(),
    })
    .nullable(),
  /** Local username and password sign-in is enabled. */
  passwords: t.boolean(),
  /** Anyone may create an account with a password without an invite. */
  openRegistration: t.boolean(),
  /** Passkeys sign in. */
  passkeys: t.boolean(),
  /** Anyone may create an account with a passkey without an invite. */
  passkeySignUp: t.boolean(),
  oidc: t
    .object({
      displayName: t.string(),
      /** Signing in with the provider can create a new account. */
      allowSignUp: t.boolean(),
      /** Send visitors on /login straight to the provider unless ?local=1 is set. */
      autoRedirect: t.boolean(),
    })
    .nullable(),
  /** Accents an admin picked for the Matinee theme on this server. */
  themeAccents: ThemeAccents,
  /** The wall of artwork behind the login form; see `auth.loginBackdrop`. */
  loginBackdrop: LoginBackdrop,
})
export type AuthConfig = t.infer<typeof AuthConfig>

// SimpleWebAuthn verifies the ceremony payloads. The schemas only check the
// envelope so malformed requests fail before reaching it, and bound the
// ceremony's strings generously for what authenticators send, so one can't
// make it parse megabytes. The binary ceremony fields are base64url.
const ExtensionOutputs = t.looseObject({})

/** Characters an extension's outputs may take as JSON. */
const MAX_EXTENSION_OUTPUTS = 4096

/** A credential id: at most 1023 bytes as WebAuthn says, in base64url. */
const CredentialId = t.string().min(1).max(1400)
/** Client data and authenticator data, a few hundred bytes in practice. */
const CeremonyData = t.string().max(16 * 1024)

const credentialEnvelope = {
  id: CredentialId,
  rawId: CredentialId,
  type: t.literal("public-key"),
  // Outputs vary by extension; SimpleWebAuthn reads the ones it knows.
  clientExtensionResults: t.custom<AuthenticationExtensionsClientOutputs>(
    (value) =>
      ExtensionOutputs.safeParse(value).success &&
      JSON.stringify(value).length <= MAX_EXTENSION_OUTPUTS,
  ),
  authenticatorAttachment: t.enum(["platform", "cross-platform"]).optional(),
}

export const RegistrationResponse = t.object({
  ...credentialEnvelope,
  response: t.object({
    clientDataJSON: CeremonyData,
    // Attestation can carry a chain of certificates.
    attestationObject: t.string().max(64 * 1024),
    authenticatorData: CeremonyData.optional(),
    // Browsers report transports as free strings. The server keeps the
    // ones it knows.
    transports: t.array(t.string().max(32)).max(16).optional(),
    publicKeyAlgorithm: t.number().int().optional(),
    publicKey: t
      .string()
      .max(8 * 1024)
      .optional(),
  }),
}) satisfies t.Type<RegistrationResponseJSON>

export const AuthenticationResponse = t.object({
  ...credentialEnvelope,
  response: t.object({
    clientDataJSON: CeremonyData,
    authenticatorData: CeremonyData,
    // An RSA-4096 signature is 512 bytes.
    signature: t.string().max(2048),
    // The user handle is at most 64 bytes.
    userHandle: t.string().max(512).optional(),
  }),
}) satisfies t.Type<AuthenticationResponseJSON>

export const PasskeyCreation = t.object({
  challengeId: t.uuid(),
  options: t.custom<PublicKeyCredentialCreationOptionsJSON>(),
})

export const PasskeyRequest = t.object({
  challengeId: t.uuid(),
  options: t.custom<PublicKeyCredentialRequestOptionsJSON>(),
})

export const Passkey = t.object({
  id: t.uuid(),
  name: t.string().nullable(),
  backedUp: t.boolean(),
  createdAt: t.date(),
  lastUsedAt: t.date().nullable(),
})
export type Passkey = t.infer<typeof Passkey>

export const PasskeyName = t
  .string()
  .trim()
  .max(64, "Use at most 64 characters.")
  .nullable()

/** The provider account linked for single sign-on. Each user has at most one. */
export const OidcAccount = t.object({
  label: t.string().nullable(),
  /** The provider sent a picture at the last sign-in. */
  hasPicture: t.boolean(),
  /**
   * Single sign-on is on and uses the issuer the account was linked at. A
   * link from before the issuer changed can't sign in, and linking again
   * replaces it.
   */
  signsIn: t.boolean(),
  createdAt: t.date(),
})
export type OidcAccount = t.infer<typeof OidcAccount>

/**
 * An OIDC sign-in whose username claim matched an existing account, kept for
 * this browser so it can be linked once signed in, or turned into a new
 * account, without another trip to the provider.
 */
export const PendingOidcLink = t.object({
  /** The provider's username claim, to show which account would be linked. */
  accountLabel: t.string().nullable(),
})
export type PendingOidcLink = t.infer<typeof PendingOidcLink>

/**
 * The secret in a one-time account recovery link: 32 random bytes as
 * base64url. The server stores only its SHA-256.
 */
export const RecoveryToken = t
  .string()
  .regex(/^[A-Za-z0-9_-]{43}$/, "That recovery link is incomplete.")

/** Account details and available recovery methods for a valid recovery link. */
export const RecoveryInfo = t.object({
  username: t.string(),
  displayName: t.string().nullable(),
  expiresAt: t.date(),
  /** Setting a new password is enabled on this server. */
  passwords: t.boolean(),
  /** Registering a passkey is enabled on this server. */
  passkeys: t.boolean(),
})
export type RecoveryInfo = t.infer<typeof RecoveryInfo>

/** One-time recovery link returned to an admin when generated. */
export const CreatedRecoveryLink = t.object({
  url: t.string(),
  expiresAt: t.date(),
})
export type CreatedRecoveryLink = t.infer<typeof CreatedRecoveryLink>

/** Complete a one-time recovery link with a new password or passkey. */
export const RecoveryCompleteInput = t.union([
  t.object({
    token: RecoveryToken,
    method: t.literal("set-password"),
    password: Password,
  }),
  t.object({
    token: RecoveryToken,
    method: t.literal("add-passkey"),
    challengeId: t.uuid(),
    response: RegistrationResponse,
    name: PasskeyName.optional(),
  }),
])
export type RecoveryCompleteInput = t.infer<typeof RecoveryCompleteInput>
