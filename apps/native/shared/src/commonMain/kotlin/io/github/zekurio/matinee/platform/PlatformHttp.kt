package io.github.zekurio.matinee.platform

import io.ktor.client.HttpClient
import io.ktor.client.engine.HttpClientEngine

expect fun createPlatformHttpEngine(): HttpClientEngine

fun createMatineeHttpClient(engine: HttpClientEngine = createPlatformHttpEngine()): HttpClient =
    HttpClient(engine) {
        followRedirects = false
        expectSuccess = false
    }
