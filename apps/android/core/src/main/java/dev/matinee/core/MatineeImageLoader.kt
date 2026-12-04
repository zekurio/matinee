package dev.matinee.core

import coil3.ImageLoader
import coil3.PlatformContext
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import coil3.request.crossfade

/**
 * Coil with the same client as the API, so artwork and avatars go out signed in, as the
 * active profile, too.
 * An app's Application hands it out as its `SingletonImageLoader.Factory`.
 */
fun createMatineeImageLoader(context: PlatformContext): ImageLoader =
    ImageLoader.Builder(context)
        .components { add(OkHttpNetworkFetcherFactory(callFactory = { Server.http })) }
        .crossfade(true)
        .build()
