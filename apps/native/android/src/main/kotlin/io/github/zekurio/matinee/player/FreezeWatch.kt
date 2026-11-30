package io.github.zekurio.matinee.player

/**
 * Notices a video decoder that stopped putting out frames while playback
 * goes on: the clock runs, audio and subtitles move, and the picture holds
 * still. ExoPlayer reports no error for that, so nothing would fall back.
 */
internal class FreezeWatch(private val limitMs: Long = FREEZE_MS) {
    @Volatile
    private var lastFrameAt = NEVER
    private var watchingSince = NEVER

    fun frame(atMs: Long) {
        lastFrameAt = atMs
    }

    fun reset() {
        lastFrameAt = NEVER
        watchingSince = NEVER
    }

    fun check(nowMs: Long, playing: Boolean, shown: Boolean): Boolean {
        if (!playing || !shown) {
            watchingSince = NEVER
            return false
        }
        if (watchingSince == NEVER) watchingSince = nowMs
        return nowMs - maxOf(lastFrameAt, watchingSince) >= limitMs
    }

    private companion object {
        const val NEVER = -1L
        const val FREEZE_MS = 5_000L
    }
}
