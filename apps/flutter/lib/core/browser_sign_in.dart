import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_web_auth_2/flutter_web_auth_2.dart';
import 'package:url_launcher/url_launcher.dart';

import '../l10n/app_localizations.dart';
import 'app_words.dart';

/// Sign-in through the browser, as in OAuth for native apps (RFC 8252) with
/// PKCE: the app opens the server's /authorize page in the system browser,
/// and the page sends the browser back to the app with a one-time code that
/// only this request's verifier can trade for a session.
///
/// A phone takes the code on the `matinee:` URI its app registered. A desktop
/// listens on a loopback port and takes the code on `http://127.0.0.1:<port>/`,
/// which the server accepts too, without registering a URI scheme or linking a
/// webview.
final class BrowserSignIn {
  const BrowserSignIn._({
    required this.state,
    required this.verifier,
    required this.challenge,
  });

  /// Makes a request from [random], which is secure unless a test says so.
  factory BrowserSignIn.create([Random? random]) {
    final source = random ?? Random.secure();
    // 64 bytes make 86 characters, inside RFC 7636's 43 to 128.
    final verifier = _randomString(source, 64);
    return BrowserSignIn._(
      state: _randomString(source, 24),
      verifier: verifier,
      challenge: challengeOf(verifier),
    );
  }

  /// The scheme, host, and path the mobile apps register, and the server
  /// accepts: any `matinee:` URI.
  static const redirectUri = 'matinee://auth/callback';
  static const callbackScheme = 'matinee';

  /// The loopback redirect a desktop uses, RFC 8252's other way: the server
  /// accepts an `http` URL on a loopback host, any port.
  static Uri loopbackRedirect(int port) =>
      Uri(scheme: 'http', host: '127.0.0.1', port: port, path: '/');

  /// Whether [uri] is a loopback redirect any port would make.
  static bool isLoopbackRedirect(Uri uri) =>
      uri.scheme == 'http' &&
      (uri.host == '127.0.0.1' || uri.host == 'localhost') &&
      uri.hasPort;

  /// What the browser sends back, to tell this request's answer from another.
  final String state;

  /// What only this app knows, to trade the code for a session.
  final String verifier;

  /// The base64url SHA-256 of [verifier], which the page remembers.
  final String challenge;

  /// RFC 7636's S256 challenge for [verifier].
  static String challengeOf(String verifier) =>
      _base64Url(sha256.convert(utf8.encode(verifier)).bytes);

  static String _base64Url(List<int> bytes) =>
      base64Url.encode(bytes).replaceAll('=', '');

  static String _randomString(Random random, int bytes) =>
      _base64Url([for (var i = 0; i < bytes; i++) random.nextInt(256)]);

  /// Whether [uri] is the redirect the mobile apps register.
  static bool isCallback(Uri uri) =>
      uri.scheme == callbackScheme &&
      uri.host == 'auth' &&
      uri.path == '/callback';
}

/// Opens the sign-in page in the system browser and waits for the page to
/// send the browser back to the app.
abstract class WebAuthenticator {
  const WebAuthenticator();

  /// Opens the page [authorize] makes for the redirect this sign-in will
  /// come back on, and answers with what the browser sent back, or null when
  /// the person closed it.
  Future<Uri?> authenticate(Uri Function(Uri redirectUri) authorize);

  /// Whether [uri] is the redirect this authenticator asked for.
  bool isCallback(Uri uri) => true;
}

/// [WebAuthenticator] over flutter_web_auth_2: a Custom Tab or Auth Tab on
/// Android, or ASWebAuthenticationSession on iOS.
final class PlatformWebAuthenticator extends WebAuthenticator {
  const PlatformWebAuthenticator();

  @override
  bool isCallback(Uri uri) => BrowserSignIn.isCallback(uri);

  @override
  Future<Uri?> authenticate(Uri Function(Uri redirectUri) authorize) async {
    try {
      final result = await FlutterWebAuth2.authenticate(
        url: authorize(Uri.parse(BrowserSignIn.redirectUri)).toString(),
        callbackUrlScheme: BrowserSignIn.callbackScheme,
      );
      return Uri.parse(result);
    } on PlatformException catch (error) {
      if (error.code == 'CANCELED') return null;
      rethrow;
    }
  }
}

/// Where the sign-in is listening, for the screen to offer when a browser
/// can't open: the person can open it on another device, and the loopback
/// answer still comes back here.
final signInFallbackProvider = NotifierProvider<SignInFallback, Uri?>(
  SignInFallback.new,
);

final class SignInFallback extends Notifier<Uri?> {
  @override
  Uri? build() => null;

  void set(Uri? url) => state = url;
}

/// The browser sign-in of a desktop: a loopback server, and the system's
/// browser. Nothing links a webview.
final class DesktopWebAuthenticator extends WebAuthenticator {
  DesktopWebAuthenticator({
    Future<HttpServer> Function()? bind,
    Future<bool> Function(Uri url)? open,
    Future<String> Function()? landingPage,
    this._onListening,
    this.timeout = const Duration(minutes: 5),
  }) : _bind = bind ?? _bindLoopback,
       _open = open ?? _openInBrowser,
       _landingPage = landingPage ?? _defaultLandingPage;

  final Future<HttpServer> Function() _bind;
  final Future<bool> Function(Uri url) _open;
  final Future<String> Function() _landingPage;
  final void Function(Uri? listening)? _onListening;
  final Duration timeout;

  Uri? _redirect;

  @override
  bool isCallback(Uri uri) {
    final redirect = _redirect;
    return redirect != null &&
        uri.scheme == redirect.scheme &&
        uri.host == redirect.host &&
        uri.port == redirect.port;
  }

  @override
  Future<Uri?> authenticate(Uri Function(Uri redirectUri) authorize) async {
    final server = await _bind();
    final redirect = BrowserSignIn.loopbackRedirect(server.port);
    _redirect = redirect;
    _onListening?.call(null);
    try {
      final page = authorize(redirect);
      final opened = await _open(page);
      if (!opened) {
        // A normal error for the screen, and the address for whoever can
        // open one elsewhere. The server keeps listening, since the answer
        // can still come.
        _onListening?.call(page);
        debugPrint('SignIn: no browser opened. Open $page to sign in.');
      }
      return await _wait(server, redirect);
    } finally {
      _onListening?.call(null);
      await server.close(force: true);
    }
  }

  Future<Uri?> _wait(HttpServer server, Uri redirect) {
    final completer = Completer<Uri?>();
    late final StreamSubscription<HttpRequest> requests;
    final timer = Timer(timeout, () {
      if (!completer.isCompleted) completer.complete(null);
    });
    requests = server.listen((request) async {
      // A browser may ask for a favicon; only the redirect is the answer.
      if (request.uri.path != redirect.path) {
        request.response.statusCode = HttpStatus.notFound;
        await request.response.close();
        return;
      }
      final page = await _landingPage();
      request.response
        ..statusCode = HttpStatus.ok
        ..headers.contentType = ContentType.html
        ..headers.set(HttpHeaders.cacheControlHeader, 'no-store')
        ..write(page);
      await request.response.close();
      if (!completer.isCompleted) completer.complete(request.requestedUri);
    });
    return completer.future.whenComplete(() async {
      timer.cancel();
      await requests.cancel();
    });
  }

  static Future<HttpServer> _bindLoopback() =>
      HttpServer.bind(InternetAddress.loopbackIPv4, 0);

  static Future<bool> _openInBrowser(Uri url) async {
    try {
      return await launchUrl(url, mode: LaunchMode.externalApplication);
    } on Object {
      return false;
    }
  }

  static Future<String> _defaultLandingPage() async =>
      signInLandingPage(appWords());
}

/// The page the browser lands on after the loopback redirect, in the app's
/// language: it says the sign-in came through and the tab can close.
String signInLandingPage(AppLocalizations words) =>
    '''
<!DOCTYPE html>
<html lang="${words.localeName}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${_escape(words.signinBrowserDoneTitle)}</title>
<style>
  html, body { margin: 0; height: 100%; }
  body {
    display: flex; align-items: center; justify-content: center;
    background: #0f0f11; color: #fafafa;
    font-family: system-ui, sans-serif; text-align: center;
  }
  main { padding: 2rem; max-width: 32rem; }
  h1 { font-size: 1.5rem; font-weight: 600; margin: 0 0 .75rem; }
  p { margin: 0; color: #a1a1aa; font-size: 1rem; }
</style>
</head>
<body>
<main>
<h1>${_escape(words.signinBrowserDoneTitle)}</h1>
<p>${_escape(words.signinBrowserDone)}</p>
</main>
</body>
</html>
''';

String _escape(String text) => text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
