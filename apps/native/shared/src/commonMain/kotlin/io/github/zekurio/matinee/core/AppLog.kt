package io.github.zekurio.matinee.core

const val MAX_LOG_LINES: Int = 500
const val MAX_LOG_CHARS: Int = 60_000

data class KnownLogValues(
    val server: String? = null,
    val account: List<String> = emptyList(),
)

private val threadTimeRegex = Regex(
    """^(\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d{3})\s+\d+\s+\d+\s+([VDIWEFA])\s+([^:]+?)\s*:\s?(.*)$""",
)
private val jsonInputRegex = Regex("""(JSON input:).*""", RegexOption.IGNORE_CASE)
private val urlRegex = Regex("""[a-zA-Z][a-zA-Z0-9+.\-]*://[^\s"'<>]+""")
private val authHeaderRegex = Regex("""\b(bearer|basic)\s+[^\s,;]+""", RegexOption.IGNORE_CASE)
private val assignedSecretRegex = Regex(
    """\b(token|access_token|refresh_token|password|secret|cookie|authorization|verifier)(\s*[=:]\s*)(?!bearer\b|basic\b)[^\s,;"']+""",
    RegexOption.IGNORE_CASE,
)
private val emailRegex = Regex("""\b[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}\b""")
private val doubleQuotedRegex = Regex(""""[^"\n]*"""")
private val singleQuotedRegex = Regex("""(?<!\w)'[^'\n]+'(?!\w)""")
private val unixPathRegex = Regex("""(?<![A-Za-z0-9])/(?:[^\s/"'<>:]+/)+[^\s/"'<>:]*""")
private val mediaFileRegex = Regex(
    """\b[^\s/\\"'<>]+\.(?:mkv|mp4|m4v|mov|webm|avi|ts|m2ts|mts|mpg|mpeg|ogv|wmv|flv|srt|ass|ssa|vtt|sup|sub|idx)\b""",
    RegexOption.IGNORE_CASE,
)
private val ipv4Regex = Regex("""\b(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)(?::\d{1,5})?\b""")
private val ipv6CandidateRegex = Regex("""\b[0-9A-Fa-f:]{4,}\b""")
private val hostPortRegex = Regex("""\b(?![A-Za-z0-9_-]+\.(?:kt|java|dart|swift):\d)(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}:\d{1,5}\b""")
private val hostBeforeIpRegex = Regex("""\b(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}(?=/<ip>)""")
private val knownTldRegex = Regex(
    """\b(?:[A-Za-z0-9-]+\.)+(?:com|net|org|de|io|dev|app|me|xyz|cloud|eu|uk|nl|fr|at|ch|info|tv|lan|local|home|internal|arpa|duckdns|ts\.net)\b""",
    RegexOption.IGNORE_CASE,
)
private val uuidRegex = Regex("""\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b""")
private val longIdRegex = Regex("""\b[A-Za-z0-9_+=\-]{20,}\b""")

fun scrubLogMessage(message: String, known: KnownLogValues = KnownLogValues()): String {
    var text = message
    text = jsonInputRegex.replace(text, "$1 <removed>")
    text = urlRegex.replace(text, "<url>")

    val server = known.server?.trim()?.takeIf { it.length >= 3 }
    if (server != null) {
        text = text.replace(Regex(Regex.escape(server), RegexOption.IGNORE_CASE), "<server>")
    }
    for (acct in known.account.map { it.trim() }.filter { it.length >= 3 }.sortedByDescending { it.length }) {
        text = text.replace(Regex(Regex.escape(acct), RegexOption.IGNORE_CASE), "<account>")
    }

    text = authHeaderRegex.replace(text, "$1 <token>")
    text = assignedSecretRegex.replace(text, "$1$2<token>")
    text = emailRegex.replace(text, "<email>")
    text = doubleQuotedRegex.replace(text, "\"…\"")
    text = singleQuotedRegex.replace(text, "'…'")
    text = unixPathRegex.replace(text, "<path>")
    text = mediaFileRegex.replace(text, "<file>")
    text = ipv4Regex.replace(text, "<ip>")
    text = ipv6CandidateRegex.replace(text) { m ->
        val v = m.value
        val hasHex = v.any { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }
        val colons = v.count { it == ':' }
        if (hasHex && ("::" in v || colons >= 5)) "<ip>" else v
    }
    text = hostPortRegex.replace(text, "<host>")
    text = hostBeforeIpRegex.replace(text, "<host>")
    text = knownTldRegex.replace(text, "<host>")
    text = uuidRegex.replace(text, "<id>")
    text = longIdRegex.replace(text) { m ->
        val v = m.value
        val hasDigit = v.any { it.isDigit() }
        val hasLetter = v.any { it.isLetter() }
        if (hasDigit && hasLetter) "<id>" else v
    }
    return text
}

fun formatAppLog(rawLines: List<String>, known: KnownLogValues = KnownLogValues()): String {
    val header = "Matinee app log v1\nprivacy: server, account, addresses, paths, file names, quoted text, ids, and tokens replaced\n"
    val parsed = rawLines.mapNotNull { line ->
        val m = threadTimeRegex.matchEntire(line)
        if (m != null) {
            val ts = m.groupValues[1]
            val level = m.groupValues[2]
            val tag = scrubLogMessage(m.groupValues[3], known).take(32)
            val msg = scrubLogMessage(m.groupValues[4], known)
            "$ts $level/$tag: $msg"
        } else if (line.isNotBlank()) {
            scrubLogMessage(line, known)
        } else {
            null
        }
    }
    if (parsed.isEmpty()) return "${header}nothing logged\n"

    val kept = parsed.takeLast(MAX_LOG_LINES)
    val selected = mutableListOf<String>()
    var usedChars = header.length
    for (i in kept.lastIndex downTo 0) {
        val candidate = kept[i]
        if (usedChars + candidate.length + 1 > MAX_LOG_CHARS) break
        selected.add(candidate)
        usedChars += candidate.length + 1
    }
    selected.reverse()
    val dropped = parsed.size - selected.size
    return buildString {
        append(header)
        if (dropped > 0) append("($dropped earlier lines left out)\n")
        for (line in selected) {
            append(line)
            append('\n')
        }
    }
}
