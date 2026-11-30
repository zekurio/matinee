package io.github.zekurio.matinee.player

data class StyledSpan(
    val text: String,
    val bold: Boolean = false,
    val italic: Boolean = false,
    val underline: Boolean = false,
)

data class VttCue(
    val start: Double,
    val end: Double,
    val lines: List<List<StyledSpan>>,
)

class WebVtt(val cues: List<VttCue>) {
    fun at(seconds: Double): List<VttCue> {
        if (cues.isEmpty()) return emptyList()
        var low = 0
        var high = cues.size
        while (low < high) {
            val mid = (low + high) ushr 1
            if (cues[mid].start <= seconds) low = mid + 1 else high = mid
        }
        val endIdx = low - 1
        if (endIdx < 0) return emptyList()
        val startIdx = maxOf(0, endIdx - 16)
        val out = mutableListOf<VttCue>()
        for (i in startIdx..endIdx) {
            val cue = cues[i]
            if (seconds >= cue.start && seconds < cue.end) {
                out.add(cue)
            }
        }
        return out
    }

    companion object {
        private val timingRegex = Regex(
            """^\s*(?:(\d{1,}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,}):)?(\d{2}):(\d{2})[.,](\d{3})""",
        )
        private val tagRegex = Regex("""<(/?)([a-zA-Z0-9]+)[^>]*>""")

        fun parse(raw: String): WebVtt {
            val normalized = raw.removePrefix("\uFEFF").replace("\r\n", "\n").replace("\r", "\n")
            val blocks = normalized.split(Regex("""\n[ \t]*\n"""))
            val cues = mutableListOf<VttCue>()
            for (block in blocks) {
                val lines = block.split('\n').dropWhile { it.isBlank() }
                if (lines.isEmpty()) continue
                val first = lines.first().trim()
                if (first.startsWith("WEBVTT") || first.startsWith("NOTE") ||
                    first.startsWith("STYLE") || first.startsWith("REGION")
                ) {
                    continue
                }
                var timingIdx = -1
                var match: MatchResult? = null
                for (i in lines.indices.take(2)) {
                    val m = timingRegex.find(lines[i])
                    if (m != null) {
                        timingIdx = i
                        match = m
                        break
                    }
                }
                if (timingIdx < 0 || match == null) continue
                val start = parseTimestamp(match.groupValues[1], match.groupValues[2], match.groupValues[3], match.groupValues[4])
                val end = parseTimestamp(match.groupValues[5], match.groupValues[6], match.groupValues[7], match.groupValues[8])
                if (end <= start) continue
                val bodyLines = lines.drop(timingIdx + 1)
                    .map { parseLineSpans(it) }
                    .filter { spans -> spans.any { it.text.isNotEmpty() } }
                if (bodyLines.isNotEmpty()) {
                    cues.add(VttCue(start = start, end = end, lines = bodyLines))
                }
            }
            cues.sortBy { it.start }
            return WebVtt(cues)
        }

        private fun parseTimestamp(h: String, m: String, s: String, ms: String): Double {
            val hours = h.toIntOrNull() ?: 0
            val minutes = m.toIntOrNull() ?: 0
            val seconds = s.toIntOrNull() ?: 0
            val millis = ms.toIntOrNull() ?: 0
            return hours * 3600.0 + minutes * 60.0 + seconds + millis / 1000.0
        }

        private fun parseLineSpans(line: String): List<StyledSpan> {
            val spans = mutableListOf<StyledSpan>()
            var bold = 0
            var italic = 0
            var underline = 0
            var cursor = 0
            for (m in tagRegex.findAll(line)) {
                if (m.range.first > cursor) {
                    val chunk = decodeEntities(line.substring(cursor, m.range.first))
                    if (chunk.isNotEmpty()) {
                        spans.add(StyledSpan(chunk, bold > 0, italic > 0, underline > 0))
                    }
                }
                val closing = m.groupValues[1] == "/"
                when (m.groupValues[2].lowercase()) {
                    "b" -> bold = if (closing) maxOf(0, bold - 1) else bold + 1
                    "i" -> italic = if (closing) maxOf(0, italic - 1) else italic + 1
                    "u" -> underline = if (closing) maxOf(0, underline - 1) else underline + 1
                }
                cursor = m.range.last + 1
            }
            if (cursor < line.length) {
                val tail = decodeEntities(line.substring(cursor))
                if (tail.isNotEmpty()) {
                    spans.add(StyledSpan(tail, bold > 0, italic > 0, underline > 0))
                }
            }
            return spans
        }

        private fun decodeEntities(text: String): String = text
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&nbsp;", "\u00A0")
            .replace("&lrm;", "\u200E")
            .replace("&rlm;", "\u200F")
            .replace("&amp;", "&")
    }
}
