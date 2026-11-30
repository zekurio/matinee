// SPDX-License-Identifier: GPL-3.0-only
import Foundation
import MatineeApp
import Network
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  private let relay = ApplePlaybackRelay()
  private let pathMonitor = NWPathMonitor()
  private var platformServices: ApplePlatformServices?
  private var appleHandle: MatineeAppleHandle?
  private var tvPlayerSystem: TvPlayerSystemDelegate?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    relay.install()

    let root = ComposeHostViewController()
    let playerHost = ApplePlayerHost(hostController: { [weak root] in root })
    let playerSystem = TvPlayerSystemDelegate(player: playerHost)
    let systemDelegate = TvSystemDelegate(onBackLeavesChanged: { [weak root] leaves in
      root?.tvBackLeavesApp = leaves
    })
    let downloadsDelegate = TvNoopDownloadsDelegate()
    let secrets = AppleKeychainStore()

    let services = ApplePlatformServices(
      device: AppleDeviceInfo.facts(),
      secretDelegate: secrets,
      systemDelegate: systemDelegate,
      playerDelegate: playerHost,
      playerSystemDelegate: playerSystem,
      downloadsDelegate: downloadsDelegate
    )
    platformServices = services
    tvPlayerSystem = playerSystem

    playerSystem.onMediaCommand = { [weak services] kind, positionMs in
      services?.emitMediaCommand(kind: kind, positionMs: positionMs.map(KotlinLong.init(value:)))
    }

    pathMonitor.pathUpdateHandler = { [weak services] path in
      DispatchQueue.main.async {
        services?.setOnline(online: path.status == .satisfied)
      }
    }
    pathMonitor.start(queue: DispatchQueue(label: "io.github.zekurio.matinee.network"))

    let handle = MatineeAppleEntryKt.createMatineeAppleHost(platform: services, onExitApp: {})
    appleHandle = handle
    root.onTvPlayPause = { [weak playerSystem] in playerSystem?.playPausePressed() }
    root.onTvMenuPressed = { [weak handle] in handle?.handleBack() ?? false }
    root.attachCompose(handle.viewController)

    let window = UIWindow(frame: UIScreen.main.bounds)
    window.backgroundColor = UIColor(red: 0x0E / 255.0, green: 0x0E / 255.0, blue: 0x10 / 255.0, alpha: 1)
    window.rootViewController = root
    window.makeKeyAndVisible()
    self.window = window

    return true
  }

  func applicationWillEnterForeground(_ application: UIApplication) {
    platformServices?.setForeground(active: true)
  }

  func applicationDidEnterBackground(_ application: UIApplication) {
    platformServices?.setForeground(active: false)
  }
}

private final class TvPlayerSystemDelegate: NSObject, ApplePlayerSystemDelegate {
  let pipVideoOnly: Bool = false
  private let player: ApplePlayerHost
  var onMediaCommand: ((MediaCommandKind, Int64?) -> Void)?
  private lazy var media = NowPlaying { [weak self] kind, positionMs in
    self?.send(kind, positionMs)
  }
  private var toggled: TimeInterval = 0

  init(player: ApplePlayerHost) {
    self.player = player
  }

  func levels() -> SystemLevels { SystemLevels(brightness: 1.0, volume: nil) }
  func setVolume(level: Double) -> Double { level }
  func setBrightness(brightness: KotlinDouble?) {}
  func hasPictureInPicture() -> Bool { false }
  func enterPictureInPicture() -> Bool { false }
  func setAutoPictureInPicture(enabled: Bool) {}
  func showMedia(info: MediaControlInfo) { media.show(info) }
  func setMediaState(state: MediaControlState) { media.update(state) }
  func hideMedia() { media.hide() }
  func captionStyle() -> SystemCaptionStyle? { systemCaptionStyle() }
  func openCaptionSettings() {}

  func playPausePressed() {
    guard let session = player.session else { return }
    send(session.wantsPlay ? .pause : .play, nil)
  }

  private func send(_ kind: MediaCommandKind, _ positionMs: Int64?) {
    if kind == .play || kind == .pause {
      let now = ProcessInfo.processInfo.systemUptime
      if now - toggled < 0.5 { return }
      toggled = now
    }
    if kind == .play { player.allowPlayInBackground() }
    onMediaCommand?(kind, positionMs)
  }
}

private final class TvNoopDownloadsDelegate: NSObject, AppleDownloadsDelegate {
  let supported: Bool = false
  func folder() -> String { "" }
  func initialEntries() -> [NativeDownloadEntry] { [] }
  func enqueue(request: NativeDownloadRequest) {}
  func pause(id: String) {}
  func resume(id: String) {}
  func remove(id: String) {}
  func forgetServer(server: String) {}
  func setUnmeteredOnly(on: Bool) {}
  func setCredentials(server: String, token: String?, userAgent: String) {}
  func restore() {}
  func freeBytes() -> Int64 { 0 }
  func askToNotify(onResult: @escaping (KotlinBoolean) -> Void) { onResult(KotlinBoolean(bool: false)) }
}

private final class TvSystemDelegate: NSObject, AppleSystemDelegate {
  private let onBackLeavesChanged: (Bool) -> Void

  init(onBackLeavesChanged: @escaping (Bool) -> Void) {
    self.onBackLeavesChanged = onBackLeavesChanged
  }

  func broadcastAddresses() -> [String] { AppleDeviceInfo.broadcastAddresses() }

  func probeLan(
    addresses: [String],
    port: Int32,
    payload: KotlinByteArray,
    timeoutMs: Int64,
    onPacket: @escaping (KotlinByteArray) -> Void,
    onDone: @escaping () -> Void
  ) {
    AppleDeviceInfo.probeLan(
      addresses: addresses,
      port: port,
      payload: payload.toData(),
      timeoutMs: timeoutMs,
      onPacket: onPacket,
      onDone: onDone
    )
  }

  func authenticateBrowser(authorizeUrl: String, callbackScheme: String, onResult: @escaping (String?) -> Void) {
    onResult(nil)
  }

  func openUrl(url: String) -> Bool { false }
  func pickImage(maxBytes: Int32, onResult: @escaping (PickedImage?) -> Void) { onResult(nil) }
  func readLog(maxLines: Int32, onResult: @escaping ([String]) -> Void) {
    AppleDeviceInfo.readProcessLog(maxLines: maxLines, completion: onResult)
  }
  func shareText(subject: String, text: String) {}
  func copyToClipboard(text: String) {}
  func displayNames(codes: [String], kind: DisplayNameKind, language: String) -> [String: String] {
    AppleDeviceInfo.displayNames(codes: codes, kind: kind, language: language)
  }
  func systemLanguageTag() -> String { Locale.preferredLanguages.first ?? Locale.current.identifier }
  func hasCamera() -> Bool { false }
  func cameraAllowed() -> Bool { false }
  func requestCamera(onResult: @escaping (CameraAnswer) -> Void) { onResult(.denied) }
  func scanQrCode(onResult: @escaping (String?) -> Void) { onResult(nil) }
  func openAppSettings() {}
  func hapticClick() {}
  func cacheDir() -> String {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].path
  }
  func setAppleTvBackLeavesApp(leaves: Bool) { onBackLeavesChanged(leaves) }
}
