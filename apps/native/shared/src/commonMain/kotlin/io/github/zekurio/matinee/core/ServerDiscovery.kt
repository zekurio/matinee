package io.github.zekurio.matinee.core

import io.github.zekurio.matinee.api.apiJson
import io.github.zekurio.matinee.api.readInt
import io.github.zekurio.matinee.api.readString
import io.github.zekurio.matinee.platform.LanDiscoveryPlatform
import io.github.zekurio.matinee.platform.LocalNetworkAccess
import io.ktor.http.URLProtocol
import io.ktor.http.Url
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.serialization.json.JsonObject

const val DISCOVERY_PORT: Int = 8421
const val DISCOVERY_MAX_BYTES: Int = 512
const val DISCOVERY_TIMEOUT_MS: Long = 3000L

val DISCOVERY_PROBE_PAYLOAD: ByteArray = "Matinee discovery v1".padEnd(DISCOVERY_MAX_BYTES, ' ').encodeToByteArray()

data class DiscoveredServer(
    val name: String,
    val url: String,
) {
    val display: String get() = displayOf(url)
    val hostOnly: String get() = display.substringAfter("://")
}

fun readDiscoveryReply(bytes: ByteArray): DiscoveredServer? {
    if (bytes.isEmpty() || bytes.size > DISCOVERY_MAX_BYTES) return null
    val text = runCatching { bytes.decodeToString(throwOnInvalidSequence = true) }.getOrNull() ?: return null
    val obj = runCatching { apiJson.parseToJsonElement(text) }.getOrNull() as? JsonObject ?: return null
    val version = runCatching { readInt(obj["version"]) }.getOrNull() ?: return null
    if (version != 1) return null
    val name = runCatching { readString(obj["name"]) }.getOrNull()?.trim() ?: return null
    if (name.isEmpty() || name.length > 64) return null
    val rawUrl = runCatching { readString(obj["url"]) }.getOrNull()?.trim() ?: return null
    if (rawUrl.isEmpty() || rawUrl.length > 400) return null
    val parsed = runCatching { Url(rawUrl) }.getOrNull() ?: return null
    if (parsed.protocol != URLProtocol.HTTP && parsed.protocol != URLProtocol.HTTPS) return null
    if (parsed.host.isEmpty() || parsed.user != null || parsed.password != null) return null
    val normalized = originKey(parsed)
    return DiscoveredServer(name = name, url = normalized)
}

fun discoverNearbyServers(
    discovery: LanDiscoveryPlatform,
    localNetwork: LocalNetworkAccess,
    scans: Int = 3,
): Flow<List<DiscoveredServer>> = flow {
    val found = LinkedHashMap<String, DiscoveredServer>()
    val targets = (localNetwork.broadcastAddresses() + "255.255.255.255").distinct()
    repeat(scans) {
        discovery.probe(targets, DISCOVERY_PORT, DISCOVERY_PROBE_PAYLOAD, DISCOVERY_TIMEOUT_MS)
            .collect { packet ->
                val server = readDiscoveryReply(packet) ?: return@collect
                if (found.put(server.url, server) == null) {
                    emit(found.values.toList())
                }
            }
    }
    emit(found.values.toList())
}
