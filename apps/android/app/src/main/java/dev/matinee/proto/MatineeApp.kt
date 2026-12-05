package dev.matinee.proto

import android.app.Application
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import dev.matinee.core.Accounts
import dev.matinee.core.AppText
import dev.matinee.core.createMatineeImageLoader

/**
 * Sets up shared :core singletons for both phone and TV activities, and hands
 * Coil the API's client so artwork goes out signed in too. Phone-only state
 * (DevicePrefs, DownloadStore) initializes lazily from [MainActivity] so TV
 * launches never scan download folders or touch WorkManager.
 */
class MatineeApp : Application(), SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        AppText.init(this)
        Accounts.init(this, BuildConfig.MATINEE_URL, BuildConfig.MATINEE_TOKEN)
    }

    override fun newImageLoader(context: PlatformContext): ImageLoader = createMatineeImageLoader(context)
}
