package io.github.zekurio.matinee.platform

import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.okhttp.OkHttp
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit

private val secureRandom = SecureRandom()

actual fun sha256(bytes: ByteArray): ByteArray =
    MessageDigest.getInstance("SHA-256").digest(bytes)

actual fun secureRandomBytes(count: Int): ByteArray =
    ByteArray(count).also(secureRandom::nextBytes)

actual fun currentTimeMillis(): Long = System.currentTimeMillis()

actual fun createPlatformHttpEngine(): HttpClientEngine = OkHttp.create {
    config {
        connectTimeout(15, TimeUnit.SECONDS)
        readTimeout(60, TimeUnit.SECONDS)
        writeTimeout(60, TimeUnit.SECONDS)
        followRedirects(false)
        followSslRedirects(false)
    }
}
