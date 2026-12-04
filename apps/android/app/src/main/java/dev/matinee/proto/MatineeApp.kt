package dev.matinee.proto

import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import dev.matinee.core.Accounts
import dev.matinee.core.AppText
import dev.matinee.core.createMatineeImageLoader

/** Sets up :core with this build's server, and hands Coil the API's client so artwork goes out signed in too. */
class MatineeApp : Application(), SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        AppText.init(this)
        Accounts.init(this, BuildConfig.MATINEE_URL, BuildConfig.MATINEE_TOKEN)
        DownloadStore.init(this)
        DevicePrefs.init(this)
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader = createMatineeImageLoader(context)
}
