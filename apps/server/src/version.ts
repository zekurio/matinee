import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { t } from "@matinee/contracts/schema"

const PackageVersion = t.object({ version: t.string() })

function readPackageVersion(): string {
  const path = fileURLToPath(new URL("../../../package.json", import.meta.url))
  const parsed = PackageVersion.safeParse(
    JSON.parse(readFileSync(path, "utf8")),
  )
  return parsed.success ? parsed.data.version : "0.0.0"
}

/** Semantic version of this Matinee server build. */
export const SERVER_VERSION: string =
  process.env.MATINEE_BUILD_VERSION ?? readPackageVersion()
