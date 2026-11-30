package io.github.zekurio.matinee.ui.kit

import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel

actual fun encodeQrMatrix(data: String): QrMatrix? {
    if (data.isBlank()) return null
    return runCatching {
        val hints = mapOf(
            EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
            EncodeHintType.MARGIN to 0,
            EncodeHintType.CHARACTER_SET to "UTF-8",
        )
        val bitMatrix = QRCodeWriter().encode(data, BarcodeFormat.QR_CODE, 0, 0, hints)
        val size = bitMatrix.width
        val bits = BooleanArray(size * size)
        for (y in 0 until size) {
            for (x in 0 until size) {
                bits[y * size + x] = bitMatrix.get(x, y)
            }
        }
        QrMatrix(size, bits)
    }.getOrNull()
}
