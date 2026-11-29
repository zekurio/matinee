import { Password } from "@matinee/contracts"
import { migrateDb, setting, user } from "@matinee/db"
import { eq, inArray } from "drizzle-orm"

import { hashPassword } from "./auth/passwords"
import { createRecoveryLink } from "./auth/recovery"
import { deleteUserSessions } from "./auth/session"
import { accountInactiveMessage, accountInactiveReason } from "./auth/status"
import { findUserByUsername } from "./auth/users"
import { parseRecoverArgs, RECOVER_USAGE } from "./cli-args"
import { db } from "./db"
import { env } from "./env"

export {
  parseRecoverArgs,
  type ParseResult,
  type RecoverCommand,
} from "./cli-args"

async function readStdinPassword(): Promise<string> {
  if (process.stdin.isTTY) {
    process.stderr.write(
      "Enter new password (input will be read until EOF/newline): ",
    )
  }
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
    const newline = buf.indexOf(0x0a)
    if (process.stdin.isTTY && newline !== -1) {
      chunks.push(buf.subarray(0, newline))
      break
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
    .toString("utf8")
    .replace(/\r?\n$/, "")
}

async function resolvePassword(inline: string | undefined): Promise<string> {
  if (inline !== undefined) return inline
  const fromEnv = process.env.MATINEE_RECOVERY_PASSWORD
  if (fromEnv !== undefined && fromEnv.length > 0) return fromEnv
  return readStdinPassword()
}

/**
 * Run a `recover` CLI subcommand against the configured database. Returns
 * the process exit code (0 on success, 1 on failure).
 */
export async function runRecoverCli(args: readonly string[]): Promise<number> {
  const parsed = parseRecoverArgs(args)
  if (!parsed.ok) {
    process.stderr.write(`${parsed.error}\n\n${RECOVER_USAGE}`)
    return 1
  }
  const { command } = parsed
  if (command.kind === "help") {
    process.stdout.write(RECOVER_USAGE)
    return 0
  }

  await migrateDb(db, env.MATINEE_MIGRATIONS_DIR)

  switch (command.kind) {
    case "enable-local-auth": {
      await db
        .delete(setting)
        .where(inArray(setting.key, ["passwords", "passkeys"]))
      if (!env.MATINEE_PASSWORDS_ENABLED) {
        await db.insert(setting).values({
          key: "passwords",
          value: { enabled: true },
        })
      }
      if (!env.MATINEE_PASSKEYS_ENABLED) {
        await db.insert(setting).values({
          key: "passkeys",
          value: { enabled: true },
        })
      }
      process.stdout.write(
        "Cleared local sign-in disable overrides for passwords and passkeys.\nRestart the Matinee server for the change to take effect.\n",
      )
      return 0
    }

    case "promote-admin": {
      const target = await findUserByUsername(command.username)
      if (!target) {
        process.stderr.write(`User not found: ${command.username}\n`)
        return 1
      }
      const now = new Date()
      const expired =
        target.expiresAt !== null && target.expiresAt.getTime() <= now.getTime()
      await db
        .update(user)
        .set({
          role: "admin",
          disabledAt: null,
          ...(expired && { expiresAt: null }),
          updatedAt: now,
        })
        .where(eq(user.id, target.id))
      process.stdout.write(
        `Promoted ${target.username} to admin and cleared any disable flag.\n`,
      )
      return 0
    }

    case "reset-password": {
      const target = await findUserByUsername(command.username)
      if (!target) {
        process.stderr.write(`User not found: ${command.username}\n`)
        return 1
      }
      const rawPassword = await resolvePassword(command.password)
      const checked = Password.safeParse(rawPassword)
      if (!checked.success) {
        const message = checked.error.issues[0]?.message ?? "Invalid password."
        process.stderr.write(`Invalid password: ${message}\n`)
        return 1
      }
      const passwordHash = await hashPassword(checked.data)
      const ended = await db.transaction(async (tx) => {
        await tx
          .update(user)
          .set({ passwordHash, updatedAt: new Date() })
          .where(eq(user.id, target.id))
        return deleteUserSessions(target.id, undefined, tx)
      })
      process.stdout.write(
        `Reset password for ${target.username} and revoked ${ended} active session${ended === 1 ? "" : "s"}.\n`,
      )
      return 0
    }

    case "create-link": {
      const target = await findUserByUsername(command.username)
      if (!target) {
        process.stderr.write(`User not found: ${command.username}\n`)
        return 1
      }
      const inactive = accountInactiveReason(target)
      if (inactive) {
        process.stderr.write(
          `Cannot create recovery link for ${target.username}: ${accountInactiveMessage(inactive)}\n`,
        )
        return 1
      }
      const link = await createRecoveryLink({
        userId: target.id,
        createdBy: null,
      })
      process.stdout.write(`${link.url}\n`)
      return 0
    }
  }
}
