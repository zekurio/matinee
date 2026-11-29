import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../platform/system.g.dart';
import 'app_words.dart';
import 'desktop_dialogs.dart';

export '../platform/system.g.dart' show PickedImage;

/// Picks one image from the device: [SystemApi.pickImage] on Android, iOS,
/// and macOS, and the runner's file dialog on Linux and Windows. Null when
/// the person backs out, or where the platform has no picker.
typedef ImagePicker = Future<PickedImage?> Function(int maxBytes);

/// The picker; tests answer with their own image.
final imagePickerProvider = Provider<ImagePicker>((ref) {
  if (defaultTargetPlatform == TargetPlatform.linux ||
      defaultTargetPlatform == TargetPlatform.windows) {
    return (maxBytes) async {
      final words = ref.read(appWordsProvider);
      try {
        return await pickImageOnDesktop(
          maxBytes,
          title: words.commonChooseImage,
          filterName: words.commonImages,
        );
      } on MissingPluginException {
        return null;
      } on PlatformException {
        return null;
      }
    };
  }
  return (maxBytes) async {
    try {
      return await SystemApi().pickImage(maxBytes);
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  };
});
