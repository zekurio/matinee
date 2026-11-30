package io.github.zekurio.matinee.ui.kit

import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.cinterop.addressOf
import kotlinx.cinterop.get
import kotlinx.cinterop.useContents
import kotlinx.cinterop.usePinned
import platform.CoreFoundation.CFDataGetBytePtr
import platform.CoreFoundation.CFRelease
import platform.CoreGraphics.CGDataProviderCopyData
import platform.CoreGraphics.CGImageGetBytesPerRow
import platform.CoreGraphics.CGImageGetDataProvider
import platform.CoreGraphics.CGImageGetHeight
import platform.CoreGraphics.CGImageGetWidth
import platform.CoreGraphics.CGRectMake
import platform.CoreImage.CIContext
import platform.CoreImage.CIFilter
import platform.CoreImage.createCGImage
import platform.CoreImage.filterWithName
import platform.Foundation.NSData
import platform.Foundation.create
import platform.Foundation.setValue

@OptIn(ExperimentalForeignApi::class)
actual fun encodeQrMatrix(data: String): QrMatrix? {
    if (data.isBlank()) return null
    val bytes = data.encodeToByteArray()
    val nsData = bytes.usePinned { pinned ->
        NSData.create(bytes = pinned.addressOf(0), length = bytes.size.toULong())
    }
    val filter = CIFilter.filterWithName("CIQRCodeGenerator") ?: return null
    filter.setValue(nsData, forKey = "inputMessage")
    filter.setValue("M", forKey = "inputCorrectionLevel")
    val output = filter.outputImage ?: return null
    val extent = output.extent
    val w = extent.useContents { size.width.toInt() }
    val h = extent.useContents { size.height.toInt() }
    if (w <= 0 || h <= 0 || w != h) return null
    val ctx = CIContext.context()
    val cgImage = ctx.createCGImage(output, fromRect = CGRectMake(0.0, 0.0, w.toDouble(), h.toDouble())) ?: return null
    try {
        val width = CGImageGetWidth(cgImage).toInt()
        val height = CGImageGetHeight(cgImage).toInt()
        val bpr = CGImageGetBytesPerRow(cgImage).toInt()
        val provider = CGImageGetDataProvider(cgImage) ?: return null
        val cfData = CGDataProviderCopyData(provider) ?: return null
        try {
            val ptr = CFDataGetBytePtr(cfData) ?: return null
            val bpp = (bpr / width).coerceAtLeast(1)
            val bits = BooleanArray(width * height)
            for (y in 0 until height) {
                for (x in 0 until width) {
                    val lum = ptr[y * bpr + x * bpp].toInt() and 0xFF
                    bits[y * width + x] = lum < 128
                }
            }
            return QrMatrix(width, bits)
        } finally {
            CFRelease(cfData)
        }
    } finally {
        CFRelease(cgImage)
    }
}
