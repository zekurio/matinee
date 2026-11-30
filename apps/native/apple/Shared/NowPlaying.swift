// SPDX-License-Identifier: GPL-3.0-only
import Foundation
import ImageIO
import MatineeApp
import MediaPlayer
import UIKit

final class NowPlaying {
  private let send: (MediaCommandKind, Int64?) -> Void
  private let center = MPRemoteCommandCenter.shared()
  private var targets: [(MPRemoteCommand, Any)] = []
  private var info: MediaControlInfo?
  private var state: MediaControlState?
  private var artwork: MPMediaItemArtwork?
  private var artworkTask: Task<Void, Never>?

  init(send: @escaping (MediaCommandKind, Int64?) -> Void) {
    self.send = send
  }

  func show(_ info: MediaControlInfo) {
    if targets.isEmpty { install() }
    if info.artworkUrl != self.info?.artworkUrl { loadArtwork(info) }
    self.info = info
    center.skipBackwardCommand.isEnabled = info.backMs != nil
    center.skipForwardCommand.isEnabled = info.aheadMs != nil
    if let back = info.backMs?.int64Value {
      center.skipBackwardCommand.preferredIntervals = [NSNumber(value: Double(back) / 1000)]
    }
    if let ahead = info.aheadMs?.int64Value {
      center.skipForwardCommand.preferredIntervals = [NSNumber(value: Double(ahead) / 1000)]
    }
    publish()
  }

  func update(_ state: MediaControlState) {
    self.state = state
    publish()
  }

  func hide() {
    for (command, target) in targets {
      command.removeTarget(target)
      command.isEnabled = false
    }
    targets.removeAll()
    artworkTask?.cancel()
    artworkTask = nil
    artwork = nil
    info = nil
    state = nil
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
  }

  private func install() {
    add(center.playCommand) { _ in (.play, nil) }
    add(center.pauseCommand) { _ in (.pause, nil) }
    add(center.togglePlayPauseCommand) { [weak self] _ in
      (self?.state?.playing == true ? .pause : .play, nil)
    }
    add(center.skipBackwardCommand) { _ in (.back, nil) }
    add(center.skipForwardCommand) { _ in (.ahead, nil) }
    add(center.changePlaybackPositionCommand) { event in
      guard let event = event as? MPChangePlaybackPositionCommandEvent, event.positionTime.isFinite else { return nil }
      return (.seekTo, Int64(max(event.positionTime, 0) * 1000))
    }
  }

  private func add(
    _ command: MPRemoteCommand,
    _ builder: @escaping (MPRemoteCommandEvent) -> (MediaCommandKind, Int64?)?
  ) {
    command.isEnabled = true
    let target = command.addTarget { [weak self] event in
      DispatchQueue.main.async {
        guard let self, self.info != nil, let next = builder(event) else { return }
        self.send(next.0, next.1)
      }
      return .success
    }
    targets.append((command, target))
  }

  private func publish() {
    guard let info else { return }
    let rate = state?.rate ?? 1
    var now: [String: Any] = [
      MPMediaItemPropertyTitle: info.title,
      MPNowPlayingInfoPropertyElapsedPlaybackTime: Double(state?.positionMs ?? 0) / 1000,
      MPNowPlayingInfoPropertyPlaybackRate: state?.playing == true && state?.phase == .ready ? rate : 0,
      MPNowPlayingInfoPropertyDefaultPlaybackRate: rate,
      MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.video.rawValue,
    ]
    if let duration = state?.durationMs?.int64Value {
      now[MPMediaItemPropertyPlaybackDuration] = Double(duration) / 1000
    }
    now[MPMediaItemPropertyArtist] = info.subtitle
    now[MPMediaItemPropertyArtwork] = artwork
    MPNowPlayingInfoCenter.default().nowPlayingInfo = now
  }

  private func loadArtwork(_ info: MediaControlInfo) {
    artworkTask?.cancel()
    artwork = nil
    guard let address = info.artworkUrl, let url = URL(string: address) else { return }
    var request = URLRequest(url: url)
    for (name, value) in info.headers { request.setValue(value, forHTTPHeaderField: name) }
    artworkTask = Task { @MainActor [weak self] in
      guard let fetched = try? await URLSession.shared.data(for: request) else { return }
      let (data, response) = fetched
      guard !Task.isCancelled, let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode),
        let image = thumbnail(data)
      else { return }
      self?.artwork = artworkOf(image)
      self?.publish()
    }
  }
}

private func thumbnail(_ data: Data) -> UIImage? {
  guard let source = CGImageSourceCreateWithData(data as CFData, nil),
    let image = CGImageSourceCreateThumbnailAtIndex(
      source, 0,
      [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceThumbnailMaxPixelSize: 600,
        kCGImageSourceCreateThumbnailWithTransform: true,
      ] as CFDictionary)
  else { return nil }
  return UIImage(cgImage: image)
}

private func artworkOf(_ image: UIImage) -> MPMediaItemArtwork {
  MPMediaItemArtwork(boundsSize: image.size) { _ in image }
}
