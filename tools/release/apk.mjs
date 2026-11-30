#!/usr/bin/env node
/*
 * Builds the native Android app's release APKs, one for each ABI and a
 * universal one, fails unless each is the app at this version signed with a
 * release key, and writes them as matinee-v<version>-<abi>.apk with a
 * checksums.txt into the folder given. Run it in the native shell, which
 * has JDK, Gradle, Node, and the SDK's aapt2 and apksigner.
 * MATINEE_KEYSTORE_PROPERTIES names the signing key, see keystore.mjs.
 *
 *     nix develop .#native -c node tools/release/apk.mjs <folder>
 */

import { createHash } from "node:crypto"
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { join } from "node:path"

import {
  compareDottedVersion,
  env,
  fail,
  read,
  readVersion,
  root,
  run,
  versionCode,
} from "./lib.mjs"

if (process.argv.length !== 3 || !process.argv[2]) {
  fail("Usage: node tools/release/apk.mjs <output-folder>", 2)
}
const folder = process.argv[2]

// Without it, Gradle signs with the debug key.
env("MATINEE_KEYSTORE_PROPERTIES")

const app = join(root, "apps/native")
const built = join(app, "android/build/outputs/apk/release")
const buildTools = join(env("ANDROID_HOME"), "build-tools")
const buildToolsVersion = readdirSync(buildTools)
  .toSorted(compareDottedVersion)
  .at(-1)
if (!buildToolsVersion) fail(`No build tools in ${buildTools}`)
/** @param {string} name */
const tool = (name) => join(buildTools, buildToolsVersion, name)

const version = readVersion()
const code = String(versionCode(version))
const applicationId = "io.github.zekurio.matinee"

// Gradle names the universal APK android-release.apk and the split APKs
// android-<abi>-release.apk. Copy each build's outputs before the next run.
mkdirSync(folder, { recursive: true })
/** @type {string[]} */
const apks = []
/** @type {readonly (readonly [readonly string[], readonly string[]])[]} */
const targets = [
  [[":android:assembleRelease", "--console=plain"], ["universal"]],
  [
    [":android:assembleRelease", "-Pmatinee.abiSplits=true", "--console=plain"],
    ["arm64-v8a", "armeabi-v7a", "x86_64"],
  ],
]
for (const [args, abis] of targets) {
  run("./gradlew", args, app)
  for (const abi of abis) {
    const file =
      abi === "universal" ? "android-release.apk" : `android-${abi}-release.apk`
    const name = `matinee-v${version}-${abi}.apk`
    copyFileSync(join(built, file), join(folder, name))
    apks.push(name)
  }
}

const checksums = apks.toSorted().map((name) => {
  const path = join(folder, name)
  const badging = read(tool("aapt2"), ["dump", "badging", path])
  const id = /^package: name='([^']*)'/.exec(badging)?.[1]
  const apkCode = / versionCode='([^']*)'/.exec(badging)?.[1]
  const apkVersion = / versionName='([^']*)'/.exec(badging)?.[1]
  const certificates = read(tool("apksigner"), [
    "verify",
    "--print-certs",
    path,
  ])
  process.stdout.write(
    `${name}\n${id} ${apkVersion} (${apkCode})\n${certificates}\n`,
  )
  if (id !== applicationId) fail(`${name} is ${id}, not ${applicationId}`)
  if (apkCode !== code || apkVersion !== version)
    fail(`${name} is ${apkVersion} (${apkCode}), not ${version} (${code})`)
  if (certificates.includes("Android Debug")) fail(`A debug key signed ${name}`)

  const digest = createHash("sha256").update(readFileSync(path)).digest("hex")
  return `${digest}  ${name}\n`
})
// The format `sha256sum --check` reads.
writeFileSync(join(folder, "checksums.txt"), checksums.join(""))
