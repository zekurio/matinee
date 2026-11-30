// SPDX-License-Identifier: GPL-3.0-only
import AuthenticationServices
import AVFoundation
import Foundation
import MatineeApp
import PhotosUI
import UIKit
import UniformTypeIdentifiers

final class IosSystemDelegate: NSObject, AppleSystemDelegate {
  private let presenter: () -> UIViewController?
  private var activeAuth: ASWebAuthenticationSession?
  private var authAnchor: WebAuthAnchor?
  private var pickerDelegate: PickerDelegate?

  init(presenter: @escaping () -> UIViewController?) {
    self.presenter = presenter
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
    guard let url = URL(string: authorizeUrl) else {
      onResult(nil)
      return
    }
    let anchor = WebAuthAnchor(windowProvider: { [weak self] in self?.presenter()?.view.window })
    let session = ASWebAuthenticationSession(url: url, callbackURLScheme: callbackScheme) { [weak self] callbackURL, _ in
      self?.activeAuth = nil
      self?.authAnchor = nil
      DispatchQueue.main.async { onResult(callbackURL?.absoluteString) }
    }
    session.presentationContextProvider = anchor
    session.prefersEphemeralWebBrowserSession = false
    authAnchor = anchor
    activeAuth = session
    if !session.start() {
      activeAuth = nil
      authAnchor = nil
      onResult(nil)
    }
  }

  func openUrl(url: String) -> Bool {
    guard let parsed = URL(string: url) else { return false }
    UIApplication.shared.open(parsed)
    return true
  }

  func pickImage(maxBytes: Int32, onResult: @escaping (PickedImage?) -> Void) {
    guard let vc = presenter() else {
      onResult(nil)
      return
    }
    var config = PHPickerConfiguration()
    config.filter = .images
    config.selectionLimit = 1
    config.preferredAssetRepresentationMode = .compatible
    let picker = PHPickerViewController(configuration: config)
    let delegate = PickerDelegate(maxBytes: Int(maxBytes)) { [weak self] picked in
      self?.pickerDelegate = nil
      DispatchQueue.main.async { onResult(picked) }
    }
    pickerDelegate = delegate
    picker.delegate = delegate
    vc.present(picker, animated: true)
  }

  func readLog(maxLines: Int32, onResult: @escaping ([String]) -> Void) {
    AppleDeviceInfo.readProcessLog(maxLines: maxLines, completion: onResult)
  }

  func shareText(subject: String, text: String) {
    guard let vc = presenter() else { return }
    let share = UIActivityViewController(activityItems: [SharedTextItem(subject: subject, text: text)], applicationActivities: nil)
    if let popover = share.popoverPresentationController {
      popover.sourceView = vc.view
      popover.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.midY, width: 0, height: 0)
      popover.permittedArrowDirections = []
    }
    vc.present(share, animated: true)
  }

  func copyToClipboard(text: String) {
    UIPasteboard.general.string = text
  }

  func displayNames(codes: [String], kind: DisplayNameKind, language: String) -> [String: String] {
    AppleDeviceInfo.displayNames(codes: codes, kind: kind, language: language)
  }

  func systemLanguageTag() -> String {
    Locale.preferredLanguages.first ?? Locale.current.identifier
  }

  func hasCamera() -> Bool {
    AVCaptureDevice.default(for: .video) != nil
  }

  func cameraAllowed() -> Bool {
    AVCaptureDevice.authorizationStatus(for: .video) == .authorized
  }

  func requestCamera(onResult: @escaping (CameraAnswer) -> Void) {
    let status = AVCaptureDevice.authorizationStatus(for: .video)
    switch status {
    case .authorized:
      onResult(.allowed)
    case .denied, .restricted:
      onResult(.blocked)
    case .notDetermined:
      AVCaptureDevice.requestAccess(for: .video) { granted in
        DispatchQueue.main.async { onResult(granted ? .allowed : .denied) }
      }
    @unknown default:
      onResult(.denied)
    }
  }

  func scanQrCode(onResult: @escaping (String?) -> Void) {
    guard let vc = presenter() else {
      onResult(nil)
      return
    }
    let scanner = QrScannerViewController { raw in
      DispatchQueue.main.async { onResult(raw) }
    }
    scanner.modalPresentationStyle = .fullScreen
    vc.present(scanner, animated: true)
  }

  func openAppSettings() {
    guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
    UIApplication.shared.open(url)
  }

  func hapticClick() {
    UIImpactFeedbackGenerator(style: .light).impactOccurred()
  }

  func cacheDir() -> String {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].path
  }

  func setAppleTvBackLeavesApp(leaves: Bool) {}
}

private final class WebAuthAnchor: NSObject, ASWebAuthenticationPresentationContextProviding {
  let windowProvider: () -> UIWindow?
  init(windowProvider: @escaping () -> UIWindow?) { self.windowProvider = windowProvider }
  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    windowProvider() ?? ASPresentationAnchor()
  }
}

private final class PickerDelegate: NSObject, PHPickerViewControllerDelegate {
  private let maxBytes: Int
  private var finish: ((PickedImage?) -> Void)?

  init(maxBytes: Int, finish: @escaping (PickedImage?) -> Void) {
    self.maxBytes = maxBytes
    self.finish = finish
  }

  func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    picker.dismiss(animated: true)
    guard let provider = results.first?.itemProvider else {
      complete(nil)
      return
    }
    let type =
      [UTType.png, UTType.webP].first { provider.hasItemConformingToTypeIdentifier($0.identifier) }
      ?? UTType.jpeg
    let limit = maxBytes + 1
    _ = provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { [weak self] url, _ in
      let data: Data? = url.flatMap { fileUrl in
        guard let handle = try? FileHandle(forReadingFrom: fileUrl) else { return nil }
        defer { try? handle.close() }
        return try? handle.read(upToCount: limit) ?? Data()
      }
      self?.complete(PickedImage(mimeType: type.preferredMIMEType, bytes: data?.toKotlinByteArray()))
    }
  }

  private func complete(_ image: PickedImage?) {
    finish?(image)
    finish = nil
  }
}

private final class SharedTextItem: NSObject, UIActivityItemSource {
  let subject: String
  let text: String
  init(subject: String, text: String) {
    self.subject = subject
    self.text = text
  }
  func activityViewControllerPlaceholderItem(_ activityViewController: UIActivityViewController) -> Any { text }
  func activityViewController(
    _ activityViewController: UIActivityViewController, itemForActivityType activityType: UIActivity.ActivityType?
  ) -> Any? { text }
  func activityViewController(
    _ activityViewController: UIActivityViewController, subjectForActivityType activityType: UIActivity.ActivityType?
  ) -> String { subject }
}

private final class QrScannerViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
  private let session = AVCaptureSession()
  private var previewLayer: AVCaptureVideoPreviewLayer?
  private var onComplete: ((String?) -> Void)?

  init(onComplete: @escaping (String?) -> Void) {
    self.onComplete = onComplete
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) { fatalError() }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    guard let device = AVCaptureDevice.default(for: .video),
      let input = try? AVCaptureDeviceInput(device: device),
      session.canAddInput(input)
    else {
      finish(nil)
      return
    }
    session.addInput(input)
    let output = AVCaptureMetadataOutput()
    if session.canAddOutput(output) {
      session.addOutput(output)
      output.setMetadataObjectsDelegate(self, queue: .main)
      output.metadataObjectTypes = [.qr]
    }
    let preview = AVCaptureVideoPreviewLayer(session: session)
    preview.videoGravity = .resizeAspectFill
    preview.frame = view.bounds
    view.layer.addSublayer(preview)
    previewLayer = preview

    let close = UIButton(type: .system)
    close.setTitle("Close", for: .normal)
    close.setTitleColor(.white, for: .normal)
    close.backgroundColor = UIColor.black.withAlphaComponent(0.6)
    close.layer.cornerRadius = 8
    close.contentEdgeInsets = UIEdgeInsets(top: 10, left: 16, bottom: 10, right: 16)
    close.translatesAutoresizingMaskIntoConstraints = false
    close.addTarget(self, action: #selector(closeTapped), for: .touchUpInside)
    view.addSubview(close)
    NSLayoutConstraint.activate([
      close.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
      close.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
    ])

    DispatchQueue.global(qos: .userInitiated).async { [weak self] in
      self?.session.startRunning()
    }
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    previewLayer?.frame = view.bounds
  }

  @objc private func closeTapped() {
    finish(nil)
  }

  func metadataOutput(
    _ output: AVCaptureMetadataOutput,
    didOutput metadataObjects: [AVMetadataObject],
    from connection: AVCaptureConnection
  ) {
    if let obj = metadataObjects.first as? AVMetadataMachineReadableCodeObject, let raw = obj.stringValue {
      finish(raw)
    }
  }

  private func finish(_ value: String?) {
    session.stopRunning()
    let cb = onComplete
    onComplete = nil
    dismiss(animated: true) { cb?(value) }
  }
}
