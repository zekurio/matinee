import Cocoa
import FlutterMacOS

/// Hosts `FlutterViewController` inside a backing container view so
/// `VideoHost` can insert mpv's `AVSampleBufferDisplayLayer` directly beneath
/// the transparent Flutter view.
private final class MatineeContainerViewController: NSViewController {
  let flutterViewController = FlutterViewController()

  override func loadView() {
    let root = NSView()
    root.wantsLayer = true
    // Matches the dark theme background so the window does not flash white.
    root.layer?.backgroundColor = NSColor(
      srgbRed: 0x0f / 255.0,
      green: 0x0f / 255.0,
      blue: 0x11 / 255.0,
      alpha: 1.0
    ).cgColor
    self.view = root
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    flutterViewController.backgroundColor = .clear
    addChild(flutterViewController)
    flutterViewController.view.frame = view.bounds
    flutterViewController.view.autoresizingMask = [.width, .height]
    view.addSubview(flutterViewController.view)
  }
}

class MainFlutterWindow: NSWindow {
  private var deviceBridge: DeviceBridge?
  private var systemBridge: SystemBridge?
  private var playerBridge: PlayerBridge?
  private var playerSystem: PlayerSystem?

  override func awakeFromNib() {
    let container = MatineeContainerViewController()
    self.title = "Matinee"
    self.minSize = NSSize(width: 720, height: 480)
    self.backgroundColor = NSColor(
      srgbRed: 0x0f / 255.0,
      green: 0x0f / 255.0,
      blue: 0x11 / 255.0,
      alpha: 1.0
    )
    self.contentViewController = container
    self.setContentSize(NSSize(width: 1440, height: 900))
    self.center()

    let flutterViewController = container.flutterViewController
    RegisterGeneratedPlugins(registry: flutterViewController)

    let messenger = flutterViewController.engine.binaryMessenger
    let device = DeviceBridge()
    let system = SystemBridge(window: { [weak self] in self })
    let player = PlayerBridge(
      messenger: messenger,
      flutterView: { [weak flutterViewController] in flutterViewController?.view },
      window: { [weak self] in self }
    )
    let playerSys = PlayerSystem(messenger: messenger)
    self.deviceBridge = device
    self.systemBridge = system
    self.playerBridge = player
    self.playerSystem = playerSys

    DeviceApiSetup.setUp(binaryMessenger: messenger, api: device)
    SystemApiSetup.setUp(binaryMessenger: messenger, api: system)
    PlayerApiSetup.setUp(binaryMessenger: messenger, api: player)
    PlayerSystemApiSetup.setUp(binaryMessenger: messenger, api: playerSys)

    super.awakeFromNib()
  }
}
