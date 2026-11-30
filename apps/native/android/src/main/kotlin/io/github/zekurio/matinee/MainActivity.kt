// SPDX-License-Identifier: GPL-3.0-only
package io.github.zekurio.matinee

import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.compose.ui.platform.ComposeView
import androidx.media3.common.util.UnstableApi
import io.github.zekurio.matinee.downloads.AndroidDownloadsPlatform
import io.github.zekurio.matinee.state.AppGraph
import io.github.zekurio.matinee.system.AndroidLocalNetworkAccess
import io.github.zekurio.matinee.system.readAndroidDynamicPalette
import io.github.zekurio.matinee.ui.MatineeApp

@androidx.annotation.OptIn(UnstableApi::class)
class MainActivity : ComponentActivity() {
    private lateinit var platform: AndroidPlatformServices
    private lateinit var graph: AppGraph

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        super.onCreate(savedInstanceState)

        // Allow the video SurfaceView placed at index 0 of android.R.id.content
        // to show cleanly behind the transparent ComposeView on Route.Play.
        window.setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))

        platform = AndroidPlatformServices(this)
        if (savedInstanceState == null) {
            platform.tvWatchNext?.opened(intent, running = false)
        }
        graph = AppGraph(platform = platform)
        val dynamicPalette = readAndroidDynamicPalette(this)

        val composeView = ComposeView(this).apply {
            setBackgroundColor(Color.TRANSPARENT)
            setContent {
                MatineeApp(
                    graph = graph,
                    dynamicPalette = dynamicPalette,
                    onExitApp = { finish() },
                )
            }
        }
        setContentView(
            composeView,
            ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT,
            ),
        )

        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (!graph.router.handleBack()) {
                        finish()
                    }
                }
            },
        )
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        platform.tvWatchNext?.opened(intent, running = true)
    }

    override fun onStart() {
        super.onStart()
        platform.setForeground(true)
    }

    override fun onResume() {
        super.onResume()
        platform.androidBrowserAuth.onActivityResumed()
    }

    override fun onStop() {
        platform.setForeground(false)
        super.onStop()
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        platform.androidPlayerSystem.userLeaving()
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        platform.androidPlayerSystem.pictureInPictureChanged(isInPictureInPictureMode)
    }

    @Deprecated("Bridges non-Compose Android intent requests from AndroidSystemTools")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (!platform.systemTools.onActivityResult(requestCode, resultCode, data)) {
            @Suppress("DEPRECATION")
            super.onActivityResult(requestCode, resultCode, data)
        }
    }

    @Deprecated("Bridges runtime permission prompts from Android platform services")
    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<String>,
        grantResults: IntArray,
    ) {
        when (requestCode) {
            AndroidLocalNetworkAccess.LOCAL_NETWORK_REQUEST -> platform.localNetworkAccess.onPermissionAnswered()
            AndroidDownloadsPlatform.NOTIFY_REQUEST -> platform.androidDownloads.notifyAnswered()
            else -> {
                if (!platform.systemTools.onRequestPermissionsResult(requestCode)) {
                    @Suppress("DEPRECATION")
                    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
                }
            }
        }
    }

    override fun onDestroy() {
        platform.release()
        super.onDestroy()
    }
}
