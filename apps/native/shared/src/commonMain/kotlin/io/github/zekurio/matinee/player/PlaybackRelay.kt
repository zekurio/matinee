package io.github.zekurio.matinee.player

/**
 * Loopback HTTP relay (`127.0.0.1:0`) with a 24-byte random path secret so
 * libmpv never receives bearer tokens or signed upstream headers directly.
 */
expect class PlaybackRelay() {
    fun register(upstreamUrl: String, headers: Map<String, String>): String
    fun close()
}
