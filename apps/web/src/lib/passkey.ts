import { client } from "./rpc"

const IPV4_HOST = /^\d{1,3}(?:\.\d{1,3}){3}$/

export type PasskeyUnavailableReason =
  | "insecure-context"
  | "ip-host"
  | "unsupported"

/**
 * Check before attempting WebAuthn whether this page's origin can use
 * passkeys. Passkeys require a Secure Context (HTTPS or localhost) and a
 * domain name (WebAuthn rejects bare IP addresses as RP IDs).
 */
export function passkeyUnavailableReason(): PasskeyUnavailableReason | null {
  if (!window.isSecureContext) return "insecure-context"
  const host = window.location.hostname
  if (IPV4_HOST.test(host) || host.startsWith("[") || host.includes(":")) {
    return "ip-host"
  }
  if (!("PublicKeyCredential" in window)) return "unsupported"
  return null
}

export async function signInWithPasskey() {
  const [{ challengeId, options }, { startAuthentication }] = await Promise.all(
    [client.auth.passkey.signInOptions(), import("@simplewebauthn/browser")],
  )
  const response = await startAuthentication({ optionsJSON: options })
  return client.auth.passkey.signIn({ challengeId, response })
}

/** Create an account. `inviteToken` is the token of the link it comes from. */
export async function signUpWithPasskey(
  username: string,
  inviteToken?: string,
) {
  const [{ challengeId, options }, { startRegistration }] = await Promise.all([
    client.auth.passkey.signUpOptions({ username, inviteToken }),
    import("@simplewebauthn/browser"),
  ])
  const response = await startRegistration({ optionsJSON: options })
  return client.auth.passkey.signUp({ challengeId, response })
}

export async function addPasskey(name: string | null) {
  const [{ challengeId, options }, { startRegistration }] = await Promise.all([
    client.account.passkeys.registerOptions(),
    import("@simplewebauthn/browser"),
  ])
  const response = await startRegistration({ optionsJSON: options })
  return client.account.passkeys.register({ challengeId, response, name })
}

export async function recoverWithPasskey(token: string, name?: string | null) {
  const [{ challengeId, options }, { startRegistration }] = await Promise.all([
    client.auth.recovery.passkeyOptions({ token }),
    import("@simplewebauthn/browser"),
  ])
  const response = await startRegistration({ optionsJSON: options })
  return client.auth.recovery.complete({
    token,
    method: "add-passkey",
    challengeId,
    response,
    name: name ?? undefined,
  })
}
