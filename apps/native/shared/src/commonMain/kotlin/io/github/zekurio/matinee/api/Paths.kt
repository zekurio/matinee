package io.github.zekurio.matinee.api

import io.ktor.http.URLBuilder
import io.ktor.http.Url
import io.ktor.http.encodedPath
import io.ktor.http.takeFrom

enum class ArtworkSize(val wire: String, val widthPx: Int) {
    THUMB("thumb", 240),
    SMALL("small", 480),
    MEDIUM("medium", 960),
    LARGE("large", 1920),
    XLARGE("xlarge", 3840),
    ;

    companion object {
        fun forPixels(pixels: Double, largest: ArtworkSize = LARGE): ArtworkSize {
            for (size in entries) {
                if (size.ordinal >= largest.ordinal) return largest
                if (size.widthPx >= pixels) return size
            }
            return largest
        }
    }
}

class Paths(val base: Url) {
    constructor(baseUrl: String) : this(Url(baseUrl))

    fun route(segments: List<String>, query: Map<String, String> = emptyMap()): Url {
        val builder = URLBuilder().takeFrom(base)
        val baseSegments = base.segments.filter { it.isNotEmpty() }
        val full = (baseSegments + segments.filter { it.isNotEmpty() })
        builder.encodedPath = "/" + full.joinToString("/") { encodePathSegment(it) }
        builder.parameters.clear()
        for ((k, v) in query) {
            builder.parameters.append(k, v)
        }
        return builder.build()
    }

    fun artwork(id: String, size: ArtworkSize = ArtworkSize.SMALL): Url =
        route(listOf("api", "artwork", id), mapOf("size" to size.wire))

    fun thumbnail(itemId: String, large: Boolean = false): Url =
        route(listOf("api", "media", itemId, "thumbnail"), mapOf("size" to if (large) "large" else "small"))

    fun stream(itemId: String): Url =
        route(listOf("api", "media", itemId, "stream"))

    fun server(path: String): Url {
        if (path.startsWith("http://") || path.startsWith("https://")) {
            return Url(path)
        }
        val cleanBase = base.toString().trimEnd('/')
        val cleanPath = if (path.startsWith('/')) path else "/$path"
        return Url("$cleanBase$cleanPath")
    }

    fun subtitle(itemId: String, trackId: String, ass: Boolean = false): Url =
        route(
            listOf("api", "media", itemId, "subtitles", trackId),
            if (ass) mapOf("delivery" to "ass") else emptyMap(),
        )

    fun trickplayTile(itemId: String, key: String, tile: Int): Url =
        route(listOf("api", "media", itemId, "trickplay", key, "$tile.jpg"))

    fun authorize(
        redirectUri: String,
        state: String,
        codeChallenge: String,
        platform: String,
        deviceName: String? = null,
    ): Url {
        val query = buildMap {
            put("redirect_uri", redirectUri)
            put("state", state)
            put("code_challenge", codeChallenge)
            put("code_challenge_method", "S256")
            put("platform", platform)
            if (!deviceName.isNullOrBlank()) put("device_name", deviceName)
        }
        return route(listOf("authorize"), query)
    }

    companion object {
        private fun encodePathSegment(segment: String): String {
            val sb = StringBuilder(segment.length)
            for (b in segment.encodeToByteArray()) {
                val c = b.toInt() and 0xFF
                val unreserved = (c in 'a'.code..'z'.code) ||
                    (c in 'A'.code..'Z'.code) ||
                    (c in '0'.code..'9'.code) ||
                    c == '-'.code || c == '.'.code || c == '_'.code || c == '~'.code
                if (unreserved) {
                    sb.append(c.toChar())
                } else {
                    sb.append('%')
                    sb.append(HEX[c ushr 4])
                    sb.append(HEX[c and 0x0F])
                }
            }
            return sb.toString()
        }

        private const val HEX = "0123456789ABCDEF"
    }
}
