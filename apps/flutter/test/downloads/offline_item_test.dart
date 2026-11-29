import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/downloads/offline_item.dart';

import '../media/fixtures.dart';

void main() {
  test('a download kept before the server marked extras still reads', () {
    final item = itemJson('item-1')..remove('extra');
    final meta = DownloadMeta.decode(
      jsonEncode({
        'item': item,
        'audio': <Object?>[],
        'subtitles': <Object?>[],
      }),
    );
    expect(meta, isNotNull);
    expect(meta!.item.extra, isFalse);
  });

  test('a kept extra stays one', () {
    final item = itemJson('item-1')..['extra'] = true;
    final meta = DownloadMeta.decode(
      jsonEncode({
        'item': item,
        'audio': <Object?>[],
        'subtitles': <Object?>[],
      }),
    );
    expect(meta?.item.extra, isTrue);
  });
}
