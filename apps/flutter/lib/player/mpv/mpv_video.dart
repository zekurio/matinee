import 'package:flutter/services.dart';

/// The desktop runner's video texture, which owns mpv's render context on
/// Linux (`FlTextureGL`) and Windows (`FlutterDesktopTextureRegistrar`).
final class MpvVideo {
  static const MethodChannel _channel = MethodChannel('matinee/mpv_video');

  /// Registers a texture for [handle] at [width] by [height] physical pixels.
  static Future<int> create({
    required int handle,
    required int width,
    required int height,
  }) async {
    final id = await _channel.invokeMethod<int>('create', {
      'handle': handle,
      'width': width,
      'height': height,
    });
    if (id == null) {
      throw PlatformException(
        code: 'texture',
        message: 'The runner created no video texture.',
      );
    }
    return id;
  }

  /// Draws the picture at the size of the widget showing it.
  static Future<void> resize(int textureId, int width, int height) =>
      _channel.invokeMethod<void>('resize', {
        'texture': textureId,
        'width': width,
        'height': height,
      });

  static Future<void> dispose(int textureId) =>
      _channel.invokeMethod<void>('dispose', {'texture': textureId});
}
