// SPDX-License-Identifier: GPL-3.0-only
import AppKit
import FlutterMacOS

/// What the player asks of macOS around the video: Now Playing and media keys
/// (`NowPlaying`) and Accessibility caption styling (`systemCaptionStyle`).
final class PlayerSystem: PlayerSystemApi {
  private let events: PlayerSystemEventsApi
  private lazy var media = NowPlaying { [weak self] command in self?.send(command) }

  init(messenger: FlutterBinaryMessenger) {
    events = PlayerSystemEventsApi(binaryMessenger: messenger)
  }

  func levels() throws -> LevelsMessage {
    LevelsMessage(brightness: 0.5, volume: 1.0)
  }

  func setVolume(level: Double) throws -> Double { min(max(level, 0), 1) }

  func setBrightness(brightness level: Double?) throws {}

  func hasPictureInPicture() throws -> Bool { false }

  func inPictureInPicture() throws -> Bool { false }

  func enterPictureInPicture() throws -> Bool { false }

  func setAutoPictureInPicture(enabled: Bool) throws {}

  func showMedia(info: MediaInfoMessage) throws { media.show(info) }

  func setMediaState(state: MediaStateMessage) throws { media.update(state) }

  func hideMedia() throws { media.hide() }

  /// The caption style in System Settings > Accessibility > Captions.
  func captionStyle() throws -> CaptionStyleMessage? { systemCaptionStyle() }

  func openCaptionSettings() throws {
    guard let url = URL(string: "x-apple.systempreferences:com.apple.Accessibility-Settings.extension?Captioning")
    else { return }
    NSWorkspace.shared.open(url)
  }

  private func send(_ command: MediaCommandMessage) {
    Task { @MainActor [events] in
      try? await events.mediaCommand(command: command)
    }
  }
}
