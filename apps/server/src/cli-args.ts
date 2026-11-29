export type RecoverCommand =
  | { kind: "help" }
  | { kind: "enable-local-auth" }
  | { kind: "promote-admin"; username: string }
  | { kind: "reset-password"; username: string; password?: string }
  | { kind: "create-link"; username: string }

export type ParseResult =
  | { ok: true; command: RecoverCommand }
  | { ok: false; error: string }

export const RECOVER_USAGE = `Usage: matinee recover <subcommand>

Subcommands:
  enable-local-auth                Clear disabled overrides for passwords and passkeys
  promote-admin <username>         Grant admin role and re-enable an account
  reset-password <username>        Set a new password and revoke active sessions
    [--password <password>]        (or pass MATINEE_RECOVERY_PASSWORD / stdin)
  create-link <username>           Create a 24-hour one-time recovery link
`

export function parseRecoverArgs(args: readonly string[]): ParseResult {
  const [sub, ...rest] = args
  if (!sub || sub === "--help" || sub === "-h") {
    return { ok: true, command: { kind: "help" } }
  }
  switch (sub) {
    case "enable-local-auth": {
      if (rest.length > 0) {
        return {
          ok: false,
          error: `Unexpected arguments for enable-local-auth: ${rest.join(" ")}`,
        }
      }
      return { ok: true, command: { kind: "enable-local-auth" } }
    }
    case "promote-admin": {
      const [username, ...extra] = rest
      if (!username || extra.length > 0) {
        return {
          ok: false,
          error: "Usage: matinee recover promote-admin <username>",
        }
      }
      return { ok: true, command: { kind: "promote-admin", username } }
    }
    case "create-link": {
      const [username, ...extra] = rest
      if (!username || extra.length > 0) {
        return {
          ok: false,
          error: "Usage: matinee recover create-link <username>",
        }
      }
      return { ok: true, command: { kind: "create-link", username } }
    }
    case "reset-password": {
      let username: string | undefined
      let password: string | undefined
      for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]
        if (!arg) continue
        if (arg === "--password") {
          const next = rest[++i]
          if (next === undefined) {
            return { ok: false, error: "Missing value after --password." }
          }
          password = next
        } else if (arg.startsWith("--password=")) {
          password = arg.slice("--password=".length)
        } else if (arg.startsWith("-")) {
          return { ok: false, error: `Unknown option: ${arg}` }
        } else if (username === undefined) {
          username = arg
        } else {
          return {
            ok: false,
            error:
              "Usage: matinee recover reset-password <username> [--password <password>]",
          }
        }
      }
      if (!username) {
        return {
          ok: false,
          error:
            "Usage: matinee recover reset-password <username> [--password <password>]",
        }
      }
      return {
        ok: true,
        command: { kind: "reset-password", username, password },
      }
    }
    default:
      return { ok: false, error: `Unknown recovery subcommand: ${sub}` }
  }
}
