// SPDX-License-Identifier: GPL-3.0-only
import Darwin
import Foundation
import MatineeApp
import OSLog
import Security
import UIKit

extension Data {
  func toKotlinByteArray() -> KotlinByteArray {
    let array = KotlinByteArray(size: Int32(count))
    withUnsafeBytes { raw in
      let bytes = raw.bindMemory(to: Int8.self)
      for i in 0..<count {
        array.set(index: Int32(i), value: bytes[i])
      }
    }
    return array
  }
}

extension KotlinByteArray {
  func toData() -> Data {
    var data = Data(count: Int(size))
    data.withUnsafeMutableBytes { raw in
      let bytes = raw.bindMemory(to: Int8.self)
      for i in 0..<Int(size) {
        bytes[i] = get(index: Int32(i))
      }
    }
    return data
  }
}

enum AppleDeviceInfo {
  static func facts() -> DeviceFacts {
    let device = UIDevice.current
    let isTv = device.userInterfaceIdiom == .tv
    #if DEBUG
      let debug = true
    #else
      let debug = false
    #endif
    return DeviceFacts(
      platform: isTv ? .tvos : .ios,
      name: device.name,
      model: hardwareModel(),
      osVersion: device.systemVersion,
      appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.0.0",
      timeZone: TimeZone.current.identifier,
      isDebug: debug
    )
  }

  static func hardwareModel() -> String {
    #if targetEnvironment(simulator)
      if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
        return simulated
      }
    #endif
    var system = utsname()
    uname(&system)
    return withUnsafeBytes(of: &system.machine) { bytes in
      String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
  }

  static func broadcastAddresses() -> [String] {
    var found: Set<String> = []
    var interfaces: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&interfaces) == 0 else { return [] }
    defer { freeifaddrs(interfaces) }
    var current = interfaces
    while let entry = current {
      defer { current = entry.pointee.ifa_next }
      let interface = entry.pointee
      let flags = Int32(interface.ifa_flags)
      guard flags & IFF_UP != 0, flags & IFF_LOOPBACK == 0, flags & IFF_BROADCAST != 0,
        let address = interface.ifa_dstaddr, address.pointee.sa_family == UInt8(AF_INET)
      else { continue }
      var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      if getnameinfo(
        address, socklen_t(address.pointee.sa_len), &host, socklen_t(host.count), nil, 0,
        NI_NUMERICHOST) == 0
      {
        found.insert(String(cString: host))
      }
    }
    return Array(found)
  }

  static func displayNames(codes: [String], kind: DisplayNameKind, language: String) -> [String: String] {
    let locale = Locale(identifier: language)
    var names: [String: String] = [:]
    for code in codes {
      let name: String? =
        switch kind {
        case .language: locale.localizedString(forIdentifier: code)
        case .region: locale.localizedString(forRegionCode: code)
        default: nil
        }
      guard let name, !name.isEmpty, name.caseInsensitiveCompare(code) != .orderedSame else {
        continue
      }
      names[code] = name.prefix(1).capitalized(with: locale) + name.dropFirst()
    }
    return names
  }

  static func readProcessLog(maxLines: Int32, completion: @escaping ([String]) -> Void) {
    DispatchQueue.global(qos: .utility).async {
      do {
        let store = try OSLogStore(scope: .currentProcessIdentifier)
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "MM-dd HH:mm:ss.SSS"
        var lines: [String] = []
        let limit = max(0, Int(maxLines))
        for case let entry as OSLogEntryLog in try store.getEntries() {
          let tag = entry.category.isEmpty ? (entry.subsystem.isEmpty ? entry.sender : entry.subsystem) : entry.category
          let levelChar: Character =
            switch entry.level {
            case .debug: "D"
            case .info, .notice: "I"
            case .error: "E"
            case .fault: "F"
            default: "V"
            }
          for message in entry.composedMessage.split(separator: "\n", omittingEmptySubsequences: false) {
            lines.append(
              "\(formatter.string(from: entry.date)) \(entry.processIdentifier) \(entry.threadIdentifier) \(levelChar) \(tag): \(message)"
            )
          }
          if lines.count > limit * 2 { lines.removeFirst(lines.count - limit) }
        }
        let result = Array(lines.suffix(limit))
        DispatchQueue.main.async { completion(result) }
      } catch {
        DispatchQueue.main.async { completion(["OSLog unavailable: \(error.localizedDescription)"]) }
      }
    }
  }

  /// UDP LAN discovery probe sending broadcast packets and streaming replies back until timeout.
  static func probeLan(
    addresses: [String],
    port: Int32,
    payload: Data,
    timeoutMs: Int64,
    onPacket: @escaping (KotlinByteArray) -> Void,
    onDone: @escaping () -> Void
  ) {
    DispatchQueue.global(qos: .userInitiated).async {
      defer { onDone() }
      let sock = socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
      guard sock >= 0 else { return }
      defer { close(sock) }

      var yes: Int32 = 1
      setsockopt(sock, SOL_SOCKET, SO_BROADCAST, &yes, socklen_t(MemoryLayout<Int32>.size))
      var tv = timeval(tv_sec: 0, tv_usec: 250_000)
      setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &tv, socklen_t(MemoryLayout<timeval>.size))

      let targets = Array(Set(addresses + ["255.255.255.255"]))
      for host in targets {
        var addr = sockaddr_in()
        addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        addr.sin_family = sa_family_t(AF_INET)
        addr.sin_port = UInt16(port).bigEndian
        if inet_pton(AF_INET, host, &addr.sin_addr) == 1 {
          payload.withUnsafeBytes { buf in
            withUnsafePointer(to: &addr) { ptr in
              ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                _ = sendto(sock, buf.baseAddress, buf.count, 0, sa, socklen_t(MemoryLayout<sockaddr_in>.size))
              }
            }
          }
        }
      }

      let deadline = Date().addingTimeInterval(Double(timeoutMs) / 1000.0)
      var buffer = [UInt8](repeating: 0, count: 2048)
      while Date() < deadline {
        let received = recv(sock, &buffer, buffer.count, 0)
        if received > 0 {
          let packet = Data(buffer.prefix(received))
          onPacket(packet.toKotlinByteArray())
        }
      }
    }
  }
}

/// Keychain secret store shared by iOS and tvOS. Never silently deletes unreadable entries.
final class AppleKeychainStore: NSObject, AppleSecretDelegate {
  private static let service = "io.github.zekurio.matinee.secrets"

  func read(key: String) -> AppleSecretReadResult {
    var query = item(key)
    query[kSecReturnData] = true
    query[kSecMatchLimit] = kSecMatchLimitOne
    var found: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &found)
    if status == errSecItemNotFound {
      return AppleSecretReadResult(value: nil, error: nil)
    }
    guard status == errSecSuccess, let data = found as? Data, let text = String(data: data, encoding: .utf8) else {
      return AppleSecretReadResult(value: nil, error: "The Keychain could not read (\(status)).")
    }
    return AppleSecretReadResult(value: text, error: nil)
  }

  func write(key: String, value: String?) -> String? {
    guard let value else {
      let status = SecItemDelete(item(key) as CFDictionary)
      guard status == errSecSuccess || status == errSecItemNotFound else {
        return "The Keychain could not delete (\(status))."
      }
      return nil
    }
    let data = Data(value.utf8)
    var status = SecItemUpdate(item(key) as CFDictionary, [kSecValueData: data] as CFDictionary)
    if status == errSecItemNotFound {
      var added = item(key)
      added[kSecValueData] = data
      added[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
      status = SecItemAdd(added as CFDictionary, nil)
    }
    guard status == errSecSuccess else {
      return "The Keychain could not write (\(status))."
    }
    return nil
  }

  private func item(_ key: String) -> [CFString: Any] {
    [kSecClass: kSecClassGenericPassword, kSecAttrService: Self.service, kSecAttrAccount: key]
  }
}
