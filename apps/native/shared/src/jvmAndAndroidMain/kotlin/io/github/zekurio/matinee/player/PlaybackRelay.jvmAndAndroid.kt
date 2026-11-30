package io.github.zekurio.matinee.player

import io.github.zekurio.matinee.core.sameOrigin
import io.github.zekurio.matinee.platform.base64UrlNoPad
import io.github.zekurio.matinee.platform.secureRandomBytes
import io.ktor.http.Url
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URI
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

actual class PlaybackRelay actual constructor() {
    private data class RouteTarget(
        val upstream: URI,
        val originUrl: Url,
        val headers: Map<String, String>,
    )

    private val key = base64UrlNoPad(secureRandomBytes(24))
    private val nextId = AtomicInteger(1)
    private val targets = ConcurrentHashMap<String, RouteTarget>()
    private val executor = Executors.newCachedThreadPool { r ->
        Thread(r, "MatineePlaybackRelay").apply { isDaemon = true }
    }
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()

    @Volatile
    private var closed = false
    private var server: ServerSocket? = null
    private var port: Int = 0

    @Synchronized
    private fun ensureStarted(): Int {
        if (port != 0) return port
        val socket = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
        server = socket
        port = socket.localPort
        executor.execute { acceptLoop(socket) }
        return port
    }

    actual fun register(upstreamUrl: String, headers: Map<String, String>): String {
        val localPort = ensureStarted()
        val uri = URI(upstreamUrl)
        val origin = Url(upstreamUrl)
        val id = "m${nextId.getAndIncrement()}"
        targets[id] = RouteTarget(uri, origin, headers.toMap())
        val rawName = uri.path?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "stream"
        val safeName = rawName.replace(Regex("""[^A-Za-z0-9._-]"""), "_")
        return "http://127.0.0.1:$localPort/$key/$id/$safeName"
    }

    actual fun close() {
        closed = true
        runCatching { server?.close() }
        server = null
        targets.clear()
        executor.shutdownNow()
    }

    private fun acceptLoop(socket: ServerSocket) {
        while (!closed && !socket.isClosed) {
            val client = runCatching { socket.accept() }.getOrNull() ?: break
            executor.execute { handleClient(client) }
        }
    }

    private fun handleClient(socket: Socket) {
        socket.use { sock ->
            sock.soTimeout = 30_000
            val reader = BufferedReader(InputStreamReader(sock.getInputStream()))
            val requestLine = reader.readLine() ?: return
            val parts = requestLine.split(' ')
            if (parts.size < 2) {
                writeSimple(sock, 400, "Bad Request")
                return
            }
            val method = parts[0].uppercase()
            if (method != "GET" && method != "HEAD") {
                writeSimple(sock, 405, "Method Not Allowed")
                return
            }
            val reqPath = parts[1].substringBefore('?')
            val reqHeaders = LinkedHashMap<String, String>()
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                val colon = line.indexOf(':')
                if (colon > 0) {
                    reqHeaders[line.substring(0, colon).trim().lowercase()] =
                        line.substring(colon + 1).trim()
                }
            }

            val segments = reqPath.trimStart('/').split('/')
            if (segments.size < 3 || segments[0] != key) {
                writeSimple(sock, 403, "Forbidden")
                return
            }
            val id = segments[1]
            val target = targets[id]
            if (target == null) {
                writeSimple(sock, 404, "Not Found")
                return
            }

            val suffix = segments.drop(2).joinToString("/")
            val upstreamUri = if (segments.size == 3 && (suffix == "stream" || target.upstream.path.endsWith("/$suffix"))) {
                target.upstream
            } else {
                val resolved = target.upstream.resolve(suffix)
                val baseDir = target.upstream.resolve(".").path ?: "/"
                if (!resolved.path.startsWith(baseDir) || !sameOrigin(Url(resolved.toString()), target.originUrl)) {
                    writeSimple(sock, 403, "Forbidden")
                    return
                }
                resolved
            }

            val reqBuilder = Request.Builder()
                .url(upstreamUri.toString())
                .method(method, null)
                .header("Accept-Encoding", "identity")
            val targetUrl = Url(upstreamUri.toString())
            if (sameOrigin(targetUrl, target.originUrl)) {
                for ((k, v) in target.headers) {
                    reqBuilder.header(k, v)
                }
            }
            reqHeaders["range"]?.let { reqBuilder.header("Range", it) }
            reqHeaders["if-range"]?.let { reqBuilder.header("If-Range", it) }

            val response = try {
                http.newCall(reqBuilder.build()).execute()
            } catch (_: Throwable) {
                writeSimple(sock, 502, "Bad Gateway")
                return
            }

            response.use { res ->
                val out = sock.getOutputStream()
                val code = res.code
                val msg = res.message.ifEmpty { "OK" }
                val headerBlock = buildString {
                    append("HTTP/1.1 $code $msg\r\n")
                    append("Connection: close\r\n")
                    if (code in listOf(301, 302, 303, 307, 308)) {
                        val loc = res.header("Location")
                        if (!loc.isNullOrBlank()) {
                            val nextUri = runCatching { upstreamUri.resolve(loc) }.getOrNull()
                            if (nextUri != null && (nextUri.scheme == "http" || nextUri.scheme == "https") && nextUri.userInfo == null) {
                                val redirectId = "r${nextId.getAndIncrement()}"
                                val nextUrl = Url(nextUri.toString())
                                val forwardHeaders = if (sameOrigin(nextUrl, target.originUrl)) target.headers else emptyMap()
                                targets[redirectId] = RouteTarget(nextUri, nextUrl, forwardHeaders)
                                val name = nextUri.path?.substringAfterLast('/')?.takeIf { it.isNotBlank() } ?: "stream"
                                append("Location: http://127.0.0.1:$port/$key/$redirectId/$name\r\n")
                            }
                        }
                    }
                    for (name in listOf("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Content-Encoding")) {
                        res.header(name)?.let { append("$name: $it\r\n") }
                    }
                    append("\r\n")
                }
                out.write(headerBlock.encodeToByteArray())
                if (method != "HEAD") {
                    res.body?.byteStream()?.use { stream ->
                        val buffer = ByteArray(64 * 1024)
                        while (true) {
                            val read = stream.read(buffer)
                            if (read <= 0) break
                            out.write(buffer, 0, read)
                        }
                    }
                }
                out.flush()
            }
        }
    }

    private fun writeSimple(socket: Socket, code: Int, message: String) {
        runCatching {
            val out = socket.getOutputStream()
            out.write("HTTP/1.1 $code $message\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".encodeToByteArray())
            out.flush()
        }
    }
}
