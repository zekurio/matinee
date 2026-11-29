import AppKit
import FlutterMacOS
import Foundation
import OSLog
import UniformTypeIdentifiers

/// What Dart asks of macOS around the app: image file picking, unified log
/// reading, and saving/sharing diagnostic text.
final class SystemBridge: SystemApi {
  private let window: () -> NSWindow?

  init(window: @escaping () -> NSWindow?) {
    self.window = window
  }

  @MainActor func pickImage(maxBytes: Int64) async throws -> PickedImage? {
    let panel = NSOpenPanel()
    panel.allowedContentTypes = [.image]
    panel.allowsMultipleSelection = false
    panel.canChooseDirectories = false
    panel.canChooseFiles = true

    let response: NSApplication.ModalResponse
    if let parent = window() {
      response = await panel.beginSheetModal(for: parent)
    } else {
      response = panel.runModal()
    }
    guard response == .OK, let url = panel.url else { return nil }
    let limit = Int(min(maxBytes + 1, 64 * 1024 * 1024))
    let bytes = readAtMost(url, limit)
    let mime = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType
    return PickedImage(type: mime, bytes: bytes.map { FlutterStandardTypedData(bytes: $0) })
  }

  /// The process's own entries in the unified log, formatted as logcat
  /// threadtime lines for Dart's app log reader.
  func readLog(maxLines: Int64) async throws -> [String] {
    try await Task.detached(priority: .utility) {
      let store = try OSLogStore(scope: .currentProcessIdentifier)
      let formatter = DateFormatter()
      formatter.locale = Locale(identifier: "en_US_POSIX")
      formatter.dateFormat = "MM-dd HH:mm:ss.SSS"
      var lines: [String] = []
      let limit = max(0, Int(maxLines))
      for case let entry as OSLogEntryLog in try store.getEntries() {
        let tag = entry.category.isEmpty ? (entry.subsystem.isEmpty ? entry.sender : entry.subsystem) : entry.category
        for message in entry.composedMessage.split(separator: "\n", omittingEmptySubsequences: false) {
          lines.append(
            "\(formatter.string(from: entry.date)) \(entry.processIdentifier) \(entry.threadIdentifier) \(level(entry.level)) \(tag): \(message)")
        }
        if lines.count > limit * 2 { lines.removeFirst(lines.count - limit) }
      }
      return Array(lines.suffix(limit))
    }.value
  }

  func shareText(subject: String, text: String) throws {
    let panel = NSSavePanel()
    panel.allowedContentTypes = [.plainText]
    let safeName = subject.trimmingCharacters(in: .whitespacesAndNewlines)
    panel.nameFieldStringValue = (safeName.isEmpty ? "matinee-log" : safeName) + ".txt"
    let save: (NSApplication.ModalResponse) -> Void = { response in
      guard response == .OK, let url = panel.url else { return }
      try? text.write(to: url, atomically: true, encoding: .utf8)
    }
    if let parent = window() {
      panel.beginSheetModal(for: parent, completionHandler: save)
    } else {
      save(panel.runModal())
    }
  }
}

private func level(_ level: OSLogEntryLog.Level) -> Character {
  switch level {
  case .debug: "D"
  case .info, .notice: "I"
  case .error: "E"
  case .fault: "F"
  default: "V"
  }
}

private func readAtMost(_ url: URL, _ limit: Int) -> Data? {
  guard let handle = try? FileHandle(forReadingFrom: url) else { return nil }
  defer { try? handle.close() }
  return try? handle.read(upToCount: limit) ?? Data()
}
