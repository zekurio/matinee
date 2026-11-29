import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart' show Locale;
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/core/browser_sign_in.dart';
import 'package:matinee/l10n/app_localizations.dart';

void main() {
  test('the landing page is in the app\'s language', () {
    final page = signInLandingPage(lookupAppLocalizations(const Locale('de')));

    expect(page, contains('lang="de"'));
    expect(page, contains('Du kannst diesen Tab schließen'));
  });

  test('a loopback redirect is an http URL on 127.0.0.1', () {
    final redirect = BrowserSignIn.loopbackRedirect(43210);

    expect(redirect.scheme, 'http');
    expect(redirect.host, '127.0.0.1');
    expect(redirect.port, 43210);
    expect(redirect.path, '/');
    expect(BrowserSignIn.isLoopbackRedirect(redirect), isTrue);
    expect(
      BrowserSignIn.isLoopbackRedirect(Uri.parse('https://127.0.0.1:43210/')),
      isFalse,
    );
    expect(
      BrowserSignIn.isLoopbackRedirect(Uri.parse('http://example.com:43210/')),
      isFalse,
    );
  });

  test(
    'the desktop authenticator serves the redirect on its own port',
    () async {
      final opened = Completer<Uri>();
      late Uri redirect;
      final listening = <Uri?>[];
      final auth = DesktopWebAuthenticator(
        landingPage: () async => '<html>ok</html>',
        open: (url) async {
          opened.complete(url);
          // No browser here: the address is shown instead.
          return false;
        },
        onListening: listening.add,
        timeout: const Duration(seconds: 10),
      );

      final answer = auth.authenticate((uri) {
        redirect = uri;
        return Uri.parse('http://server.test:8420/authorize?x=1');
      });

      final page = await opened.future;
      expect(page, Uri.parse('http://server.test:8420/authorize?x=1'));
      expect(BrowserSignIn.isLoopbackRedirect(redirect), isTrue);
      expect(auth.isCallback(redirect), isTrue);
      expect(
        auth.isCallback(redirect.replace(port: redirect.port + 1)),
        isFalse,
      );
      // The screen hears the address while the server still listens.
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(listening, [null, page]);

      final client = HttpClient();
      try {
        final request = await client.getUrl(redirect);
        final response = await request.close();
        expect(response.statusCode, 200);
        expect(response.headers.contentType?.mimeType, 'text/html');
        expect(
          await response.transform(utf8.decoder).join(),
          '<html>ok</html>',
        );
      } finally {
        client.close(force: true);
      }

      expect(await answer.timeout(const Duration(seconds: 5)), redirect);
      expect(listening.last, isNull);
    },
  );

  test('a request for anything else is not the answer', () async {
    final opened = Completer<void>();
    late Uri redirect;
    final auth = DesktopWebAuthenticator(
      landingPage: () async => 'landed',
      open: (_) async {
        opened.complete();
        return true;
      },
      timeout: const Duration(seconds: 10),
    );
    final answer = auth.authenticate((uri) {
      redirect = uri;
      return Uri.parse('http://server.test/authorize');
    });
    await opened.future;

    final client = HttpClient();
    try {
      final request = await client.getUrl(
        redirect.replace(path: '/favicon.ico'),
      );
      final response = await request.close();
      expect(response.statusCode, 404);
      await response.drain<void>();

      final answerRequest = await client.getUrl(redirect);
      final answerResponse = await answerRequest.close();
      await answerResponse.drain<void>();
      expect(await answer.timeout(const Duration(seconds: 5)), redirect);
    } finally {
      client.close(force: true);
    }
  });
}
