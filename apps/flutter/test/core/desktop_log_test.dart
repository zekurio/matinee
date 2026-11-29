import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/core/app_log.dart';
import 'package:matinee/core/desktop_log.dart';

void main() {
  test('debugPrint lines come back in logcat\'s shape', () {
    installDesktopLog();
    debugPrint('one');
    debugPrint('two\nthree');

    final lines = desktopLogLines(3);
    expect(lines, hasLength(3));
    expect(lines.map((line) => line.endsWith('one')), contains(isTrue));
    for (final line in lines) {
      expect(
        formatLogLine(line, const KnownValues()),
        isNotNull,
        reason: '$line should read as a logcat line',
      );
    }
    expect(desktopLogLines(0), isEmpty);
  });
}
