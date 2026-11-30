package io.github.zekurio.matinee.downloads

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.github.zekurio.matinee.platform.DownloadsPlatform
import io.github.zekurio.matinee.platform.NativeDownloadEntry
import io.github.zekurio.matinee.platform.NativeDownloadError
import io.github.zekurio.matinee.platform.NativeDownloadKind
import io.github.zekurio.matinee.platform.NativeDownloadRequest
import io.github.zekurio.matinee.platform.NativeDownloadState
import io.github.zekurio.matinee.platform.SavedSubtitleFile
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * [DownloadsPlatform] over this process's [Downloads], exposing live changes
 * through [entries] throttled to ~10 Hz.
 */
internal class AndroidDownloadsPlatform(private val activity: Activity) : DownloadsPlatform {
    private val downloads = Downloads.of(activity)
    private val main = Handler(Looper.getMainLooper())
    private val waiting = mutableListOf<(Boolean) -> Unit>()

    @Volatile
    private var closed = false

    @Volatile
    private var posted = false

    override val supported: Boolean = true

    private val _entries = MutableStateFlow(downloads.store.all.map(::toNative))
    override val entries: StateFlow<List<NativeDownloadEntry>> = _entries.asStateFlow()

    private val stopListening = downloads.store.listen { scheduleRefresh() }

    private fun scheduleRefresh() {
        if (closed || posted) return
        posted = true
        main.postDelayed(
            {
                posted = false
                if (!closed) {
                    _entries.value = downloads.store.all.map(::toNative)
                }
            },
            100L,
        )
    }

    fun release() {
        closed = true
        stopListening()
        main.removeCallbacksAndMessages(null)
    }

    override fun folder(): String = downloads.store.root.absolutePath

    override fun enqueue(request: NativeDownloadRequest) {
        downloads.enqueue(toEntry(request))
        _entries.value = downloads.store.all.map(::toNative)
    }

    override fun pause(id: String) {
        downloads.pause(id)
        _entries.value = downloads.store.all.map(::toNative)
    }

    override fun resume(id: String) {
        downloads.resume(id)
        _entries.value = downloads.store.all.map(::toNative)
    }

    override fun remove(id: String) {
        downloads.remove(id)
        _entries.value = downloads.store.all.map(::toNative)
    }

    override fun forgetServer(server: String) {
        downloads.forgetServer(server)
        _entries.value = downloads.store.all.map(::toNative)
    }

    override fun setUnmeteredOnly(on: Boolean) {
        downloads.unmeteredOnly = on
    }

    override fun setCredentials(server: String, token: String?, userAgent: String) {
        downloads.credentials.set(server, token, userAgent)
    }

    override fun restore() {
        downloads.restore()
    }

    override fun freeBytes(): Long = downloads.store.root.usableSpace

    private fun mayNotify(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    override suspend fun askToNotify(): Boolean {
        if (mayNotify()) return true
        return suspendCancellableCoroutine { continuation ->
            waiting += { granted -> if (continuation.isActive) continuation.resume(granted) }
            if (waiting.size == 1 && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), NOTIFY_REQUEST)
            }
        }
    }

    fun notifyAnswered() {
        val granted = mayNotify()
        val callbacks = waiting.toList()
        waiting.clear()
        callbacks.forEach { it(granted) }
    }

    companion object {
        const val NOTIFY_REQUEST = 7424

        fun toEntry(request: NativeDownloadRequest) = OfflineEntry(
            id = request.id,
            server = request.server,
            apiBase = request.apiBase,
            kind = when (request.kind) {
                NativeDownloadKind.ORIGINAL -> DownloadKind.ORIGINAL
                NativeDownloadKind.DEVICE -> DownloadKind.DEVICE
            },
            file = request.file,
            name = request.name,
            meta = request.meta,
            streamUrl = request.streamUrl,
            imageUrl = request.imageUrl,
            spec = request.spec,
            totalBytes = request.totalBytes,
            subtitles = request.subtitles.map { SavedSubtitle(it.trackId, it.file, it.url) },
        )

        fun toNative(entry: OfflineEntry) = NativeDownloadEntry(
            id = entry.id,
            server = entry.server,
            kind = if (entry.kind == DownloadKind.DEVICE) NativeDownloadKind.DEVICE else NativeDownloadKind.ORIGINAL,
            file = entry.file,
            name = entry.name,
            meta = entry.meta,
            state = when (entry.state) {
                DownloadState.RUNNING -> NativeDownloadState.RUNNING
                DownloadState.PAUSED -> NativeDownloadState.PAUSED
                DownloadState.DONE -> NativeDownloadState.DONE
                DownloadState.FAILED -> NativeDownloadState.FAILED
                else -> NativeDownloadState.QUEUED
            },
            bytes = entry.bytes,
            segment = entry.segment,
            subtitles = entry.subtitles.map { SavedSubtitleFile(it.trackId, it.file, it.url) },
            addedAt = entry.addedAt,
            totalBytes = entry.totalBytes,
            serverId = entry.serverId,
            image = entry.image,
            error = when (entry.errorKind) {
                DownloadError.UNREACHABLE -> NativeDownloadError.UNREACHABLE
                DownloadError.BROKE_OFF -> NativeDownloadError.BROKE_OFF
                DownloadError.FORBIDDEN -> NativeDownloadError.FORBIDDEN
                DownloadError.SERVER -> NativeDownloadError.SERVER
                else -> null
            },
            errorMessage = entry.error,
        )
    }
}
