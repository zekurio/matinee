// SPDX-License-Identifier: GPL-3.0-only
import AVFoundation
import AppKit
import QuartzCore

/// The video's layer for one session, in a view beneath the Flutter view, at
/// the rectangle Dart's `VideoView` leaves transparent. Main thread only.
final class VideoHost {
  /// mpv's avfoundation output draws into it, found by its address as `wid`.
  let layer = AVSampleBufferDisplayLayer()
  private let container = NSView()
  private weak var flutterView: NSView?
  private var viewport: ViewportMessage?

  init(flutterView: NSView) {
    self.flutterView = flutterView
    container.wantsLayer = true
    container.layer?.backgroundColor = NSColor.black.cgColor
    container.isHidden = true
    layer.backgroundColor = NSColor.black.cgColor
    layer.videoGravity = .resizeAspect
    container.layer?.addSublayer(layer)
    if let parent = flutterView.superview {
      parent.addSubview(container, positioned: .below, relativeTo: flutterView)
    }
  }

  /// [bounds] is in physical pixels from the Flutter view's top left.
  func setViewport(_ bounds: ViewportMessage?) {
    guard viewport != bounds else { return }
    viewport = bounds
    guard let bounds, bounds.width > 0, bounds.height > 0,
      let flutterView, let parent = container.superview
    else {
      container.isHidden = true
      return
    }
    let scale = flutterView.window?.backingScaleFactor ?? NSScreen.main?.backingScaleFactor ?? 1.0
    let x = CGFloat(bounds.left) / scale
    let width = CGFloat(bounds.width) / scale
    let height = CGFloat(bounds.height) / scale
    // AppKit uses a bottom-left origin unless flipped; convert from top-left.
    let y = flutterView.isFlipped
      ? CGFloat(bounds.top) / scale
      : flutterView.bounds.height - (CGFloat(bounds.top) / scale) - height
    let rect = CGRect(x: x, y: y, width: width, height: height)
    // Without implicit animations, the picture follows the widget at once.
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    container.frame = flutterView.convert(rect, to: parent)
    layer.frame = container.bounds
    CATransaction.commit()
    container.isHidden = false
  }

  func setFit(_ fit: FitMessage) {
    layer.videoGravity =
      switch fit {
      case .contain: .resizeAspect
      case .cover: .resizeAspectFill
      case .fill: .resize
      }
    container.layer?.masksToBounds = fit == .cover
  }

  func close() {
    container.removeFromSuperview()
  }
}
