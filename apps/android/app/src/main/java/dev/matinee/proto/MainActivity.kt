package dev.matinee.proto

import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import dev.matinee.tv.TvActivity

private object PhoneRuntime {
    private var initialized = false

    fun ensureInitialized(app: Context) {
        if (initialized) return
        initialized = true
        // First: the download queue reads Wi-Fi only from it.
        DevicePrefs.init(app)
        DownloadStore.init(app)
    }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android TV's home screen launches TvActivity via LEANBACK_LAUNCHER, but
        // non-Leanback launchers (or an app updater's Open button) hit LAUNCHER.
        // Hand TV devices straight to TvActivity unless this is a browser sign-in return.
        val isAuthCallback = intent?.data?.let(BrowserSignIn::accepts) == true
        if (!isAuthCallback && isTelevision()) {
            startActivity(Intent(this, TvActivity::class.java))
            finish()
            return
        }
        PhoneRuntime.ensureInitialized(applicationContext)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT),
        )
        take(intent)
        setContent { MatineeTheme { Root() } }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        take(intent)
    }

    private fun isTelevision(): Boolean {
        val uiMode = getSystemService(UiModeManager::class.java)?.currentModeType
        return uiMode == Configuration.UI_MODE_TYPE_TELEVISION ||
            packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    }

    /** The browser's way back from signing in: [BrowserSignIn.REDIRECT] with `code` and `state`. */
    private fun take(intent: Intent?) {
        if (intent == null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return
        val uri = intent.data?.takeIf(BrowserSignIn::accepts) ?: return
        intent.data = null
        BrowserSignIn.callback = uri
    }
}
