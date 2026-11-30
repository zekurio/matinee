// SPDX-License-Identifier: GPL-3.0-only
import Foundation
import MatineeApp

final class IosDownloadsDelegate: NSObject, AppleDownloadsDelegate {
  let downloads = Downloads()
  var onChanged: (([NativeDownloadEntry]) -> Void)?
  let supported: Bool = true

  override init() {
    super.init()
    downloads.store.changed = { [weak self] in
      guard let self else { return }
      self.onChanged?(self.downloads.store.all.map(Self.toNative))
    }
  }

  func folder() -> String { downloads.store.root.path }

  func initialEntries() -> [NativeDownloadEntry] {
    downloads.store.all.map(Self.toNative)
  }

  func enqueue(request: NativeDownloadRequest) {
    let entry = OfflineEntry(
      id: request.id,
      server: request.server,
      apiBase: request.apiBase,
      kind: request.kind == .device ? .device : .original,
      file: request.file,
      name: request.name,
      meta: request.meta,
      streamUrl: request.streamUrl,
      imageUrl: request.imageUrl,
      spec: request.spec,
      totalBytes: request.totalBytes?.int64Value,
      subtitles: request.subtitles.map { SavedSubtitle(trackId: $0.trackId, file: $0.file, url: $0.url) },
      addedAt: Int64(Date().timeIntervalSince1970 * 1000)
    )
    downloads.enqueue(entry)
  }

  func pause(id: String) { downloads.pause(id) }
  func resume(id: String) { downloads.resume(id) }
  func remove(id: String) { downloads.remove(id) }
  func forgetServer(server: String) { downloads.forgetServer(server) }
  func setUnmeteredOnly(on: Bool) { downloads.unmeteredOnly = on }
  func setCredentials(server: String, token: String?, userAgent: String) {
    downloads.setCredentials(server, token: token, userAgent: userAgent)
  }
  func restore() { downloads.restore() }
  func freeBytes() -> Int64 { downloads.freeBytes() }
  func askToNotify(onResult: @escaping (KotlinBoolean) -> Void) {
    onResult(KotlinBoolean(bool: true))
  }

  static func toNative(_ entry: OfflineEntry) -> NativeDownloadEntry {
    let state: NativeDownloadState =
      switch entry.state {
      case .queued: .queued
      case .running: .running
      case .paused: .paused
      case .done: .done
      case .failed: .failed
      }
    let error: NativeDownloadError? =
      switch entry.errorKind {
      case .unreachable: .unreachable
      case .brokeOff: .brokeOff
      case .forbidden: .forbidden
      case .server: .server
      case nil: nil
      }
    return NativeDownloadEntry(
      id: entry.id,
      server: entry.server,
      kind: entry.kind == .device ? .device : .original,
      file: entry.file,
      name: entry.name,
      meta: entry.meta,
      state: state,
      bytes: entry.bytes,
      segment: Int32(entry.segment),
      subtitles: entry.subtitles.map { SavedSubtitleFile(trackId: $0.trackId, file: $0.file, url: $0.url) },
      addedAt: entry.addedAt,
      totalBytes: entry.totalBytes.map(KotlinLong.init(value:)),
      serverId: entry.serverId,
      image: entry.image,
      error: error,
      errorMessage: entry.error
    )
  }
}
