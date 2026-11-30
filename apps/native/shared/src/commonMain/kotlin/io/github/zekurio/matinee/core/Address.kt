package io.github.zekurio.matinee.core

import io.ktor.http.URLProtocol
import io.ktor.http.Url

fun displayOf(url: Url): String {
    val scheme = url.protocol.name.lowercase()
    val rawHost = url.host.lowercase()
    val host = if (':' in rawHost && !rawHost.startsWith('[')) "[$rawHost]" else rawHost
    val defaultPort = url.protocol.defaultPort
    val port = if (url.specifiedPort != 0 && url.specifiedPort != defaultPort) ":${url.specifiedPort}" else ""
    return "$scheme://$host$port"
}

fun displayOf(rawUrl: String): String =
    parseOrigin(rawUrl)?.let(::displayOf) ?: rawUrl.trim().trimEnd('/')

fun originKey(url: Url): String = "${displayOf(url)}/"

fun originKey(rawUrl: String): String =
    parseOrigin(rawUrl)?.let(::originKey) ?: "${rawUrl.trim().trimEnd('/')}/"

fun parseOrigin(input: String): Url? {
    val trimmed = input.trim()
    if (trimmed.isEmpty() || trimmed.any { it.isWhitespace() }) return null
    val parsed = runCatching { Url(trimmed) }.getOrNull() ?: return null
    if (parsed.protocol != URLProtocol.HTTP && parsed.protocol != URLProtocol.HTTPS) return null
    if (parsed.host.isEmpty() || parsed.host.any { it.isWhitespace() }) return null
    if (parsed.specifiedPort !in 0..65535) return null
    // Reject trailing empty port like "http://host:"
    val authorityStart = trimmed.indexOf("://")
    if (authorityStart < 0) return null
    val afterScheme = trimmed.substring(authorityStart + 3)
    val authority = afterScheme.substringBefore('/').substringBefore('?').substringBefore('#')
    if (authority.endsWith(':')) return null
    return Url("${displayOf(parsed)}/")
}

fun sameOrigin(a: Url, b: Url): Boolean =
    a.protocol.name.equals(b.protocol.name, ignoreCase = true) &&
        a.host.equals(b.host, ignoreCase = true) &&
        a.port == b.port

fun sameOrigin(a: String, b: String): Boolean {
    val ua = parseOrigin(a) ?: return false
    val ub = parseOrigin(b) ?: return false
    return sameOrigin(ua, ub)
}

fun serverCandidates(input: String): List<Url> {
    val trimmed = input.trim().trimEnd('/')
    if (trimmed.isEmpty() || trimmed.any { it.isWhitespace() }) return emptyList()
    if (trimmed.endsWith(':')) return emptyList()
    val raw = if ("://" in trimmed) {
        listOf(trimmed)
    } else {
        listOf("https://$trimmed", "http://$trimmed")
    }
    return raw.mapNotNull(::parseOrigin).distinctBy(::originKey)
}
