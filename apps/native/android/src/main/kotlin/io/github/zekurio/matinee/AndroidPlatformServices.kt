package io.github.zekurio.matinee

import android.app.Activity
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import io.github.zekurio.matinee.display.AndroidDisplayController
import io.github.zekurio.matinee.downloads.AndroidDownloadsPlatform
import io.github.zekurio.matinee.launcher.WatchNext
import io.github.zekurio.matinee.platform.DeviceFacts
import io.github.zekurio.matinee.platform.DevicePlatform
import io.github.zekurio.matinee.platform.NoopWatchNextPlatform
import io.github.zekurio.matinee.platform.PlatformServices
import io.github.zekurio.matinee.platform.WatchNextPlatform
import io.github.zekurio.matinee.player.AndroidPlayerHost
import io.github.zekurio.matinee.player.system.AndroidPlayerSystem
import io.github.zekurio.matinee.system.AndroidBrowserAuth
import io.github.zekurio.matinee.system.AndroidKeyValueStore
import io.github.zekurio.matinee.system.AndroidLanDiscovery
import io.github.zekurio.matinee.system.AndroidLinkOpener
import io.github.zekurio.matinee.system.AndroidLocalNetworkAccess
import io.github.zekurio.matinee.system.AndroidNetworkMonitor
import io.github.zekurio.matinee.system.AndroidSecretStore
import io.github.zekurio.matinee.system.AndroidSystemTools
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.TimeZone

@OptIn(UnstableApi::class)
internal class AndroidPlatformServices(
    private val activity: Activity,
) : PlatformServices {
    private val isTv = activity.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)

    override val device: DeviceFacts = DeviceFacts(
        platform = if (isTv) DevicePlatform.ANDROID_TV else DevicePlatform.ANDROID,
        name = Settings.Global.getString(activity.contentResolver, Settings.Global.DEVICE_NAME)
            ?.takeIf { it.isNotBlank() }
            ?: Build.MODEL,
        model = Build.MODEL,
        osVersion = Build.VERSION.RELEASE,
        appVersion = runCatching {
            activity.packageManager.getPackageInfo(activity.packageName, 0).versionName
        }.getOrNull().orEmpty().ifBlank { BuildConfig.VERSION_NAME },
        timeZone = TimeZone.getDefault().id,
        isDebug = BuildConfig.DEBUG,
    )

    override val keyValue = AndroidKeyValueStore(activity)
    override val secrets = AndroidSecretStore(activity)
    val networkMonitor = AndroidNetworkMonitor(activity)
    override val network get() = networkMonitor

    val localNetworkAccess = AndroidLocalNetworkAccess(activity)
    override val localNetwork get() = localNetworkAccess

    val androidBrowserAuth = AndroidBrowserAuth(activity)
    override val browserAuth get() = androidBrowserAuth

    override val linkOpener = AndroidLinkOpener(activity)
    override val display = AndroidDisplayController(activity)

    val systemTools = AndroidSystemTools(activity)
    override val system get() = systemTools

    override val lanDiscovery = AndroidLanDiscovery()

    val androidPlayerHost = AndroidPlayerHost(activity)
    override val playerHost get() = androidPlayerHost

    val androidPlayerSystem = AndroidPlayerSystem(activity) {
        androidPlayerHost.allowPlayInBackground()
    }
    override val playerSystem get() = androidPlayerSystem

    val androidDownloads = AndroidDownloadsPlatform(activity)
    override val downloads get() = androidDownloads

    val tvWatchNext: WatchNext? = if (isTv) WatchNext(activity) else null
    override val watchNext: WatchNextPlatform = tvWatchNext ?: NoopWatchNextPlatform()

    private val _appForeground = MutableStateFlow(true)
    override val appForeground: StateFlow<Boolean> = _appForeground.asStateFlow()

    fun setForeground(active: Boolean) {
        _appForeground.value = active
        if (active) {
            androidPlayerHost.enterForeground()
        } else {
            androidPlayerHost.pauseForBackground()
        }
    }

    override fun cacheDir(): String = activity.cacheDir.absolutePath

    fun release() {
        androidPlayerSystem.release()
        androidPlayerHost.release()
        androidDownloads.release()
        systemTools.release()
        networkMonitor.release()
    }
}
