package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.AuthConfig
import io.github.zekurio.matinee.api.User

data class SavedServer(
    val origin: String,
    val user: User? = null,
    val name: String? = null,
) {
    val display: String get() = displayOf(origin)
    val label: String get() = name?.trim()?.takeIf { it.isNotEmpty() } ?: display
}

enum class Unreachability {
    NO_NETWORK,
    REFUSED,
    NOT_FOUND,
    TIMEOUT,
    CERTIFICATE,
    OTHER,
    UNREADABLE_SESSION,
}

sealed class AuthState {
    data class NoServer(val canCancel: Boolean = false) : AuthState()
    data class Connecting(val server: String) : AuthState()
    data class Unreachable(
        val server: String,
        val reason: Unreachability,
        val retrying: Boolean = false,
    ) : AuthState()
    data class SignedOut(
        val server: String,
        val config: AuthConfig,
        val adding: Boolean = false,
    ) : AuthState()
    data class SignedIn(val server: String, val user: User) : AuthState()
    data class Offline(val server: String, val user: User) : AuthState()
}

enum class ConnectErrorKind { EMPTY, NOT_MATINEE, FAILED }

sealed class ConnectResult {
    data object Connected : ConnectResult()
    data class Failure(val kind: ConnectErrorKind, val cause: Throwable? = null) : ConnectResult()
}

enum class SignInErrorKind { WRONG_STATE, FAILED }

sealed class SignInResult {
    data object SignedIn : SignInResult()
    data object Cancelled : SignInResult()
    data class Failure(val kind: SignInErrorKind, val cause: Throwable? = null) : SignInResult()
}

fun unreachabilityOf(error: Throwable, hasNetwork: Boolean): Unreachability {
    if (!hasNetwork) return Unreachability.NO_NETWORK
    val chain = generateSequence(error) { it.cause }.take(6).toList()
    val combined = chain.joinToString(" | ") { "${it::class.simpleName.orEmpty()}: ${it.message.orEmpty()}" }.lowercase()
    return when {
        "timeout" in combined || "timed out" in combined || "-1001" in combined -> Unreachability.TIMEOUT
        "ssl" in combined || "tls" in combined || "certificate" in combined || "handshake" in combined ||
            "certpath" in combined || "-120" in combined -> Unreachability.CERTIFICATE
        "unknownhost" in combined || "failed host lookup" in combined || "no address associated" in combined ||
            "nxdomain" in combined || "-1003" in combined || "-1006" in combined -> Unreachability.NOT_FOUND
        "refused" in combined || "unreachable" in combined || "-1004" in combined || "-1009" in combined ->
            Unreachability.REFUSED
        else -> Unreachability.OTHER
    }
}

fun isDisconnectError(error: Throwable): Boolean {
    val chain = generateSequence(error) { it.cause }.take(6).toList()
    val combined = chain.joinToString(" | ") { "${it::class.simpleName.orEmpty()}: ${it.message.orEmpty()}" }.lowercase()
    return "socket" in combined ||
        "timeout" in combined ||
        "timed out" in combined ||
        "unknownhost" in combined ||
        "connect" in combined ||
        "ssl" in combined ||
        "tls" in combined ||
        "eof" in combined ||
        "unresolved" in combined ||
        "nsurlerror" in combined ||
        "offline" in combined ||
        "network" in combined
}
