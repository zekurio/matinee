package dev.matinee.core

import android.graphics.BitmapFactory
import android.view.accessibility.CaptioningManager
import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.Player
import androidx.media3.common.text.CueGroup
import androidx.media3.common.util.UnstableApi
import androidx.media3.ui.SubtitleView
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import okhttp3.Request
import kotlin.math.roundToInt

/**
 * Shared Media3 [SubtitleView] Composable used by both phone and TV players.
 * Immediately replays [Player.getCurrentCues] on attach so rotating or toggling
 * captions never drops an active line.
 */
@UnstableApi
@Composable
fun Subtitles(
    player: Player,
    modifier: Modifier = Modifier,
    bottomPaddingFraction: Float = SubtitleView.DEFAULT_BOTTOM_PADDING_FRACTION,
) {
    val context = LocalContext.current
    val captioning = remember(context) { context.getSystemService(CaptioningManager::class.java) }
    var view by remember { mutableStateOf<SubtitleView?>(null) }

    DisposableEffect(player, view) {
        val listener = object : Player.Listener {
            override fun onCues(cueGroup: CueGroup) {
                view?.setCues(cueGroup.cues)
            }
        }
        player.addListener(listener)
        view?.setCues(player.currentCues.cues)
        onDispose { player.removeListener(listener) }
    }

    AndroidView(
        factory = { ctx ->
            SubtitleView(ctx).apply {
                setApplyEmbeddedStyles(false)
                setApplyEmbeddedFontSizes(false)
                setStyle(subtitleStyle(captioning))
                val scale = captioning?.takeIf { it.isEnabled }?.fontScale ?: 1f
                setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale)
                setBottomPaddingFraction(bottomPaddingFraction)
                setCues(player.currentCues.cues)
                view = this
            }
        },
        update = { subtitleView ->
            subtitleView.setBottomPaddingFraction(bottomPaddingFraction)
            subtitleView.setStyle(subtitleStyle(captioning))
            val scale = captioning?.takeIf { it.isEnabled }?.fontScale ?: 1f
            subtitleView.setFractionalTextSize(SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * scale)
        },
        modifier = modifier,
    )
}

/**
 * Bounded per-session trickplay sprite tile cache so scrubbing across tiles or hiding/showing
 * the scrub bar never re-downloads tiles or leaks bitmaps.
 */
class TrickplayTileCache(private val maxTiles: Int = 24) {
    private val tiles = mutableStateMapOf<String, ImageBitmap>()
    private val order = ArrayDeque<String>()

    fun get(key: String): ImageBitmap? = tiles[key]

    suspend fun load(itemId: String, images: TrickplayImages, tileIndex: Int): ImageBitmap? {
        val key = "${images.key}:$tileIndex"
        tiles[key]?.let { return it }
        val loaded = withContext(Dispatchers.IO) {
            attempt {
                val request = Request.Builder().url(images.tileUrl(itemId, tileIndex)).build()
                Server.http.newCall(request).await().use { response ->
                    if (!response.isSuccessful) return@attempt null
                    BitmapFactory.decodeStream(response.body.byteStream())?.asImageBitmap()
                }
            }.getOrNull()
        } ?: return null
        if (key !in tiles) {
            order.addLast(key)
            while (order.size > maxTiles) {
                val evicted = order.removeFirst()
                tiles.remove(evicted)
            }
        }
        tiles[key] = loaded
        return loaded
    }

    fun clear() {
        tiles.clear()
        order.clear()
    }
}

/**
 * Draws one frame out of a [TrickplayImages] sprite sheet for [seconds] into [itemId].
 * Guards against empty sprite sheets (`count <= 0`) and invalid tile dimensions.
 */
@Composable
fun TrickplayFrame(
    itemId: String,
    images: TrickplayImages,
    seconds: Double,
    cache: TrickplayTileCache,
    modifier: Modifier = Modifier,
) {
    if (images.count <= 0 || images.columns <= 0 || images.rows <= 0 || images.intervalSeconds <= 0.0) return
    val frame = (seconds / images.intervalSeconds).toInt().coerceIn(0, images.count - 1)
    val perTile = images.columns * images.rows
    val tileIndex = frame / perTile
    val inTile = frame % perTile
    val col = inTile % images.columns
    val row = inTile / images.columns
    val key = "${images.key}:$tileIndex"
    val bitmap = cache.get(key)

    LaunchedEffect(itemId, key) {
        if (cache.get(key) == null) cache.load(itemId, images, tileIndex)
    }

    Canvas(modifier) {
        val img = bitmap ?: return@Canvas
        val srcWidth = img.width / images.columns
        val srcHeight = img.height / images.rows
        if (srcWidth <= 0 || srcHeight <= 0) return@Canvas
        drawImage(
            image = img,
            srcOffset = IntOffset(col * srcWidth, row * srcHeight),
            srcSize = IntSize(srcWidth, srcHeight),
            dstSize = IntSize(size.width.roundToInt(), size.height.roundToInt()),
        )
    }
}

/**
 * Listener-driven Compose snapshot of [PlaybackController] state, shared by phone and TV
 * players instead of duplicating manual polling loops.
 */
@UnstableApi
class PlayerSnapshot(private val controller: PlaybackController) {
    var isPlaying by mutableStateOf(controller.player.isPlaying)
        internal set
    var buffering by mutableStateOf(controller.player.playbackState == Player.STATE_BUFFERING)
        internal set
    var ended by mutableStateOf(controller.player.playbackState == Player.STATE_ENDED)
        internal set
    var position by mutableDoubleStateOf(controller.filePosition)
        internal set
    var duration by mutableDoubleStateOf(controller.duration)
        internal set
    var speed by mutableFloatStateOf(controller.player.playbackParameters.speed)
        internal set

    fun sync() {
        val p = controller.player
        isPlaying = p.isPlaying
        buffering = p.playbackState == Player.STATE_BUFFERING
        ended = p.playbackState == Player.STATE_ENDED
        position = controller.filePosition
        duration = controller.duration
        speed = p.playbackParameters.speed
    }
}

@UnstableApi
@Composable
fun rememberPlayerSnapshot(controller: PlaybackController): PlayerSnapshot {
    val snapshot = remember(controller) { PlayerSnapshot(controller) }
    DisposableEffect(controller) {
        val listener = object : Player.Listener {
            override fun onEvents(player: Player, events: Player.Events) {
                snapshot.sync()
            }
        }
        controller.player.addListener(listener)
        snapshot.sync()
        onDispose { controller.player.removeListener(listener) }
    }
    LaunchedEffect(controller) {
        while (isActive) {
            snapshot.sync()
            delay(if (snapshot.isPlaying) 250L else 500L)
        }
    }
    return snapshot
}
