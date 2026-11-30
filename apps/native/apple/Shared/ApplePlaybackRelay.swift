// SPDX-License-Identifier: GPL-3.0-only
import Foundation
import MatineeApp
import Network

/// Loopback HTTP proxy on 127.0.0.1 for libmpv on iOS and tvOS so bearer
/// tokens never cross into mpv options and are strictly origin-pinned.
final class ApplePlaybackRelay {
  private struct Target {
    let upstream: URL
    let headers: [String: String]
  }

  private let queue = DispatchQueue(label: "io.github.zekurio.matinee.relay", qos: .userInitiated)
  private let lock = NSLock()
  private let token = UUID().uuidString.replacingOccurrences(of: "-", with: "")
  private var nextId = 1
  private var targets: [String: Target] = [:]
  private var listener: NWListener?
  private var port: UInt16 = 0
  private let session: URLSession

  init() {
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieAcceptPolicy = .never
    config.httpShouldSetCookies = false
    config.urlCache = nil
    config.requestCachePolicy = .reloadIgnoringLocalCacheData
    session = URLSession(configuration: config, delegate: NoRedirectDelegate(), delegateQueue: nil)
  }

  func install() {
    ApplePlaybackRelayBridge.shared.registerHandler = { [weak self] upstreamUrl, headers in
      self?.register(upstreamUrl: upstreamUrl, headers: headers) ?? upstreamUrl
    }
    ApplePlaybackRelayBridge.shared.closeHandler = { [weak self] in
      self?.reset()
    }
  }

  private func ensureStarted() -> UInt16 {
    lock.lock()
    if port != 0 {
      let existing = port
      lock.unlock()
      return existing
    }
    lock.unlock()

    let params = NWParameters.tcp
    params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: .any)
    guard let listener = try? NWListener(using: params) else { return 0 }
    let semaphore = DispatchSemaphore(value: 0)
    var boundPort: UInt16 = 0

    listener.stateUpdateHandler = { state in
      if case .ready = state {
        boundPort = listener.port?.rawValue ?? 0
        semaphore.signal()
      } else if case .failed = state {
        semaphore.signal()
      }
    }
    listener.newConnectionHandler = { [weak self] connection in
      self?.handle(connection)
    }
    listener.start(queue: queue)
    _ = semaphore.wait(timeout: .now() + 2.0)

    lock.lock()
    self.listener = listener
    self.port = boundPort
    lock.unlock()
    return boundPort
  }

  func register(upstreamUrl: String, headers: [String: String]) -> String {
    guard let url = URL(string: upstreamUrl) else { return upstreamUrl }
    let boundPort = ensureStarted()
    guard boundPort != 0 else { return upstreamUrl }

    lock.lock()
    let id = "m\(nextId)"
    nextId += 1
    targets[id] = Target(upstream: url, headers: headers)
    lock.unlock()

    let rawName = url.lastPathComponent.isEmpty ? "stream" : url.lastPathComponent
    let safeName = rawName.replacingOccurrences(of: #"[^A-Za-z0-9._-]"#, with: "_", options: .regularExpression)
    return "http://127.0.0.1:\(boundPort)/\(token)/\(id)/\(safeName)"
  }

  func reset() {
    lock.lock()
    targets.removeAll()
    lock.unlock()
  }

  private func handle(_ connection: NWConnection) {
    connection.start(queue: queue)
    readRequest(connection, buffer: Data())
  }

  private func readRequest(_ connection: NWConnection, buffer: Data) {
    connection.receive(minimumIncompleteLength: 1, maximumLength: 16_384) { [weak self] data, _, isComplete, error in
      guard let self else {
        connection.cancel()
        return
      }
      var next = buffer
      if let data { next.append(data) }
      if let range = next.range(of: Data("\r\n\r\n".utf8)) {
        let headerData = next.subdata(in: 0..<range.lowerBound)
        self.processRequest(headerData, connection: connection)
      } else if isComplete || error != nil || next.count > 65_536 {
        connection.cancel()
      } else {
        self.readRequest(connection, buffer: next)
      }
    }
  }

  private func processRequest(_ data: Data, connection: NWConnection) {
    guard let raw = String(data: data, encoding: .utf8) else {
      sendSimple(connection, code: 400, message: "Bad Request")
      return
    }
    let lines = raw.components(separatedBy: "\r\n")
    guard let requestLine = lines.first else {
      sendSimple(connection, code: 400, message: "Bad Request")
      return
    }
    let parts = requestLine.split(separator: " ")
    guard parts.count >= 2 else {
      sendSimple(connection, code: 400, message: "Bad Request")
      return
    }
    let method = parts[0].uppercased()
    guard method == "GET" || method == "HEAD" else {
      sendSimple(connection, code: 405, message: "Method Not Allowed")
      return
    }

    var reqHeaders: [String: String] = [:]
    for line in lines.dropFirst() {
      if let colon = line.firstIndex(of: ":") {
        let key = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
        let val = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        reqHeaders[key] = val
      }
    }

    let pathOnly = String(parts[1]).components(separatedBy: "?").first ?? ""
    let segments = pathOnly.split(separator: "/").map(String.init)
    guard segments.count >= 3, segments[0] == token else {
      sendSimple(connection, code: 403, message: "Forbidden")
      return
    }

    let id = segments[1]
    lock.lock()
    let target = targets[id]
    lock.unlock()
    guard let target else {
      sendSimple(connection, code: 404, message: "Not Found")
      return
    }

    let suffix = segments.dropFirst(2).joined(separator: "/")
    let upstream: URL
    if segments.count == 3 && (suffix == "stream" || target.upstream.path.hasSuffix("/" + suffix)) {
      upstream = target.upstream
    } else {
      let base = target.upstream.deletingLastPathComponent()
      guard let resolved = URL(string: suffix, relativeTo: base)?.absoluteURL,
        resolved.path.hasPrefix(base.path),
        sameOrigin(resolved, target.upstream)
      else {
        sendSimple(connection, code: 403, message: "Forbidden")
        return
      }
      upstream = resolved
    }

    var request = URLRequest(url: upstream)
    request.httpMethod = method
    request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
    if sameOrigin(upstream, target.upstream) {
      for (k, v) in target.headers {
        request.setValue(v, forHTTPHeaderField: k)
      }
    }
    if let range = reqHeaders["range"] { request.setValue(range, forHTTPHeaderField: "Range") }
    if let ifRange = reqHeaders["if-range"] { request.setValue(ifRange, forHTTPHeaderField: "If-Range") }

    let task = session.dataTask(with: request) { [weak self] body, response, error in
      guard let self else {
        connection.cancel()
        return
      }
      if error != nil {
        self.sendSimple(connection, code: 502, message: "Bad Gateway")
        return
      }
      guard let http = response as? HTTPURLResponse else {
        self.sendSimple(connection, code: 502, message: "Bad Gateway")
        return
      }
      var header = "HTTP/1.1 \(http.statusCode) \(HTTPURLResponse.localizedString(forStatusCode: http.statusCode))\r\n"
      header += "Connection: close\r\n"
      if [301, 302, 303, 307, 308].contains(http.statusCode),
        let loc = http.value(forHTTPHeaderField: "Location"),
        let nextUrl = URL(string: loc, relativeTo: upstream)?.absoluteURL,
        (nextUrl.scheme == "http" || nextUrl.scheme == "https"),
        nextUrl.user == nil
      {
        let forwarded = self.sameOrigin(nextUrl, target.upstream) ? target.headers : [:]
        let redirectUrl = self.register(upstreamUrl: nextUrl.absoluteString, headers: forwarded)
        header += "Location: \(redirectUrl)\r\n"
      }
      for name in ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Content-Encoding"] {
        if let value = http.value(forHTTPHeaderField: name) {
          header += "\(name): \(value)\r\n"
        }
      }
      header += "\r\n"

      var payload = Data(header.utf8)
      if method != "HEAD", let body {
        payload.append(body)
      }
      connection.send(content: payload, completion: .contentProcessed { _ in
        connection.cancel()
      })
    }
    task.resume()
  }

  private func sendSimple(_ connection: NWConnection, code: Int, message: String) {
    let response = "HTTP/1.1 \(code) \(message)\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    connection.send(content: Data(response.utf8), completion: .contentProcessed { _ in
      connection.cancel()
    })
  }

  private func sameOrigin(_ a: URL, _ b: URL) -> Bool {
    guard let ca = URLComponents(url: a, resolvingAgainstBaseURL: false),
      let cb = URLComponents(url: b, resolvingAgainstBaseURL: false),
      ca.user == nil, ca.password == nil,
      let sa = ca.scheme?.lowercased(), sa == cb.scheme?.lowercased(),
      let ha = ca.host?.lowercased(), ha == cb.host?.lowercased()
    else { return false }
    let pa = ca.port ?? (sa == "https" ? 443 : 80)
    let pb = cb.port ?? (sa == "https" ? 443 : 80)
    return pa == pb
  }
}

private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
}
