// SPDX-License-Identifier: GPL-3.0-only
import MatineeApp
import Network
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  var window: UIWindow?

  private let relay = ApplePlaybackRelay()
  private let pathMonitor = NWPathMonitor()
  private let downloadsDelegate = IosDownloadsDelegate()
  private var platformServices: ApplePlatformServices?
  private var appleHandle: MatineeAppleHandle?

  func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    relay.install()

    let root = ComposeHostViewController()
    let playerHost = ApplePlayerHost(hostController: { [weak root] in root })
    let playerSystem = IosPlayerSystemDelegate(player: playerHost, window: { [weak self] in self?.window })
    let systemDelegate = IosSystemDelegate(presenter: { [weak root] in root })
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

    playerHost.onSessionOpened = { [weak playerSystem] session in
      playerSystem?.sessionOpened(session)
    }
    playerSystem.onPipChanged = { [weak services] active in
      services?.setPipActive(active: active)
    }
    playerSystem.onMediaCommand = { [weak services] kind, positionMs in
      services?.emitMediaCommand(kind: kind, positionMs: positionMs.map(KotlinLong.init(value:)))
    }
    downloadsDelegate.onChanged = { [weak services] entries in
      services?.updateDownloads(entries: entries)
    }

    pathMonitor.pathUpdateHandler = { [weak services] path in
      DispatchQueue.main.async {
        services?.setOnline(online: path.status == .satisfied)
      }
    }
    pathMonitor.start(queue: DispatchQueue(label: "io.github.zekurio.matinee.network"))

    let handle = MatineeAppleEntryKt.createMatineeAppleHost(platform: services, onExitApp: {})
    appleHandle = handle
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

  func application(
    _ application: UIApplication,
    handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    if !downloadsDelegate.downloads.handleEvents(identifier, completion: completionHandler) {
      completionHandler()
    }
  }
}
