package io.github.zekurio.matinee

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture

/**
 * Hands the player's media session to the system, which shows its controls in
 * the notification shade, on the lock screen, and to headsets. Media3 posts the
 * notification and keeps it in step. The player owns the session; this service
 * only holds it while it plays.
 */
class PlaybackService : MediaSessionService() {
    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = current

    override fun onTaskRemoved(rootIntent: Intent?) {
        // Swiping the app away stops what plays, rather than leaving a notification behind.
        current?.player?.pause()
        stopSelf()
    }

    companion object {
        private var current: MediaSession? = null

        fun start(context: Context, session: MediaSession): ListenableFuture<MediaController> {
            current = session
            val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
            return MediaController.Builder(context, token).buildAsync()
        }

        fun stop(context: Context, controller: ListenableFuture<MediaController>) {
            MediaController.releaseFuture(controller)
            current = null
            context.stopService(Intent(context, PlaybackService::class.java))
        }
    }
}
