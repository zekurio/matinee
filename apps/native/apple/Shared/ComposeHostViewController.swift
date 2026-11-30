// SPDX-License-Identifier: GPL-3.0-only
import MatineeApp
import UIKit

/// Root view controller shared by Matinee-iOS and Matinee-tvOS.
/// Embeds the transparent Compose Multiplatform view controller above the
/// native AVSampleBufferDisplayLayer video container.
final class ComposeHostViewController: UIViewController {
  private var composeChild: UIViewController?
  var composeOverlayView: UIView? { composeChild?.view }
  var onTvPlayPause: (() -> Void)?
  var onTvMenuPressed: (() -> Bool)?
  var tvBackLeavesApp = true

  private var fullscreenOwner: Int32?

  func attachCompose(_ child: UIViewController) {
    composeChild = child
    addChild(child)
    child.view.backgroundColor = .clear
    child.view.isOpaque = false
    child.view.frame = view.bounds
    child.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(child.view)
    child.didMove(toParent: self)
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(red: 0x0E / 255.0, green: 0x0E / 255.0, blue: 0x10 / 255.0, alpha: 1)
    #if !os(tvOS)
      UIDevice.current.beginGeneratingDeviceOrientationNotifications()
    #endif
  }

  #if os(tvOS)
    override var canBecomeFirstResponder: Bool { true }

    override func viewDidAppear(_ animated: Bool) {
      super.viewDidAppear(animated)
      becomeFirstResponder()
    }

    override func viewWillDisappear(_ animated: Bool) {
      resignFirstResponder()
      super.viewWillDisappear(animated)
    }

    func setFullscreen(owner: Int32, enabled: Bool) {}

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
      if presses.contains(where: { $0.type == .playPause }) {
        onTvPlayPause?()
        return
      }
      if presses.contains(where: { $0.type == .menu }) && !tvBackLeavesApp {
        if onTvMenuPressed?() == true { return }
      }
      super.pressesBegan(presses, with: event)
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
      if presses.contains(where: { $0.type == .playPause }) { return }
      super.pressesEnded(presses, with: event)
    }

    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
      if presses.contains(where: { $0.type == .playPause }) { return }
      super.pressesCancelled(presses, with: event)
    }

    override func remoteControlReceived(with event: UIEvent?) {
      switch event?.subtype {
      case .remoteControlPlay, .remoteControlPause, .remoteControlTogglePlayPause:
        onTvPlayPause?()
      default:
        super.remoteControlReceived(with: event)
      }
    }
  #else
    var fullscreen: Bool { fullscreenOwner != nil }

    func setFullscreen(owner: Int32, enabled: Bool) {
      if enabled {
        fullscreenOwner = owner
      } else if fullscreenOwner == owner {
        fullscreenOwner = nil
      } else {
        return
      }
      setNeedsStatusBarAppearanceUpdate()
      setNeedsUpdateOfHomeIndicatorAutoHidden()
      updateOrientation()
    }

    override var prefersStatusBarHidden: Bool { fullscreen || super.prefersStatusBarHidden }

    override var prefersHomeIndicatorAutoHidden: Bool { fullscreen || super.prefersHomeIndicatorAutoHidden }

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
      fullscreen && traitCollection.userInterfaceIdiom == .phone ? .landscape : super.supportedInterfaceOrientations
    }

    private func updateOrientation() {
      setNeedsUpdateOfSupportedInterfaceOrientations()
      guard let scene = view.window?.windowScene else { return }
      scene.requestGeometryUpdate(.iOS(interfaceOrientations: requestedOrientations)) { _ in }
    }

    private var requestedOrientations: UIInterfaceOrientationMask {
      if fullscreen || traitCollection.userInterfaceIdiom != .phone { return supportedInterfaceOrientations }
      switch UIDevice.current.orientation {
      case .landscapeLeft: return .landscapeRight
      case .landscapeRight: return .landscapeLeft
      default: return .portrait
      }
    }
  #endif
}
