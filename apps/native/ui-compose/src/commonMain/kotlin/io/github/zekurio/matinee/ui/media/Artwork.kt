package io.github.zekurio.matinee.ui.media

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.compose.AsyncImage
import coil3.compose.LocalPlatformContext
import coil3.network.NetworkHeaders
import coil3.network.httpHeaders
import coil3.network.ktor3.KtorNetworkFetcherFactory
import coil3.request.ImageRequest
import coil3.request.crossfade
import io.github.zekurio.matinee.api.Artwork
import io.github.zekurio.matinee.api.ArtworkSize
import io.github.zekurio.matinee.api.Paths
import io.github.zekurio.matinee.core.SessionController
import io.github.zekurio.matinee.ui.kit.KitIcon
import io.github.zekurio.matinee.ui.kit.Lucide
import io.github.zekurio.matinee.ui.kit.LucideIcon
import io.github.zekurio.matinee.ui.kit.MatineeTheme
import io.ktor.client.HttpClient
import io.ktor.http.Url

class ArtworkEnvironment(
    val paths: Paths?,
    val session: SessionController,
    val imageLoader: ImageLoader,
) {
    fun artworkUrl(artwork: Artwork?, size: ArtworkSize = ArtworkSize.MEDIUM): String? {
        val art = artwork ?: return null
        val p = paths ?: return null
        return p.artwork(art.id, size).toString()
    }

    fun externalOrServerUrl(rawUrl: String?): String? {
        val value = rawUrl?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        if (value.startsWith("http://") || value.startsWith("https://")) return value
        val p = paths ?: return null
        return p.server(value).toString()
    }

    fun headersFor(urlString: String): NetworkHeaders {
        val parsed = runCatching { Url(urlString) }.getOrNull() ?: return NetworkHeaders.EMPTY
        val raw = session.authHeadersFor(parsed)
        val builder = NetworkHeaders.Builder()
        for ((k, v) in raw) builder[k] = v
        return builder.build()
    }
}

val LocalArtworkEnv = compositionLocalOf<ArtworkEnvironment?> { null }

@Composable
fun ProvideArtworkEnvironment(
    paths: Paths?,
    session: SessionController,
    httpClient: HttpClient,
    content: @Composable () -> Unit,
) {
    val platformContext: PlatformContext = LocalPlatformContext.current
    val imageLoader = remember(platformContext, httpClient) {
        ImageLoader.Builder(platformContext)
            .components { add(KtorNetworkFetcherFactory(httpClient = { httpClient })) }
            .build()
    }
    val env = remember(paths, session, imageLoader) {
        ArtworkEnvironment(paths = paths, session = session, imageLoader = imageLoader)
    }
    CompositionLocalProvider(LocalArtworkEnv provides env) {
        content()
    }
}

@Composable
fun MatineeArtwork(
    artwork: Artwork?,
    modifier: Modifier = Modifier,
    size: ArtworkSize = ArtworkSize.MEDIUM,
    contentDescription: String? = null,
    contentScale: ContentScale = ContentScale.Crop,
    fallbackIcon: LucideIcon? = Lucide.film,
    localFilePath: String? = null,
) {
    val env = LocalArtworkEnv.current
    val url = localFilePath?.takeIf { it.isNotBlank() } ?: env?.artworkUrl(artwork, size)
    MatineeImageUrl(
        url = url,
        blurHash = artwork?.placeholder?.blurhash,
        modifier = modifier,
        contentDescription = contentDescription,
        contentScale = contentScale,
        fallbackIcon = fallbackIcon,
    )
}

@Composable
fun MatineeImageUrl(
    url: String?,
    modifier: Modifier = Modifier,
    blurHash: String? = null,
    contentDescription: String? = null,
    contentScale: ContentScale = ContentScale.Crop,
    fallbackIcon: LucideIcon? = Lucide.film,
) {
    val colors = MatineeTheme.colors
    val env = LocalArtworkEnv.current
    val platformContext = LocalPlatformContext.current

    Box(
        modifier = modifier.background(colors.secondary),
        contentAlignment = Alignment.Center,
    ) {
        if (!blurHash.isNullOrBlank()) {
            BlurHashPlaceholder(hash = blurHash, modifier = Modifier.fillMaxSize())
        } else if (fallbackIcon != null) {
            KitIcon(icon = fallbackIcon, tint = colors.mutedForeground.copy(alpha = 0.45f), size = 24.dp)
        }

        if (!url.isNullOrBlank() && env != null) {
            val request = remember(url, env) {
                val builder = ImageRequest.Builder(platformContext)
                    .data(url)
                    .crossfade(180)
                if (url.startsWith("http://") || url.startsWith("https://")) {
                    builder.httpHeaders(env.headersFor(url))
                }
                builder.build()
            }
            AsyncImage(
                model = request,
                contentDescription = contentDescription,
                imageLoader = env.imageLoader,
                contentScale = contentScale,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

fun userInitials(name: String?): String {
    val clean = name?.trim().orEmpty()
    if (clean.isEmpty()) return "?"
    val parts = clean.split(Regex("""[\s._-]+""")).filter { it.isNotEmpty() }
    return when {
        parts.size >= 2 -> "${parts[0].first()}${parts[1].first()}".uppercase()
        clean.length >= 2 -> clean.take(2).uppercase()
        else -> clean.uppercase()
    }
}

@Composable
fun MatineeAvatar(
    name: String?,
    avatarUrl: String?,
    modifier: Modifier = Modifier,
    size: Dp = 36.dp,
    shape: Shape = CircleShape,
) {
    val colors = MatineeTheme.colors
    val text = MatineeTheme.text
    val env = LocalArtworkEnv.current
    val resolvedUrl = env?.externalOrServerUrl(avatarUrl)
    val initials = remember(name) { userInitials(name) }

    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(colors.accentSurface, shape)
            .border(1.dp, colors.border, shape),
        contentAlignment = Alignment.Center,
    ) {
        BasicText(
            text = initials,
            style = text.initials.copy(
                fontSize = (size.value * 0.36f).sp,
                lineHeight = (size.value * 0.42f).sp,
                fontWeight = FontWeight.Bold,
                color = colors.accent,
            ),
            maxLines = 1,
        )
        if (!resolvedUrl.isNullOrBlank() && env != null) {
            val platformContext = LocalPlatformContext.current
            val request = remember(resolvedUrl, env) {
                // External OIDC avatarUrl loads unauthenticated because env.headersFor checks sameOrigin.
                ImageRequest.Builder(platformContext)
                    .data(resolvedUrl)
                    .httpHeaders(env.headersFor(resolvedUrl))
                    .crossfade(160)
                    .build()
            }
            AsyncImage(
                model = request,
                contentDescription = name,
                imageLoader = env.imageLoader,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}
