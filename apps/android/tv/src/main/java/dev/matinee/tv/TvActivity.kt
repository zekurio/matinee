package dev.matinee.tv

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat

private object TvRuntime {
    private var initialized = false

    fun ensureInitialized(app: Context) {
        if (initialized) return
        initialized = true
        TvPrefs.init(app)
        // A cold launch: ask who's watching when there's someone to pick.
        TvProfiles.decideLaunch()
    }
}

class TvActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        TvRuntime.ensureInitialized(applicationContext)
        // The whole screen, dark from the first frame (the theme's window
        // background), with any system bars a TV shows out of the way.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        setContent { MatineeTvTheme { TvRoot() } }
    }
}
