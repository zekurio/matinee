// SPDX-License-Identifier: GPL-3.0-only
import MatineeApp
import UIKit

/// Implements Kotlin's [ApplePlayerDelegate] on iOS and tvOS using MPVKit + AVSampleBufferDisplayLayer.
final class ApplePlayerHost: NSObject, ApplePlayerDelegate {
  private let hostController: () -> ComposeHostViewController?
  private var current: Session?
  private var foreground = UIApplication.shared.applicationState != .background
  private var observers: [NSObjectProtocol] = []
  var onSessionOpened: ((Session) -> Void)?

  init(hostController: @escaping () -> ComposeHostViewController?) {
    self.hostController = hostController
    super.init()
    let center = NotificationCenter.default
    observers.append(
      center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) {
        [weak self] _ in self?.enterBackground()
      }
    )
    observers.append(
      center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) {
        [weak self] _ in self?.enterForeground()
      }
    )
  }

  deinit {
    for obs in observers { NotificationCenter.default.removeObserver(obs) }
  }

  var session: Session? { current }

  func codecs() -> CodecCapabilities { Capabilities.codecs }

  func deviceDiagnostics() -> DeviceDiagnostics { Capabilities.deviceDiagnostics() }

  func setFullscreen(owner: Int32, enabled: Bool) {
    hostController()?.setFullscreen(owner: owner, enabled: enabled)
  }

  func open(session: Int32, request: PlayerOpenRequest, emitter: ApplePlayerEmitter) {
    guard !request.url.isEmpty else {
      emitter.emitState(
        phase: .error,
        playing: false,
        wantsPlay: false,
        message: "A media URL is required.",
        serverUnavailable: false
      )
      return
    }
    closeCurrent(notify: true)
    let next = Session(id: session, emitter: emitter)
    current = next
    emitter.emitActiveEngine(engine: .mpv)
    emitter.emitState(
      phase: .buffering,
      playing: false,
      wantsPlay: request.autoplay,
      message: nil,
      serverUnavailable: false
    )
    guard let overlayView = hostController()?.composeOverlayView else {
      next.failed()
      return
    }
    let host = VideoHost(overlayView: overlayView)
    next.host = host
    host.setFit(request.fit)
    host.setViewport(request.viewport)
    let engine = MpvEngine(
      layer: host.layer,
      onState: { [weak next] phase, playing, wantsPlay, message, unavailable in
        next?.handleState(
          phase: phase,
          playing: playing,
          wantsPlay: wantsPlay,
          message: message,
          serverUnavailable: unavailable
        )
      },
      onTimeline: { [weak next] pos, dur, buf in
        next?.handleTimeline(positionMs: pos, durationMs: dur, bufferedMs: buf)
      },
      onTracks: { [weak next] audio, subs in
        next?.emitter.emitTracks(audio: audio, subtitles: subs)
      },
      onVideo: { [weak next] w, h, fps in
        next?.emitter.emitVideo(width: w, height: h, frameRate: fps.map(KotlinDouble.init(double:)))
      },
      onDiagnostics: { [weak next] code, name, type, httpStatus in
        next?.emitter.emitErrorDiagnostics(
          code: code,
          name: name,
          type: type,
          httpStatus: httpStatus.map(KotlinInt.init(int:))
        )
      }
    )
    next.engine = engine
    engine.open(request, autoplayAllowed: foreground)
    onSessionOpened?(next)
  }

  func play(session: Int32) {
    if foreground { live(session)?.engine?.play() }
  }

  func pause(session: Int32) {
    live(session)?.engine?.pause()
  }

  func seekTo(session: Int32, positionMs: Int64) {
    guard let live = live(session) else { return }
    live.engine?.seek(to: max(positionMs, 0))
    live.pip?.invalidate()
  }

  func setRate(session: Int32, rate: Double) {
    guard (0.25...4.0).contains(rate) else { return }
    live(session)?.engine?.setRate(rate)
  }

  func selectAudioTrack(session: Int32, id: String?) {
    live(session)?.engine?.selectAudioTrack(id)
  }

  func selectSubtitleTrack(session: Int32, id: String?) {
    live(session)?.engine?.selectSubtitleTrack(id)
  }

  func setSourceTracks(session: Int32, tracks: SourceTracks) {
    live(session)?.engine?.setSourceTracks(tracks)
  }

  func setSubtitleUrl(session: Int32, url: String?) {
    live(session)?.engine?.setSubtitleUrl(url)
  }

  func setVideoFit(session: Int32, fit: VideoFit) {
    live(session)?.host?.setFit(fit)
  }

  func setViewport(session: Int32, viewport: VideoViewport?) {
    live(session)?.host?.setViewport(viewport)
  }

  func dispose(session: Int32) {
    if current?.id == session { closeCurrent(notify: false) }
  }

  func allowPlayInBackground() {
    foreground = true
  }

  private func enterBackground() {
    guard let current else {
      foreground = false
      return
    }
    if current.pip?.active == true || current.pip?.starting == true { return }
    foreground = false
    current.engine?.pause()
    current.engine?.setVideoEnabled(false)
  }

  private func enterForeground() {
    foreground = true
    current?.engine?.setVideoEnabled(true)
  }

  private func closeCurrent(notify: Bool) {
    guard let previous = current else { return }
    if notify {
      previous.emitter.emitState(
        phase: .idle,
        playing: false,
        wantsPlay: false,
        message: nil,
        serverUnavailable: false
      )
    }
    current = nil
    previous.close()
    UIApplication.shared.isIdleTimerDisabled = false
  }

  private func live(_ session: Int32) -> Session? {
    current?.id == session ? current : nil
  }

  final class Session: PictureInPictureSource {
    let id: Int32
    let emitter: ApplePlayerEmitter
    var engine: MpvEngine?
    var host: VideoHost?
    var pip: PictureInPicture?
    private var closed = false
    private(set) var wantsPlay = false
    private(set) var isPlaying = false
    private(set) var positionMs: Int64 = 0
    private(set) var durationMs: Int64?
    private var timelineAt: TimeInterval = 0

    init(id: Int32, emitter: ApplePlayerEmitter) {
      self.id = id
      self.emitter = emitter
    }

    func failed() {
      handleState(
        phase: .error,
        playing: false,
        wantsPlay: false,
        message: "Could not start the player.",
        serverUnavailable: false
      )
    }

    func handleState(
      phase: PlaybackPhase,
      playing: Bool,
      wantsPlay: Bool,
      message: String?,
      serverUnavailable: Bool
    ) {
      guard !closed else { return }
      self.isPlaying = playing
      self.wantsPlay = wantsPlay
      UIApplication.shared.isIdleTimerDisabled = playing || phase == .buffering
      pip?.invalidate()
      emitter.emitState(
        phase: phase,
        playing: playing,
        wantsPlay: wantsPlay,
        message: message,
        serverUnavailable: serverUnavailable
      )
    }

    func handleTimeline(positionMs: Int64, durationMs: Int64?, bufferedMs: Int64?) {
      guard !closed else { return }
      self.positionMs = positionMs
      self.durationMs = durationMs
      timelineAt = ProcessInfo.processInfo.systemUptime
      emitter.emitTimeline(
        positionMs: positionMs,
        durationMs: durationMs.map(KotlinLong.init(value:)),
        bufferedMs: bufferedMs.map(KotlinLong.init(value:))
      )
    }

    func close() {
      closed = true
      pip?.close()
      pip = nil
      engine?.close()
      host?.close()
    }

    var pipPlaying: Bool { isPlaying }
    var pipDurationSeconds: Double { Double(durationMs ?? 0) / 1000 }
    var pipPositionSeconds: Double {
      let since = pipPlaying ? ProcessInfo.processInfo.systemUptime - timelineAt : 0
      return Double(positionMs) / 1000 + since
    }
  }
}
