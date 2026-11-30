// SPDX-License-Identifier: GPL-3.0-only
import AVFoundation
import AudioToolbox
import MatineeApp
import UIKit
import VideoToolbox

enum Capabilities {
  static let codecs: CodecCapabilities = {
    let widest = FrameSize(width: 3840, height: 2160)
    let tallest = FrameSize(width: 2160, height: 3840)
    let candidates: [(String, CMVideoCodecType)] = [
      ("h264", kCMVideoCodecType_H264),
      ("hevc", kCMVideoCodecType_HEVC),
      ("av1", kCMVideoCodecType_AV1),
    ]
    let video = candidates.filter { decodes($0.1) }.map {
      VideoDecoderCapability(codec: $0.0, widest: widest, tallest: tallest, tenBit: $0.0 != "h264")
    }
    var size: UInt32 = 0
    var formats: [AudioFormatID] = []
    if AudioFormatGetPropertyInfo(kAudioFormatProperty_DecodeFormatIDs, 0, nil, &size) == noErr {
      formats = Array(repeating: 0, count: Int(size) / MemoryLayout<AudioFormatID>.size)
      let status = formats.withUnsafeMutableBytes {
        AudioFormatGetProperty(kAudioFormatProperty_DecodeFormatIDs, 0, nil, &size, $0.baseAddress!)
      }
      if status != noErr { formats = [] }
    }
    let audio: [(String, AudioFormatID)] = [
      ("aac", kAudioFormatMPEG4AAC),
      ("mp3", kAudioFormatMPEGLayer3),
      ("ac3", kAudioFormatAC3),
      ("eac3", kAudioFormatEnhancedAC3),
      ("flac", kAudioFormatFLAC),
      ("alac", kAudioFormatAppleLossless),
      ("opus", kAudioFormatOpus),
    ]
    return CodecCapabilities(
      video: video,
      audio: audio.filter { formats.contains($0.1) }.map(\.0),
      dolbyVision: AVPlayer.availableHDRModes.contains(.dolbyVision),
      passthroughAudio: []
    )
  }()

  private static func decodes(_ codec: CMVideoCodecType) -> Bool {
    #if targetEnvironment(simulator)
      return codec == kCMVideoCodecType_H264 || codec == kCMVideoCodecType_HEVC
    #else
      return VTIsHardwareDecodeSupported(codec)
    #endif
  }

  static func deviceDiagnostics() -> DeviceDiagnostics {
    let info = Bundle.main.infoDictionary
    #if DEBUG
      let buildType = "debug"
    #else
      let buildType = "release"
    #endif
    #if arch(arm64)
      let abi = "arm64"
    #else
      let abi = "x86_64"
    #endif
    return DeviceDiagnostics(
      appBuild: Int32(info?["CFBundleVersion"] as? String ?? "") ?? 0,
      buildType: buildType,
      release: UIDevice.current.systemVersion,
      sdk: Int32(ProcessInfo.processInfo.operatingSystemVersion.majorVersion),
      manufacturer: "Apple",
      model: AppleDeviceInfo.hardwareModel(),
      abi: abi,
      tv: UIDevice.current.userInterfaceIdiom == .tv,
      media3: "",
      ffmpeg: false
    )
  }
}
