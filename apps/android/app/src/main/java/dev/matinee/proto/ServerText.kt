package dev.matinee.proto

import kotlinx.serialization.json.Json

/**
 * The server writes its messages in English. The web app keeps their
 * translations (its `server` and `validation` areas), and
 * `pnpm strings:android` copies them into `res/raw-<lang>/server_messages.json`,
 * an object from each English message to its translation. A `{name}` in the English matches
 * any value there and carries it into the translation, as on the web.
 * Text the catalog doesn't know shows as it came.
 */
object ServerText {
    private class Entry(val names: List<String>, val pattern: Regex, val translation: String)

    private val placeholder = Regex("""\{(\w+)\}""")
    private var loadedFor: String? = null
    private var exact: Map<String, String> = emptyMap()
    private var patterns: List<Entry> = emptyList()

    @Synchronized
    private fun load() {
        val tag = AppText.get(R.string.locale_tag)
        if (loadedFor == tag) return
        val text = AppText.resources.openRawResource(R.raw.server_messages).bufferedReader().use { it.readText() }
        val pairs = Json.decodeFromString<Map<String, String>>(text)
        val exact = HashMap<String, String>()
        val patterns = ArrayList<Entry>()
        for ((english, translation) in pairs) {
            val names = placeholder.findAll(english).map { it.groupValues[1] }.toList()
            if (names.isEmpty()) {
                exact[english] = translation
            } else {
                val parts = english.split(placeholder).joinToString("(.+?)") { Regex.escape(it) }
                patterns += Entry(names, Regex("^$parts$"), translation)
            }
        }
        this.exact = exact
        this.patterns = patterns
        loadedFor = tag
    }

    /** [english] from the server in the app's language, when the catalog knows it. */
    fun translate(english: String): String {
        load()
        exact[english]?.let { return it }
        for (entry in patterns) {
            val match = entry.pattern.find(english) ?: continue
            val values = entry.names.zip(match.groupValues.drop(1)).toMap()
            return placeholder.replace(entry.translation) { values[it.groupValues[1]] ?: it.value }
        }
        return english
    }
}
