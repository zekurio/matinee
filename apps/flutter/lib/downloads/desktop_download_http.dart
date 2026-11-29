import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import '../core/address.dart';

/// One answer from the server, its body read as it comes.
final class DownloadResponse {
  const DownloadResponse(this.status, this.headers, this.body);

  final int status;
  final Map<String, String> headers;
  final Stream<List<int>> body;

  bool get ok => status >= 200 && status <= 299;

  /// A header by its name, any case.
  String? header(String name) => headers[name.toLowerCase()];
}

/// The server answered with [status], and maybe said why in [message].
final class DownloadHttpException implements Exception {
  const DownloadHttpException(this.status, [this.message]);

  final int status;
  final String? message;

  @override
  String toString() =>
      message == null ? 'HTTP $status' : 'HTTP $status: $message';
}

/// What a download fetches, so a test can stand in for the network.
abstract interface class DownloadHttp {
  Future<DownloadResponse> get(Uri url, {int from = 0, bool slow = false});

  Future<DownloadResponse> post(Uri url, String json);

  Future<DownloadResponse> delete(Uri url);

  Future<void> close();
}

/// [DownloadHttp] over `dart:io`'s client: the server's sign-in on requests
/// to that server only, and the app's user agent on every one.
final class ClientDownloadHttp implements DownloadHttp {
  ClientDownloadHttp({
    required String server,
    required this.token,
    required this.userAgent,
    http.Client? client,
  }) : _origin = parseOrigin(server),
       _client = client ?? http.Client();

  final Uri? _origin;
  final String? token;
  final String userAgent;
  final http.Client _client;

  static const _idle = Duration(seconds: 60);
  // Subtitles taken out of a large file can keep the server busy for
  // minutes.
  static const _slowIdle = Duration(minutes: 5);

  @override
  Future<DownloadResponse> get(Uri url, {int from = 0, bool slow = false}) =>
      _send(
        http.Request('GET', url)
          ..headers.addAll({
            if (from > 0) HttpHeaders.rangeHeader: 'bytes=$from-',
          }),
        idle: slow ? _slowIdle : _idle,
      );

  @override
  Future<DownloadResponse> post(Uri url, String json) => _send(
    http.Request('POST', url)
      ..headers[HttpHeaders.contentTypeHeader] = 'application/json'
      ..body = json,
  );

  @override
  Future<DownloadResponse> delete(Uri url) =>
      _send(http.Request('DELETE', url));

  Future<DownloadResponse> _send(http.Request request, {Duration? idle}) async {
    if (userAgent.isNotEmpty) {
      request.headers[HttpHeaders.userAgentHeader] = userAgent;
    }
    final origin = _origin;
    final token = this.token;
    if (token != null && origin != null && sameOrigin(request.url, origin)) {
      request.headers[HttpHeaders.authorizationHeader] = 'Bearer $token';
    }
    final http.StreamedResponse response;
    try {
      response = await _client.send(request).timeout(idle ?? _idle);
    } on TimeoutException {
      rethrow;
    } on SocketException {
      rethrow;
    } on http.ClientException {
      rethrow;
    }
    final headers = <String, String>{
      for (final entry in response.headers.entries)
        entry.key.toLowerCase(): entry.value,
    };
    return DownloadResponse(
      response.statusCode,
      headers,
      response.stream.timeout(idle ?? _idle),
    );
  }

  @override
  Future<void> close() async => _client.close();
}

/// The server's words in an error answer, as the API clients read them.
String? serverMessage(String body) {
  try {
    final decoded = jsonDecode(body);
    if (decoded is! Map) return null;
    final message = decoded['message'];
    if (message is! String) return null;
    final trimmed = message.trim();
    return trimmed.isEmpty ? null : trimmed;
  } on FormatException {
    return null;
  }
}
