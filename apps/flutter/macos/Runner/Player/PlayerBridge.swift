// SPDX-License-Identifier: GPL-3.0-only
import AppKit
import FlutterMacOS
import IOKit.pwr_mgt

/// Pigeon's host side of the player on macOS, sharing `MpvEngine` and
/// `Capabilities` with iOS and tvOS. Every call from Dart arrives on the main
/// thread; mpv runs on its own serial queue inside `MpvEngine`.
final class PlayerBridge: PlayerApi {
  private let messenger: FlutterBinaryMessenger
  private let flutterView: () -> NSView?
  private let window: () -> NSWindow?
  private var current: Session?
  private var fullscreenOwners: Set<Int64> = []
  private var sleepAssertion: IOPMAssertionID = 0
  private var preventingSleep = false

  init(
    messenger: FlutterBinaryMessenger,
    flutterView: @escaping () -> NSView?,
    window: @escaping () -> NSWindow?
  ) {
    self.messenger = messenger
    self.flutterView = flutterView
    self.window = window
  }

  deinit {
    setPreventDisplaySleep(false)
  }

  func codecs() throws -> CodecCapabilitiesMessage { Capabilities.codecs }

  func deviceDiagnostics() throws -> DeviceDiagnosticsMessage { Capabilities.deviceDiagnostics() }

  func setFullscreen(owner: Int64, enabled: Bool) throws {
    if enabled {
      fullscreenOwners.insert(owner)
    } else {
      fullscreenOwners.remove(owner)
    }
    guard let window = window() else { return }
    let isFullscreen = window.styleMask.contains(.fullScreen)
    let wantFullscreen = !fullscreenOwners.isEmpty
    if isFullscreen != wantFullscreen {
      window.toggleFullScreen(nil)
    }
  }

  func open(session: Int64, request: OpenMessage) throws {
    guard !request.url.isEmpty else {
      throw PigeonError(code: "url", message: "A media URL is required.", details: nil)
    }
    closeCurrent(notify: true)
    let next = Session(
      id: session,
      events: PlayerEventsApi(binaryMessenger: messenger, messageChannelSuffix: "\(session)"),
      onActiveChanged: { [weak self] active in self?.setPreventDisplaySleep(active) }
    )
    current = next
    next.emit(ActiveEngineMessage(engine: .mpv))
    next.emit(StateMessage(phase: .buffering, playing: false, wantsPlay: request.autoplay, serverUnavailable: false))
    guard let view = flutterView() else {
      next.failed()
      return
    }
    let host = VideoHost(flutterView: view)
    next.host = host
    host.setFit(request.fit)
    host.setViewport(request.viewport)
    let engine = MpvEngine(layer: host.layer, output: next)
    next.engine = engine
    do {
      try engine.open(request)
    } catch {
      next.failed()
      return
    }
  }

  func play(session: Int64) throws { live(session)?.engine?.play() }

  func pause(session: Int64) throws { live(session)?.engine?.pause() }

  func seekTo(session: Int64, positionMs: Int64) throws {
    live(session)?.engine?.seek(to: max(positionMs, 0))
  }

  func setRate(session: Int64, rate: Double) throws {
    guard (0.25...4).contains(rate) else {
      throw PigeonError(code: "rate", message: "Playback rate must be between 0.25× and 4×.", details: nil)
    }
    live(session)?.engine?.setRate(rate)
  }

  func selectAudioTrack(session: Int64, id: String?) throws { try live(session)?.engine?.selectAudioTrack(id) }

  func selectSubtitleTrack(session: Int64, id: String?) throws { try live(session)?.engine?.selectSubtitleTrack(id) }

  func setSourceTracks(session: Int64, tracks: SourceTracksMessage) throws {
    live(session)?.engine?.setSourceTracks(tracks)
  }

  func setSubtitleUrl(session: Int64, url: String?) throws { live(session)?.engine?.setSubtitleUrl(url) }

  func setVideoFit(session: Int64, fit: FitMessage) throws { live(session)?.host?.setFit(fit) }

  func setViewport(session: Int64, viewport: ViewportMessage?) throws { live(session)?.host?.setViewport(viewport) }

  func dispose(session: Int64) throws {
    if current?.id == session { closeCurrent(notify: false) }
  }

  private func closeCurrent(notify: Bool) {
    guard let previous = current else { return }
    if notify {
      previous.emit(StateMessage(phase: .idle, playing: false, wantsPlay: false, serverUnavailable: false))
    }
    current = nil
    previous.close()
    setPreventDisplaySleep(false)
  }

  private func live(_ session: Int64) -> Session? { current?.id == session ? current : nil }

  /// Keeps the display awake while a video is playing or buffering.
  private func setPreventDisplaySleep(_ prevent: Bool) {
    guard prevent != preventingSleep else { return }
    if prevent {
      let result = IOPMAssertionCreateWithName(
        kIOPMAssertionTypePreventUserIdleDisplaySleep as CFString,
        IOPMAssertionLevel(kIOPMAssertionLevelOn),
        "Matinee video playback" as CFString,
        &sleepAssertion
      )
      preventingSleep = result == kIOReturnSuccess
    } else {
      IOPMAssertionRelease(sleepAssertion)
      sleepAssertion = 0
      preventingSleep = false
    }
  }

  final class Session: PlaybackOutput {
    let id: Int64
    private let events: PlayerEventsApi
    private let onActiveChanged: (Bool) -> Void
    var engine: MpvEngine?
    var host: VideoHost?
    private var closed = false

    init(id: Int64, events: PlayerEventsApi, onActiveChanged: @escaping (Bool) -> Void) {
      self.id = id
      self.events = events
      self.onActiveChanged = onActiveChanged
    }

    func failed() {
      emit(
        StateMessage(
          phase: .error, playing: false, wantsPlay: false, message: "Could not start the player.",
          serverUnavailable: false))
    }

    func emit(_ event: PlaybackEventMessage) {
      guard !closed else { return }
      if let state = event as? StateMessage {
        onActiveChanged(state.playing || state.phase == .buffering)
      }
      Task { @MainActor [events] in
        try? await events.onEvent(event: event)
      }
    }

    func close() {
      closed = true
      engine?.close()
      host?.close()
    }
  }
}
