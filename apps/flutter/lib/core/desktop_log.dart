import 'dart:convert';
import 'dart:io' show Platform, pid;

import 'package:flutter/foundation.dart';

/// The app's own recent log, on Linux and Windows desktops.
///
/// logcat holds what an Android app writes, and OSLog holds Apple's; on Linux
/// and Windows a desktop app's output goes to the terminal it was started
/// from, which is nowhere once it's started from a launcher. [installDesktopLog]
/// keeps what [debugPrint] writes, in logcat's threadtime shape, so the app
/// log reads the same everywhere.
void installDesktopLog() {
  if (_installed) return;
  _installed = true;
  final previous = debugPrint;
  debugPrint = (String? message, {int? wrapWidth}) {
    previous(message, wrapWidth: wrapWidth);
    if (message == null) return;
    _record(message);
  };
  debugPrint('Matinee started on ${Platform.operatingSystem}');
}

var _installed = false;
final _lines = <String>[];
const _maxCaptured = 2000;

/// The latest [maxLines] of the app's log, oldest first.
List<String> desktopLogLines(int maxLines) => maxLines <= 0
    ? const []
    : _lines.length <= maxLines
    ? List.unmodifiable(_lines)
    : List.unmodifiable(_lines.sublist(_lines.length - maxLines));

void _record(String message) {
  final now = DateTime.now();
  for (final line in const LineSplitter().convert(message)) {
    _lines.add(_threadtime(now, line));
  }
  if (_lines.length > _maxCaptured) {
    _lines.removeRange(0, _lines.length - _maxCaptured);
  }
}

String _threadtime(DateTime now, String message) {
  String two(int value) => value.toString().padLeft(2, '0');
  final stamp =
      '${two(now.month)}-${two(now.day)} '
      '${two(now.hour)}:${two(now.minute)}:${two(now.second)}.'
      '${now.millisecond.toString().padLeft(3, '0')}';
  return '$stamp ${pid.toString().padLeft(5)} ${pid.toString().padLeft(5)} '
      'I Flutter: $message';
}
