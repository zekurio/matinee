import 'package:flutter/services.dart';

/// Native window fullscreen control for the Linux and Windows runners
/// (`linux/runner/window_mode.cc` and `windows/runner/window_mode.cpp`).
/// Android, iOS, and macOS handle fullscreen through `PlayerApi.setFullscreen`.
abstract final class WindowMode {
  static const _channel = MethodChannel('matinee/window');

  /// Fills the screen, or gives the window back its previous size.
  static Future<void> setFullscreen(bool fullscreen) async {
    try {
      await _channel.invokeMethod<void>('setFullscreen', fullscreen);
    } on MissingPluginException {
      // Platform uses Pigeon or has no fullscreen bridge.
    } on PlatformException {
      // A window manager that refused leaves the window as it was.
    }
  }

  /// Whether the window is currently full screen.
  static Future<bool> isFullscreen() async {
    try {
      return await _channel.invokeMethod<bool>('isFullscreen') ?? false;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }
}
