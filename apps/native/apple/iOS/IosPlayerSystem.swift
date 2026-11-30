// SPDX-License-Identifier: GPL-3.0-only
import AVFoundation
import MatineeApp
import MediaPlayer
import UIKit

final class IosPlayerSystemDelegate: NSObject, ApplePlayerSystemDelegate {
  let pipVideoOnly: Bool = true
  private let player: ApplePlayerHost
  private let window: () -> UIWindow?
  var onPipChanged: ((Bool) -> Void)?
  var onMediaCommand: ((MediaCommandKind, Int64?) -> Void)?

  private lazy var media = NowPlaying { [weak self] kind, positionMs in
    self?.send(kind, positionMs)
  }
  private var automatic = false
  private var brightness: (screen: UIScreen, original: CGFloat, level: CGFloat)?
  private var volumeView: MPVolumeView?
  private var observers: [NSObjectProtocol] = []

  init(player: ApplePlayerHost, window: @escaping () -> UIWindow?) {
    self.player = player
    self.window = window
    super.init()
    let center = NotificationCenter.default
    observers.append(
      center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) {
        [weak self] _ in
        guard let brightness = self?.brightness else { return }
        brightness.screen.brightness = brightness.original
      }
    )
    observers.append(
      center.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) {
        [weak self] _ in
        guard let self, let brightness = self.brightness else { return }
        self.brightness = (brightness.screen, brightness.screen.brightness, brightness.level)
        brightness.screen.brightness = brightness.level
      }
    )
  }

  deinit {
    for obs in observers { NotificationCenter.default.removeObserver(obs) }
  }

  private var screen: UIScreen? { window()?.windowScene?.screen }

  func levels() -> SystemLevels {
    SystemLevels(
      brightness: Double(screen?.brightness ?? 0.5),
      volume: KotlinDouble(double: Double(AVAudioSession.sharedInstance().outputVolume))
    )
  }

  func setVolume(level: Double) -> Double {
    let clamped = min(max(level, 0), 1)
    guard let slider = volumeSlider() else { return Double(AVAudioSession.sharedInstance().outputVolume) }
    slider.setValue(Float(clamped), animated: false)
    slider.sendActions(for: .valueChanged)
    slider.sendActions(for: .touchUpInside)
    return clamped
  }

  func setBrightness(brightness level: KotlinDouble?) {
    guard let level = level?.doubleValue else {
      if let brightness { brightness.screen.brightness = brightness.original }
      brightness = nil
      return
    }
    guard let screen else { return }
    if let brightness, brightness.screen !== screen {
      brightness.screen.brightness = brightness.original
      self.brightness = nil
    }
    let value = CGFloat(min(max(level, 0), 1))
    brightness = (screen, brightness?.original ?? screen.brightness, value)
    screen.brightness = value
  }

  func hasPictureInPicture() -> Bool { PictureInPicture.supported }

  func enterPictureInPicture() -> Bool { player.session?.pip?.start() ?? false }

  func setAutoPictureInPicture(enabled: Bool) {
    automatic = enabled
    player.session?.pip?.setAutomatic(enabled)
  }

  func showMedia(info: MediaControlInfo) { media.show(info) }
  func setMediaState(state: MediaControlState) { media.update(state) }
  func hideMedia() { media.hide() }
  func captionStyle() -> SystemCaptionStyle? { systemCaptionStyle() }

  func openCaptionSettings() {
    guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
    UIApplication.shared.open(url)
  }

  func sessionOpened(_ session: ApplePlayerHost.Session) {
    guard PictureInPicture.supported, let host = session.host, let engine = session.engine else { return }
    session.pip = PictureInPicture(
      layer: host.layer,
      source: session,
      automatic: automatic,
      changed: { [weak self] active in self?.onPipChanged?(active) },
      command: { [weak self] kind, pos in self?.send(kind, pos) },
      compositeSubtitles: { [weak engine] on in engine?.compositeSubtitles(on) }
    )
  }

  private func send(_ kind: MediaCommandKind, _ positionMs: Int64?) {
    if kind == .play { player.allowPlayInBackground() }
    onMediaCommand?(kind, positionMs)
  }

  private func volumeSlider() -> UISlider? {
    let view = volumeView ?? MPVolumeView(frame: CGRect(x: -1000, y: -1000, width: 1, height: 1))
    view.alpha = 0.01
    view.isUserInteractionEnabled = false
    if view.superview == nil { window()?.addSubview(view) }
    view.layoutIfNeeded()
    volumeView = view
    func find(_ view: UIView) -> UISlider? {
      if let slider = view as? UISlider { return slider }
      return view.subviews.lazy.compactMap(find).first
    }
    return find(view)
  }
}
