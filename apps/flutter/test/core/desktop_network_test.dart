import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/core/desktop_display_names.dart';
import 'package:matinee/core/desktop_network.dart';
import 'package:matinee/platform/device.g.dart' show DisplayNameKind;

void main() {
  test('language names come in the app\'s language', () {
    expect(
      desktopDisplayNames(
        ['de', 'fr', 'pt-BR', 'xx'],
        DisplayNameKind.language,
        'en',
      ),
      {'de': 'German', 'fr': 'French', 'pt-BR': 'Portuguese (Brazil)'},
    );
    expect(
      desktopDisplayNames(
        ['de', 'fr', 'ja'],
        DisplayNameKind.language,
        'de-DE',
      ),
      {'de': 'Deutsch', 'fr': 'Französisch', 'ja': 'Japanisch'},
    );
  });

  test('a regional language falls back to its language', () {
    expect(desktopDisplayNames(['de-AT'], DisplayNameKind.language, 'en'), {
      'de-AT': 'German',
    });
  });

  test('country names come in the app\'s language', () {
    expect(
      desktopDisplayNames(['US', 'DE', 'ZZ'], DisplayNameKind.region, 'en'),
      {'US': 'United States', 'DE': 'Germany'},
    );
    expect(desktopDisplayNames(['US', 'DE'], DisplayNameKind.region, 'de'), {
      'US': 'Vereinigte Staaten',
      'DE': 'Deutschland',
    });
  });

  test('a language the app doesn\'t ship has no names', () {
    expect(
      desktopDisplayNames(['de'], DisplayNameKind.language, 'fr'),
      isEmpty,
    );
  });

  test('a broadcast address is the network\'s last one', () {
    expect(
      broadcastAddressOf(InternetAddress('192.168.1.42'), 24)?.address,
      '192.168.1.255',
    );
    expect(
      broadcastAddressOf(InternetAddress('10.1.2.3'), 12)?.address,
      '10.15.255.255',
    );
    expect(
      broadcastAddressOf(InternetAddress('172.16.5.4'), 16)?.address,
      '172.16.255.255',
    );
    expect(broadcastAddressOf(InternetAddress('::1'), 24), isNull);
  });

  test('a private address without a netmask is assumed to be a /24', () {
    expect(isPrivateIpv4(InternetAddress('192.168.0.2')), isTrue);
    expect(isPrivateIpv4(InternetAddress('10.3.4.5')), isTrue);
    expect(isPrivateIpv4(InternetAddress('172.20.0.1')), isTrue);
    expect(isPrivateIpv4(InternetAddress('172.32.0.1')), isFalse);
    expect(isPrivateIpv4(InternetAddress('8.8.8.8')), isFalse);
  });
}
