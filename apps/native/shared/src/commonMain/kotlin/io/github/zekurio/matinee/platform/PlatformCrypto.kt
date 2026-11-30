package io.github.zekurio.matinee.platform

expect fun sha256(bytes: ByteArray): ByteArray

expect fun secureRandomBytes(count: Int): ByteArray

expect fun currentTimeMillis(): Long

fun sha256Hex(text: String): String =
    sha256(text.encodeToByteArray()).joinToString("") { b ->
        val v = b.toInt() and 0xFF
        "${HEX_LOWER[v ushr 4]}${HEX_LOWER[v and 0x0F]}"
    }

fun base64UrlNoPad(bytes: ByteArray): String {
    val sb = StringBuilder(((bytes.size + 2) / 3) * 4)
    var i = 0
    while (i < bytes.size) {
        val b0 = bytes[i].toInt() and 0xFF
        val has1 = i + 1 < bytes.size
        val has2 = i + 2 < bytes.size
        val b1 = if (has1) bytes[i + 1].toInt() and 0xFF else 0
        val b2 = if (has2) bytes[i + 2].toInt() and 0xFF else 0
        sb.append(B64_URL[b0 ushr 2])
        sb.append(B64_URL[((b0 and 0x03) shl 4) or (b1 ushr 4)])
        if (has1) sb.append(B64_URL[((b1 and 0x0F) shl 2) or (b2 ushr 6)])
        if (has2) sb.append(B64_URL[b2 and 0x3F])
        i += 3
    }
    return sb.toString()
}

fun sha256Base64Url(text: String): String = base64UrlNoPad(sha256(text.encodeToByteArray()))

fun uuidV4(): String {
    val b = secureRandomBytes(16)
    b[6] = ((b[6].toInt() and 0x0F) or 0x40).toByte()
    b[8] = ((b[8].toInt() and 0x3F) or 0x80).toByte()
    val hex = b.joinToString("") { byte ->
        val v = byte.toInt() and 0xFF
        "${HEX_LOWER[v ushr 4]}${HEX_LOWER[v and 0x0F]}"
    }
    return "${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-${hex.substring(16, 20)}-${hex.substring(20, 32)}"
}

private const val HEX_LOWER = "0123456789abcdef"
private const val B64_URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
