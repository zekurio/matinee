#!/usr/bin/env node
/*
 * Takes the release APKs Gradle built for :app (one unified APK serving
 * phones, tablets, and Android TV), one for each ABI plus a universal one,
 * fails unless each has the expected application id, version, and release
 * signature, and writes them as matinee-v<version>-<abi>.apk with a
 * checksums.txt into the folder given. Run it in the Android shell, which
 * has the SDK's aapt2 and apksigner. MATINEE_SIGNING names the signing key,
 * see keystore.mjs.
 *
 *     nix develop .#android -c node tools/release/apk.mjs <folder>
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
  versionCode,
} from "./lib.mjs"

if (process.argv.length !== 3 || !process.argv[2]) {
  fail("Usage: node tools/release/apk.mjs <output-folder>", 2)
}
const folder = process.argv[2]

// Without it, Gradle signs with the debug key.
env("MATINEE_SIGNING")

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

const EXPECTED_ABIS = ["arm64-v8a", "armeabi-v7a", "universal", "x86", "x86_64"]

const built = join(root, "apps/android/app/build/outputs/apk/release")
const found = new Map(
  readdirSync(built).flatMap((file) => {
    const abi = /^app-(.+)-release\.apk$/.exec(file)?.[1]
    return abi ? [[abi, file]] : []
  }),
)

mkdirSync(folder, { recursive: true })

const checksums = EXPECTED_ABIS.map((abi) => {
  const file = found.get(abi)
  if (!file) fail(`Missing ${abi} release APK in ${built}`)

  const name = `matinee-v${version}-${abi}.apk`
  const dest = join(folder, name)
  copyFileSync(join(built, file), dest)

  const badging = read(tool("aapt2"), ["dump", "badging", dest])
  const id = /^package: name='([^']*)'/.exec(badging)?.[1]
  const apkCode = / versionCode='([^']*)'/.exec(badging)?.[1]
  const apkVersion = / versionName='([^']*)'/.exec(badging)?.[1]
  const certificates = read(tool("apksigner"), [
    "verify",
    "--print-certs",
    dest,
  ])
  process.stdout.write(
    `${name}\n${id} ${apkVersion} (${apkCode})\n${certificates}\n`,
  )

  if (id !== applicationId) {
    fail(`${name} is ${id}, not ${applicationId}`)
  }
  if (apkCode !== code || apkVersion !== version) {
    fail(`${name} is ${apkVersion} (${apkCode}), not ${version} (${code})`)
  }
  if (certificates.includes("Android Debug")) {
    fail(`A debug key signed ${name}`)
  }

  const digest = createHash("sha256").update(readFileSync(dest)).digest("hex")
  return `${digest}  ${name}\n`
})

// The format `sha256sum --check` reads.
writeFileSync(join(folder, "checksums.txt"), checksums.join(""))
