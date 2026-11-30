package io.github.zekurio.matinee.player

/**
 * On Apple platforms, the Swift host registers upstream media URLs with its own
 * loopback HTTP relay (or passes the registered relay URL to libmpv).
 * The Kotlin side exposes a hook that Swift installs at app startup.
 */
object ApplePlaybackRelayBridge {
    var registerHandler: ((upstreamUrl: String, headers: Map<String, String>) -> String)? = null
    var closeHandler: (() -> Unit)? = null
}

actual class PlaybackRelay actual constructor() {
    actual fun register(upstreamUrl: String, headers: Map<String, String>): String =
        ApplePlaybackRelayBridge.registerHandler?.invoke(upstreamUrl, headers) ?: upstreamUrl

    actual fun close() {
        ApplePlaybackRelayBridge.closeHandler?.invoke()
    }
}
