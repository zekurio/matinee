package io.github.zekurio.matinee.l10n

class ServerMessageMatcher(messages: List<ServerMessage>) {
    private val exact: Map<String, ServerMessage>
    private val patterns: List<Pair<ServerMessage, Regex>>

    init {
        val exactMap = LinkedHashMap<String, ServerMessage>()
        val patternList = mutableListOf<Pair<ServerMessage, Regex>>()
        val placeholderRegex = Regex("""\{(\w+)\}""")
        for (msg in messages) {
            if (msg.names.isEmpty()) {
                exactMap[msg.text] = msg
            } else {
                val pattern = buildString {
                    append('^')
                    var cursor = 0
                    for (match in placeholderRegex.findAll(msg.text)) {
                        if (match.range.first > cursor) {
                            append(Regex.escape(msg.text.substring(cursor, match.range.first)))
                        }
                        append("(.+?)")
                        cursor = match.range.last + 1
                    }
                    if (cursor < msg.text.length) {
                        append(Regex.escape(msg.text.substring(cursor)))
                    }
                    append('$')
                }
                patternList.add(msg to Regex(pattern, setOf(RegexOption.DOT_MATCHES_ALL)))
            }
        }
        exact = exactMap
        patterns = patternList
    }

    fun translate(strings: AppStrings, text: String): String? {
        exact[text]?.let { return it.localize(strings, emptyMap(), 0) }
        for ((entry, regex) in patterns) {
            val match = regex.matchEntire(text) ?: continue
            val values = LinkedHashMap<String, String>(entry.names.size)
            for ((index, name) in entry.names.withIndex()) {
                values[name] = match.groupValues[index + 1]
            }
            var count = 0
            if (entry.plural) {
                val rawCount = values["count"] ?: continue
                if (!rawCount.all { it in '0'..'9' } && !(rawCount.startsWith('-') && rawCount.drop(1).all { it in '0'..'9' })) {
                    continue
                }
                count = rawCount.toIntOrNull(10) ?: continue
            }
            return entry.localize(strings, values, count)
        }
        return null
    }
}

private val defaultMatcher: ServerMessageMatcher by lazy { ServerMessageMatcher(serverMessages) }

fun translateServerMessage(strings: AppStrings, text: String): String? =
    defaultMatcher.translate(strings, text)

fun String.serverWords(strings: AppStrings): String =
    translateServerMessage(strings, this) ?: this
