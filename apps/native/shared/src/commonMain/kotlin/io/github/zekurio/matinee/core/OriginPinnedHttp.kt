package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.ApiTransport
import io.github.zekurio.matinee.api.MatineeApi
import io.github.zekurio.matinee.api.Paths
import io.github.zekurio.matinee.api.SessionChangedException
import io.ktor.client.HttpClient
import io.ktor.client.request.HttpRequestBuilder
import io.ktor.client.request.header
import io.ktor.http.HttpHeaders
import io.ktor.http.Url

/**
 * Origin-pinned authorization builder:
 * - Always sets User-Agent.
 * - Never sends a bearer token to any origin other than the bound server.
 * - Throws [SessionChangedException] if the session version moved since this API was bound.
 */
fun buildOriginAuthorizer(
    serverOrigin: Url,
    userAgent: String,
    bearerToken: String?,
    boundGeneration: Long? = null,
    currentGeneration: (() -> Long)? = null,
): (HttpRequestBuilder, Url) -> Unit = { request, targetUrl ->
    request.headers.remove(HttpHeaders.Authorization)
    request.header(HttpHeaders.UserAgent, userAgent)
    if (bearerToken != null) {
        if (boundGeneration != null && currentGeneration != null && currentGeneration() != boundGeneration) {
            throw SessionChangedException()
        }
        if (sameOrigin(targetUrl, serverOrigin)) {
            request.header(HttpHeaders.Authorization, "Bearer $bearerToken")
        }
    }
}

fun buildBoundApi(
    client: HttpClient,
    origin: String,
    userAgent: String,
    bearerToken: String?,
    boundGeneration: Long,
    currentGeneration: () -> Long,
): MatineeApi {
    val url = parseOrigin(origin) ?: Url(origin)
    val transport = ApiTransport(
        paths = Paths(url),
        client = client,
        authorize = buildOriginAuthorizer(
            serverOrigin = url,
            userAgent = userAgent,
            bearerToken = bearerToken,
            boundGeneration = boundGeneration,
            currentGeneration = currentGeneration,
        ),
    )
    return MatineeApi(transport)
}

fun buildPlainApi(
    client: HttpClient,
    origin: String,
    userAgent: String,
): MatineeApi {
    val url = parseOrigin(origin) ?: Url(origin)
    val transport = ApiTransport(
        paths = Paths(url),
        client = client,
        authorize = buildOriginAuthorizer(
            serverOrigin = url,
            userAgent = userAgent,
            bearerToken = null,
        ),
    )
    return MatineeApi(transport)
}
