import 'package:flutter/services.dart';

import '../platform/system.g.dart';

/// Native file dialogs on Linux and Windows, over
/// `linux/runner/system_dialogs.cc` and `windows/runner/system_dialogs.cpp`.
/// Android, iOS, and macOS use [SystemApi] through Pigeon instead.
const _channel = MethodChannel('io.github.zekurio.matinee/system');

/// Opens the system's file chooser for one image, and answers with its
/// first [maxBytes] plus one, or null when the person backs out. On Linux the
/// GTK dialog goes through the desktop portal when the desktop has one; on
/// Windows it opens the standard COM file dialog.
Future<PickedImage?> pickImageOnDesktop(
  int maxBytes, {
  String? title,
  String? filterName,
}) async {
  final reply = await _channel.invokeMapMethod<String, Object?>('pickImage', {
    'maxBytes': maxBytes,
    'title': ?title,
    'filterName': ?filterName,
  });
  if (reply == null) return null;
  final type = reply['type'];
  final bytes = reply['bytes'];
  return PickedImage(
    type: type is String ? type : null,
    bytes: bytes is Uint8List ? bytes : null,
  );
}
