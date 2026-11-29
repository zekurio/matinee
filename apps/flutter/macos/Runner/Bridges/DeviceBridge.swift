import Darwin
import Foundation

/// What Dart can't read itself on macOS. Pigeon calls it on the main thread.
final class DeviceBridge: DeviceApi {
  func facts() throws -> DeviceFacts {
    let version = ProcessInfo.processInfo.operatingSystemVersion
    return DeviceFacts(
      television: false,
      name: Host.current().localizedName ?? "Mac",
      model: Self.hardwareModel(),
      osVersion: "\(version.majorVersion).\(version.minorVersion).\(version.patchVersion)",
      appVersion: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
      timeZone: TimeZone.current.identifier)
  }

  func localNetworkMissing() throws -> Bool { false }

  func requestLocalNetwork() async throws -> Bool { true }

  func broadcastAddresses() throws -> [String] {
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

  func freshStart() throws -> Bool { false }

  func displayNames(codes: [String], kind: DisplayNameKind, language: String) throws -> [String: String] {
    let locale = Locale(identifier: language)
    var names: [String: String] = [:]
    for code in codes {
      let name: String? =
        switch kind {
        case .language: locale.localizedString(forIdentifier: code)
        case .region: locale.localizedString(forRegionCode: code)
        }
      guard let name, !name.isEmpty, name.caseInsensitiveCompare(code) != .orderedSame else {
        continue
      }
      names[code] = name.prefix(1).capitalized(with: locale) + name.dropFirst()
    }
    return names
  }

  /// Hardware model identifier like "Mac15,6".
  static func hardwareModel() -> String {
    var size = 0
    if sysctlbyname("hw.model", nil, &size, nil, 0) == 0, size > 1 {
      var buffer = [CChar](repeating: 0, count: size)
      if sysctlbyname("hw.model", &buffer, &size, nil, 0) == 0 {
        return String(cString: buffer)
      }
    }
    var system = utsname()
    uname(&system)
    return withUnsafeBytes(of: &system.machine) { bytes in
      String(decoding: bytes.prefix { $0 != 0 }, as: UTF8.self)
    }
  }
}
