// SPDX-License-Identifier: GPL-3.0-only
import AVFoundation
import AVKit
import MatineeApp
import UIKit

/// Hosts the AVSampleBufferDisplayLayer beneath the transparent Compose view.
final class VideoHost {
  let layer = AVSampleBufferDisplayLayer()
  private let container = UIView()
  private weak var overlayView: UIView?
  private var viewport: VideoViewport?

  init(overlayView: UIView) {
    self.overlayView = overlayView
    container.backgroundColor = .black
    container.isUserInteractionEnabled = false
    container.accessibilityElementsHidden = true
    container.isHidden = true
    layer.backgroundColor = UIColor.black.cgColor
    layer.videoGravity = .resizeAspect
    container.layer.addSublayer(layer)
    if let parent = overlayView.superview {
      parent.insertSubview(container, belowSubview: overlayView)
    } else {
      overlayView.window?.insertSubview(container, at: 0)
    }
  }

  func setViewport(_ bounds: VideoViewport?) {
    guard viewport != bounds else { return }
    viewport = bounds
    guard let bounds, bounds.width > 0, bounds.height > 0, let overlayView, let parent = container.superview else {
      container.isHidden = true
      return
    }
    let scale = overlayView.traitCollection.displayScale
    let rect = CGRect(
      x: CGFloat(bounds.left) / scale,
      y: CGFloat(bounds.top) / scale,
      width: CGFloat(bounds.width) / scale,
      height: CGFloat(bounds.height) / scale
    )
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    container.frame = overlayView.convert(rect, to: parent)
    layer.frame = container.bounds
    CATransaction.commit()
    container.isHidden = false
  }

  func setFit(_ fit: VideoFit) {
    layer.videoGravity =
      switch fit {
      case .contain: .resizeAspect
      case .cover: .resizeAspectFill
      case .fill: .resize
      default: .resizeAspect
      }
    container.clipsToBounds = fit == .cover
  }

  func close() {
    container.removeFromSuperview()
  }
}

protocol PictureInPictureSource: AnyObject {
  var pipPositionSeconds: Double { get }
  var pipDurationSeconds: Double { get }
  var pipPlaying: Bool { get }
}

#if os(tvOS)
  final class PictureInPicture {
    let active = false
    let starting = false
    func invalidate() {}
    func close() {}
  }
#else
  final class PictureInPicture {
    private static let liveRange = CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)

    private let layer: AVSampleBufferDisplayLayer
    private let controller: AVPictureInPictureController
    private let helper: PictureInPictureHelper
    private weak var source: PictureInPictureSource?
    private let changed: (Bool) -> Void
    private let command: (MediaCommandKind, Int64?) -> Void
    private let compositeSubtitles: (Bool) -> Void
    private(set) var active = false
    private(set) var starting = false
    private var timer: Timer?
    private var rangeStart: CMTime?
    private var rangeDuration = 0.0
    private var rangePosition = 0.0

    init(
      layer: AVSampleBufferDisplayLayer,
      source: PictureInPictureSource,
      automatic: Bool,
      changed: @escaping (Bool) -> Void,
      command: @escaping (MediaCommandKind, Int64?) -> Void,
      compositeSubtitles: @escaping (Bool) -> Void
    ) {
      self.layer = layer
      self.source = source
      self.changed = changed
      self.command = command
      self.compositeSubtitles = compositeSubtitles
      helper = PictureInPictureHelper()
      controller = AVPictureInPictureController(
        contentSource: .init(sampleBufferDisplayLayer: layer, playbackDelegate: helper)
      )
      helper.owner = self
      controller.delegate = helper
      controller.canStartPictureInPictureAutomaticallyFromInline = automatic
    }

    static var supported: Bool { AVPictureInPictureController.isPictureInPictureSupported() }

    func setAutomatic(_ enabled: Bool) {
      controller.canStartPictureInPictureAutomaticallyFromInline = enabled
    }

    func start() -> Bool {
      let frame: Bool
      if #available(iOS 17.4, *) { frame = layer.isReadyForDisplay } else { frame = true }
      guard controller.isPictureInPicturePossible, layer.controlTimebase != nil, frame else { return false }
      controller.startPictureInPicture()
      return true
    }

    func invalidate() {
      if active { controller.invalidatePlaybackState() }
    }

    func close() {
      helper.owner = nil
      controller.delegate = nil
      controller.canStartPictureInPictureAutomaticallyFromInline = false
      if active || starting { controller.stopPictureInPicture() }
      stopTracking()
      if active { changed(false) }
      active = false
      starting = false
    }

    fileprivate func willStart() {
      starting = true
      compositeSubtitles(true)
      startTracking()
    }

    fileprivate func didStart() {
      starting = false
      active = true
      changed(true)
    }

    fileprivate func failedToStart() {
      starting = false
      stopTracking()
      compositeSubtitles(false)
    }

    fileprivate func didStop() {
      starting = false
      stopTracking()
      compositeSubtitles(false)
      guard active else { return }
      active = false
      changed(false)
    }

    fileprivate func setPlaying(_ playing: Bool) {
      command(playing ? .play : .pause, nil)
    }

    fileprivate func skip(_ seconds: Double) {
      guard let source else { return }
      let target = min(max(source.pipPositionSeconds + seconds, 0), source.pipDurationSeconds)
      command(.seekTo, Int64(target * 1000))
    }

    fileprivate var paused: Bool { !(source?.pipPlaying ?? false) }

    fileprivate func playbackRange() -> CMTimeRange {
      guard let timebase = layer.controlTimebase, let source, source.pipDurationSeconds > 0 else {
        rangeStart = nil
        return Self.liveRange
      }
      let duration = source.pipDurationSeconds
      let position = min(max(source.pipPositionSeconds, 0), duration)
      let start = CMTimeSubtract(
        CMTimebaseGetTime(timebase), CMTime(seconds: position, preferredTimescale: 1_000_000_000)
      )
      rangeStart = start
      rangeDuration = duration
      rangePosition = position
      return CMTimeRange(start: start, duration: CMTime(seconds: duration, preferredTimescale: 1_000_000_000))
    }

    private func startTracking() {
      timer?.invalidate()
      let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in self?.checkRange() }
      RunLoop.main.add(timer, forMode: .common)
      self.timer = timer
    }

    private func stopTracking() {
      timer?.invalidate()
      timer = nil
      rangeStart = nil
    }

    private func checkRange() {
      guard let source, let timebase = layer.controlTimebase else { return }
      guard let start = rangeStart else {
        if source.pipDurationSeconds > 0 { controller.invalidatePlaybackState() }
        return
      }
      let duration = source.pipDurationSeconds
      guard duration == rangeDuration else { return controller.invalidatePlaybackState() }
      let shown = source.pipPlaying ? CMTimeGetSeconds(CMTimeSubtract(CMTimebaseGetTime(timebase), start)) : rangePosition
      if abs(shown - min(max(source.pipPositionSeconds, 0), duration)) > 0.25 {
        controller.invalidatePlaybackState()
      }
    }
  }

  private final class PictureInPictureHelper: NSObject, AVPictureInPictureControllerDelegate,
    AVPictureInPictureSampleBufferPlaybackDelegate
  {
    weak var owner: PictureInPicture?

    func pictureInPictureControllerWillStartPictureInPicture(_ controller: AVPictureInPictureController) {
      owner?.willStart()
    }

    func pictureInPictureControllerDidStartPictureInPicture(_ controller: AVPictureInPictureController) {
      owner?.didStart()
    }

    func pictureInPictureController(
      _ controller: AVPictureInPictureController, failedToStartPictureInPictureWithError error: Error
    ) {
      owner?.failedToStart()
    }

    func pictureInPictureControllerDidStopPictureInPicture(_ controller: AVPictureInPictureController) {
      owner?.didStop()
    }

    func pictureInPictureController(
      _ controller: AVPictureInPictureController,
      restoreUserInterfaceForPictureInPictureStopWithCompletionHandler completionHandler: @escaping (Bool) -> Void
    ) {
      completionHandler(owner != nil)
    }

    func pictureInPictureController(_ controller: AVPictureInPictureController, setPlaying playing: Bool) {
      owner?.setPlaying(playing)
    }

    func pictureInPictureControllerTimeRangeForPlayback(_ controller: AVPictureInPictureController) -> CMTimeRange {
      owner?.playbackRange() ?? CMTimeRange(start: .negativeInfinity, duration: .positiveInfinity)
    }

    func pictureInPictureControllerIsPlaybackPaused(_ controller: AVPictureInPictureController) -> Bool {
      owner?.paused ?? true
    }

    func pictureInPictureController(
      _ controller: AVPictureInPictureController, didTransitionToRenderSize newRenderSize: CMVideoDimensions
    ) {}

    func pictureInPictureController(
      _ controller: AVPictureInPictureController, skipByInterval skipInterval: CMTime,
      completion completionHandler: @escaping () -> Void
    ) {
      owner?.skip(CMTimeGetSeconds(skipInterval))
      completionHandler()
    }
  }
#endif
