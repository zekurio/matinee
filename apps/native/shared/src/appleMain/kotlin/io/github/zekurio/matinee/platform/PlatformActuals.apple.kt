@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class)

package io.github.zekurio.matinee.platform

import io.ktor.client.engine.HttpClientEngine
import io.ktor.client.engine.darwin.Darwin
import kotlinx.cinterop.addressOf
import kotlinx.cinterop.reinterpret
import kotlinx.cinterop.usePinned
import platform.CoreCrypto.CC_SHA256
import platform.CoreCrypto.CC_SHA256_DIGEST_LENGTH
import platform.Foundation.NSDate
import platform.Foundation.NSURLRequestReloadIgnoringLocalCacheData
import platform.Foundation.NSURLSessionConfiguration
import platform.Foundation.timeIntervalSince1970
import platform.Security.SecRandomCopyBytes
import platform.Security.errSecSuccess
import platform.Security.kSecRandomDefault

actual fun sha256(bytes: ByteArray): ByteArray {
    val digest = UByteArray(CC_SHA256_DIGEST_LENGTH)
    if (bytes.isEmpty()) {
        digest.usePinned { out ->
            CC_SHA256(null, 0u, out.addressOf(0))
        }
    } else {
        bytes.usePinned { input ->
            digest.usePinned { out ->
                CC_SHA256(input.addressOf(0), bytes.size.toUInt(), out.addressOf(0))
            }
        }
    }
    return digest.asByteArray()
}

actual fun secureRandomBytes(count: Int): ByteArray {
    val out = ByteArray(count)
    if (count == 0) return out
    val status = out.usePinned { pinned ->
        SecRandomCopyBytes(kSecRandomDefault, count.toULong(), pinned.addressOf(0).reinterpret())
    }
    check(status == errSecSuccess) { "SecRandomCopyBytes failed with status $status" }
    return out
}

actual fun currentTimeMillis(): Long = (NSDate().timeIntervalSince1970 * 1000.0).toLong()

actual fun createPlatformHttpEngine(): HttpClientEngine = Darwin.create {
    configureSession {
        timeoutIntervalForRequest = 60.0
        timeoutIntervalForResource = 300.0
        requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData
        URLCache = null
        HTTPCookieAcceptPolicy = platform.Foundation.NSHTTPCookieAcceptPolicy.NSHTTPCookieAcceptPolicyNever
        HTTPShouldSetCookies = false
    }
}
