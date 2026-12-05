package dev.matinee.core

import android.content.Context
import android.net.wifi.WifiManager
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.toList
import kotlinx.serialization.Serializable
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.IOException
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException

/*
 * LAN discovery, as packages/contracts/src/discovery.ts defines it: an IPv4
 * UDP broadcast of a fixed probe, which a server with discovery on answers
 * with its name and PUBLIC_URL. It's separate from the HTTP contract and its
 * version, and finds only servers on this network's broadcast domain.
 */

const val DISCOVERY_PORT = 8421
const val DISCOVERY_MAX_BYTES = 512

/** Padded so a reply is never larger than the probe, even with a long URL. */
val DISCOVERY_PROBE: String = "Matinee discovery v1".padEnd(DISCOVERY_MAX_BYTES, ' ')

/** A server that answered the probe. [url] is its PUBLIC_URL, the address to sign in to. */
@Serializable
data class DiscoveredServer(val version: Int, val name: String, val url: String)

object Discovery {
    /** How often the probe goes out again while listening, since UDP drops packets without a word. */
    private const val RESEND_MS = 700L
    private const val PROBES = 3

    /**
     * The servers that answer within [timeoutMs], each once, as they answer.
     * Collect it from any dispatcher; it works on [Dispatchers.IO] and stops
     * at the timeout or as soon as the collector is cancelled.
     */
    fun scan(timeoutMs: Long = 2_000): Flow<DiscoveredServer> = flow {
        val lock = runCatching {
            val wifi = AppText.appContext?.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            wifi?.createMulticastLock("matinee.discovery")?.apply {
                setReferenceCounted(false)
                acquire()
            }
        }.getOrNull()
        try {
            DatagramSocket().use { socket ->
                socket.broadcast = true
                val probe = DISCOVERY_PROBE.toByteArray(Charsets.US_ASCII)
                val buffer = ByteArray(DISCOVERY_MAX_BYTES + 1)
                val seen = HashSet<String>()
                val deadline = System.currentTimeMillis() + timeoutMs
                var nextProbe = 0L
                var sent = 0
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val now = System.currentTimeMillis()
                    if (now >= deadline) break
                    if (sent < PROBES && now >= nextProbe) {
                        for (target in broadcastAddresses()) {
                            // One interface that can't send (no route, gone down) shouldn't stop the rest.
                            runCatching { socket.send(DatagramPacket(probe, probe.size, target, DISCOVERY_PORT)) }
                        }
                        sent++
                        nextProbe = now + RESEND_MS
                    }
                    // Short waits, so cancellation and the next probe are never far off.
                    socket.soTimeout = minOf(200L, deadline - now).toInt().coerceAtLeast(1)
                    val packet = DatagramPacket(buffer, buffer.size)
                    try {
                        socket.receive(packet)
                    } catch (_: SocketTimeoutException) {
                        continue
                    } catch (_: IOException) {
                        break
                    }
                    if (packet.length > DISCOVERY_MAX_BYTES) continue
                    val reply = parse(String(buffer, 0, packet.length, Charsets.UTF_8)) ?: continue
                    if (seen.add(reply.url)) emit(reply)
                }
            }
        } finally {
            runCatching { if (lock?.isHeld == true) lock.release() }
        }
    }.flowOn(Dispatchers.IO)

    /** Every server that answers within [timeoutMs]. */
    suspend fun find(timeoutMs: Long = 2_000): List<DiscoveredServer> = scan(timeoutMs).toList()

    /** The limited broadcast, plus each IPv4 interface's own, since some networks drop the former. */
    private fun broadcastAddresses(): Set<InetAddress> {
        val found = linkedSetOf<InetAddress>(Inet4Address.getByName("255.255.255.255"))
        runCatching {
            for (network in NetworkInterface.getNetworkInterfaces()) {
                if (!network.isUp || network.isLoopback) continue
                network.interfaceAddresses.mapNotNullTo(found) { address -> address.broadcast?.takeIf { it is Inet4Address } }
            }
        }
        return found
    }

    /** A reply the contract's `DiscoveryReply` accepts, trimmed; anything else is someone else's packet. */
    internal fun parse(text: String): DiscoveredServer? {
        val reply = runCatching { Server.json.decodeFromString<DiscoveredServer>(text) }.getOrNull() ?: return null
        val name = reply.name.trim()
        if (reply.version != 1 || name.isEmpty() || name.length > 64 || reply.url.length > 400) return null
        val url = reply.url.toHttpUrlOrNull() ?: return null
        if (url.username.isNotEmpty() || url.password.isNotEmpty()) return null
        return reply.copy(name = name)
    }
}
