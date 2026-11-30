package io.github.zekurio.matinee.ui.media

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow

private const val B83_CHARS =
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#\$%*+,-.:;=?@[]^_{|}~"

private fun decode83(str: String, from: Int, to: Int): Int {
    var value = 0
    for (i in from until to) {
        val idx = B83_CHARS.indexOf(str[i])
        if (idx < 0) return -1
        value = value * 83 + idx
    }
    return value
}

private fun srgbToLinear(value: Int): Double {
    val v = value / 255.0
    return if (v <= 0.04045) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
}

private fun linearToSrgb(value: Double): Int {
    val v = value.coerceIn(0.0, 1.0)
    val srgb = if (v <= 0.0031308) v * 12.92 else 1.055 * v.pow(1.0 / 2.4) - 0.055
    return (srgb * 255.0 + 0.5).toInt().coerceIn(0, 255)
}

private fun signPow(value: Double, exp: Double): Double =
    if (value < 0) -abs(value).pow(exp) else value.pow(exp)

class DecodedBlurHash(
    val width: Int,
    val height: Int,
    val pixels: IntArray,
)

fun decodeBlurHash(blurHash: String?, width: Int = 16, height: Int = 16): DecodedBlurHash? {
    if (blurHash == null || blurHash.length < 6 || width <= 0 || height <= 0) return null
    val sizeFlag = decode83(blurHash, 0, 1)
    if (sizeFlag < 0) return null
    val numY = (sizeFlag / 9) + 1
    val numX = (sizeFlag % 9) + 1
    if (blurHash.length != 4 + 2 * numX * numY) return null

    val quantisedMax = decode83(blurHash, 1, 2)
    if (quantisedMax < 0) return null
    val maxVal = (quantisedMax + 1) / 166.0

    val colors = Array(numX * numY) { DoubleArray(3) }
    val dc = decode83(blurHash, 2, 6)
    if (dc < 0) return null
    colors[0][0] = srgbToLinear(dc ushr 16)
    colors[0][1] = srgbToLinear((dc ushr 8) and 255)
    colors[0][2] = srgbToLinear(dc and 255)

    for (i in 1 until colors.size) {
        val v = decode83(blurHash, 4 + i * 2, 6 + i * 2)
        if (v < 0) return null
        val r = v / (19 * 19)
        val g = (v / 19) % 19
        val b = v % 19
        colors[i][0] = signPow((r - 9) / 9.0, 2.0) * maxVal
        colors[i][1] = signPow((g - 9) / 9.0, 2.0) * maxVal
        colors[i][2] = signPow((b - 9) / 9.0, 2.0) * maxVal
    }

    val cosX = Array(width) { x -> DoubleArray(numX) { i -> cos(PI * x * i / width) } }
    val cosY = Array(height) { y -> DoubleArray(numY) { j -> cos(PI * y * j / height) } }
    val pixels = IntArray(width * height)
    for (y in 0 until height) {
        for (x in 0 until width) {
            var r = 0.0
            var g = 0.0
            var b = 0.0
            for (j in 0 until numY) {
                val cy = cosY[y][j]
                for (i in 0 until numX) {
                    val basis = cosX[x][i] * cy
                    val c = colors[i + j * numX]
                    r += c[0] * basis
                    g += c[1] * basis
                    b += c[2] * basis
                }
            }
            val rgb = (0xFF shl 24) or (linearToSrgb(r) shl 16) or (linearToSrgb(g) shl 8) or linearToSrgb(b)
            pixels[y * width + x] = rgb
        }
    }
    return DecodedBlurHash(width, height, pixels)
}

@Composable
fun BlurHashPlaceholder(
    hash: String?,
    modifier: Modifier = Modifier,
) {
    val decoded = remember(hash) { decodeBlurHash(hash, width = 12, height = 12) }
    if (decoded != null) {
        Canvas(modifier = modifier) {
            val cellW = size.width / decoded.width
            val cellH = size.height / decoded.height
            for (y in 0 until decoded.height) {
                for (x in 0 until decoded.width) {
                    drawRect(
                        color = Color(decoded.pixels[y * decoded.width + x]),
                        topLeft = Offset(x * cellW, y * cellH),
                        size = Size(cellW + 0.75f, cellH + 0.75f),
                    )
                }
            }
        }
    }
}
