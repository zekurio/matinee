package io.github.zekurio.matinee.player.system

import android.app.Activity
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.os.Build
import android.provider.Settings
import android.util.Rational
import android.view.WindowManager
import android.view.accessibility.CaptioningManager
import android.view.accessibility.CaptioningManager.CaptionStyle
import androidx.core.content.ContextCompat
import io.github.zekurio.matinee.R
import io.github.zekurio.matinee.platform.MediaCommand
import io.github.zekurio.matinee.platform.MediaCommandKind
import io.github.zekurio.matinee.platform.MediaControlInfo
import io.github.zekurio.matinee.platform.MediaControlState
import io.github.zekurio.matinee.platform.PlayerSystemPlatform
import io.github.zekurio.matinee.platform.SubtitleEdge
import io.github.zekurio.matinee.platform.SystemCaptionStyle
import io.github.zekurio.matinee.platform.SystemLevels
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlin.math.roundToInt

/**
 * What the player asks of the device around the video: the window's own
 * brightness, media volume, picture in picture, caption style, and the media
 * session ([MediaControls]).
 */
internal class AndroidPlayerSystem(
    private val activity: Activity,
    private val playPressed: () -> Unit,
) : PlayerSystemPlatform {
    private val audio = activity.getSystemService(AudioManager::class.java)
    private var auto = false
    private val media = MediaControls(activity, ::send)

    private val _pipActive = MutableStateFlow(activity.isInPictureInPictureMode)
    override val pictureInPictureActive: StateFlow<Boolean> = _pipActive.asStateFlow()

    private val _mediaCommands = MutableSharedFlow<MediaCommand>(extraBufferCapacity = 16)
    override val mediaCommands: Flow<MediaCommand> = _mediaCommands.asSharedFlow()

    private val actions = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val ordinal = intent.getIntExtra(EXTRA_COMMAND, -1)
            val kind = MediaCommandKind.entries.getOrNull(ordinal) ?: return
            send(MediaCommand(kind))
        }
    }

    init {
        ContextCompat.registerReceiver(activity, actions, IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun levels(): SystemLevels = SystemLevels(brightness(), volume())

    private fun volume(): Double? {
        val audio = audio ?: return null
        if (audio.isVolumeFixed) return null
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        return if (max > 0) audio.getStreamVolume(AudioManager.STREAM_MUSIC).toDouble() / max else 0.0
    }

    override fun setVolume(level: Double): Double {
        val audio = audio ?: return 0.0
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        if (max <= 0) return 0.0
        val step = (level * max).roundToInt().coerceIn(0, max)
        runCatching { audio.setStreamVolume(AudioManager.STREAM_MUSIC, step, 0) }
        return volume() ?: 0.0
    }

    private fun brightness(): Double {
        val own = activity.window.attributes.screenBrightness
        if (own in 0f..1f) return own.toDouble()
        val system = runCatching {
            Settings.System.getInt(activity.contentResolver, Settings.System.SCREEN_BRIGHTNESS)
        }.getOrNull()
        return system?.let { it / 255.0 } ?: 0.5
    }

    override fun setBrightness(brightness: Double?) {
        val window = activity.window
        window.attributes = window.attributes.apply {
            screenBrightness = brightness?.toFloat()?.coerceIn(0f, 1f)
                ?: WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
        }
    }

    override fun hasPictureInPicture(): Boolean =
        activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

    override fun enterPictureInPicture(): Boolean =
        runCatching { activity.enterPictureInPictureMode(params(auto).build()) }.getOrDefault(false)

    override fun setAutoPictureInPicture(enabled: Boolean) {
        auto = enabled
        refreshParams()
    }

    private fun refreshParams() {
        if (!hasPictureInPicture()) return
        runCatching { activity.setPictureInPictureParams(params(auto).build()) }
    }

    private fun params(auto: Boolean): PictureInPictureParams.Builder =
        PictureInPictureParams.Builder().setAspectRatio(ASPECT).setActions(remoteActions()).apply {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAutoEnterEnabled(auto)
        }

    private fun remoteActions(): List<RemoteAction> {
        val info = media.info ?: return emptyList()
        val playing = media.playing
        return listOfNotNull(
            info.backLabel?.takeIf { info.backMs != null }?.let {
                action(R.drawable.lucide_rotate_ccw, it, MediaCommandKind.BACK)
            },
            if (playing) {
                action(R.drawable.lucide_pause_filled, info.pauseLabel, MediaCommandKind.PAUSE)
            } else {
                action(R.drawable.lucide_play_filled, info.playLabel, MediaCommandKind.PLAY)
            },
            info.aheadLabel?.takeIf { info.aheadMs != null }?.let {
                action(R.drawable.lucide_rotate_cw, it, MediaCommandKind.AHEAD)
            },
        ).take(activity.maxNumPictureInPictureActions.coerceAtLeast(1))
    }

    private fun action(icon: Int, label: String, kind: MediaCommandKind): RemoteAction = RemoteAction(
        Icon.createWithResource(activity, icon),
        label,
        label,
        PendingIntent.getBroadcast(
            activity,
            kind.ordinal,
            Intent(ACTION).setPackage(activity.packageName).putExtra(EXTRA_COMMAND, kind.ordinal),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        ),
    )

    override fun showMedia(info: MediaControlInfo) {
        media.show(info)
        refreshParams()
    }

    override fun setMediaState(state: MediaControlState) {
        val was = media.playing
        media.update(state)
        if (was != media.playing) refreshParams()
    }

    override fun hideMedia() {
        media.hide()
        refreshParams()
    }

    override fun captionStyle(): SystemCaptionStyle? {
        val captions = activity.getSystemService(CaptioningManager::class.java) ?: return null
        val style = captions.userStyle
        return SystemCaptionStyle(
            foregroundArgb = style.foregroundColor.toLong() and 0xFFFFFFFFL,
            backgroundArgb = style.backgroundColor.toLong() and 0xFFFFFFFFL,
            windowArgb = style.windowColor.toLong() and 0xFFFFFFFFL,
            edge = when (style.edgeType) {
                CaptionStyle.EDGE_TYPE_OUTLINE -> SubtitleEdge.OUTLINE
                CaptionStyle.EDGE_TYPE_DROP_SHADOW -> SubtitleEdge.SHADOW
                CaptionStyle.EDGE_TYPE_RAISED -> SubtitleEdge.RAISED
                CaptionStyle.EDGE_TYPE_DEPRESSED -> SubtitleEdge.DEPRESSED
                else -> SubtitleEdge.NONE
            },
            edgeColorArgb = style.edgeColor.toLong() and 0xFFFFFFFFL,
            scale = captions.fontScale.toDouble(),
        )
    }

    override fun openCaptionSettings() {
        runCatching { activity.startActivity(Intent(Settings.ACTION_CAPTIONING_SETTINGS)) }
    }

    private fun send(command: MediaCommand) {
        if (command.kind == MediaCommandKind.PLAY) playPressed()
        _mediaCommands.tryEmit(command)
    }

    fun userLeaving() {
        if (auto && Build.VERSION.SDK_INT < Build.VERSION_CODES.S) enterPictureInPicture()
    }

    fun pictureInPictureChanged(active: Boolean) {
        _pipActive.value = active
    }

    fun release() {
        media.hide()
        runCatching { activity.unregisterReceiver(actions) }
    }

    private companion object {
        const val ACTION = "io.github.zekurio.matinee.PLAYER_ACTION"
        const val EXTRA_COMMAND = "command"
        val ASPECT = Rational(16, 9)
    }
}
