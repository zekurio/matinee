import { existsSync } from "node:fs"
import { dirname, join } from "node:path"

/**
 * Fill unset variables from the nearest `.env` above the working directory.
 * Variables already in the environment win.
 */
export function loadDotenv(): void {
  let dir = process.cwd()
  while (true) {
    const file = join(dir, ".env")
    if (existsSync(file)) {
      process.loadEnvFile(file)
      return
    }
    const parent = dirname(dir)
    if (parent === dir) return
    dir = parent
  }
}
