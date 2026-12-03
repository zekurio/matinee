// Copies the web app's translations of the server's English messages into
// res/raw-<lang>/server_messages.json, so ServerText.kt can show them in the
// app's language the way the web and Flutter apps do. Run it from
// apps/android after the web catalog's server or validation areas change:
//   node scripts/server-messages.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"

const locales = new URL("../../web/src/i18n/locales/", import.meta.url).pathname
const res = new URL("../app/src/main/res/", import.meta.url).pathname
const areas = ["server", "validation"]
const languages = ["de"]

// The catalog files are one object literal of plain strings each.
function read(lang, area) {
  const text = readFileSync(join(locales, lang, `${area}.ts`), "utf8")
  const start = text.indexOf("{", text.indexOf("export default"))
  const end = text.lastIndexOf("}")
  return new Function(`return (${text.slice(start, end + 1)})`)()
}

for (const lang of languages) {
  const pairs = []
  for (const area of areas) {
    const english = read("en", area)
    const translated = read(lang, area)
    for (const [key, source] of Object.entries(english)) {
      if (typeof source !== "string" || typeof translated[key] !== "string") continue
      pairs.push([source, translated[key]])
    }
  }
  mkdirSync(join(res, `raw-${lang}`), { recursive: true })
  writeFileSync(join(res, `raw-${lang}`, "server_messages.json"), JSON.stringify(pairs, null, 0).replaceAll('],["', '],\n["') + "\n")
  console.log(`${lang}: ${pairs.length} messages`)
}
mkdirSync(join(res, "raw"), { recursive: true })
writeFileSync(join(res, "raw", "server_messages.json"), "[]\n")
