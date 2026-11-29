#!/usr/bin/env node
/*
 * Writes the Android signing key from the release environment's secrets
 * to the runner's temporary folder, with the properties file Gradle reads,
 * and points MATINEE_KEYSTORE_PROPERTIES at it for the steps after.
 */

import { writeFileSync } from "node:fs"
import { join } from "node:path"

import { env, escapePropertiesValue, fail, setForWorkflow } from "./lib.mjs"

if (process.argv.length > 2) fail("Usage: node tools/release/keystore.mjs", 2)

const folder = env("RUNNER_TEMP")
const keystore = join(folder, "matinee.jks")
const properties = join(folder, "keystore.properties")
const onlyOwner = { mode: 0o600 }

writeFileSync(
  keystore,
  Buffer.from(env("ANDROID_KEYSTORE_BASE64"), "base64"),
  onlyOwner,
)
writeFileSync(
  properties,
  [
    `storeFile=${escapePropertiesValue(keystore)}`,
    `storePassword=${escapePropertiesValue(env("ANDROID_KEYSTORE_PASSWORD"))}`,
    `keyAlias=${escapePropertiesValue(env("ANDROID_KEY_ALIAS"))}`,
    `keyPassword=${escapePropertiesValue(env("ANDROID_KEY_PASSWORD"))}`,
    "",
  ].join("\n"),
  onlyOwner,
)
setForWorkflow("GITHUB_ENV", "MATINEE_KEYSTORE_PROPERTIES", properties)
