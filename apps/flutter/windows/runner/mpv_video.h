#ifndef RUNNER_MPV_VIDEO_H_
#define RUNNER_MPV_VIDEO_H_

#include <flutter/encodable_value.h>
#include <flutter/flutter_engine.h>
#include <flutter/method_channel.h>
#include <flutter_texture_registrar.h>

#include <cstdint>
#include <memory>
#include <unordered_map>

// Windows video output for libmpv on `matinee/mpv_video`.
//
// Each session renders on a dedicated thread:
//   1. Primary path: WGL OpenGL context + WGL_NV_DX_interop2 rendering into a
//      shared ID3D11Texture2D handed to Flutter as a DXGI shared-handle GPU
//      surface texture.
//   2. Automatic fallback: mpv's software renderer (`MPV_RENDER_API_TYPE_SW`)
//      into a Flutter pixel-buffer texture when GPU interop is unavailable.
class MpvVideoChannel {
 public:
  explicit MpvVideoChannel(flutter::FlutterEngine* engine);
  ~MpvVideoChannel();

  MpvVideoChannel(const MpvVideoChannel&) = delete;
  MpvVideoChannel& operator=(const MpvVideoChannel&) = delete;

  // Stops and unregisters all active sessions before engine teardown.
  void DisposeAll();

 private:
  class Session;
  static void OnTextureUnregistered(void* user_data);

  void HandleCreate(
      const flutter::EncodableValue* arguments,
      std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result);
  void HandleResize(
      const flutter::EncodableValue* arguments,
      std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result);
  void HandleDispose(
      const flutter::EncodableValue* arguments,
      std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result);

  flutter::FlutterEngine* engine_;
  FlutterDesktopTextureRegistrarRef registrar_ = nullptr;
  std::unique_ptr<flutter::MethodChannel<flutter::EncodableValue>> channel_;
  std::unordered_map<int64_t, std::shared_ptr<Session>> sessions_;
};

#endif  // RUNNER_MPV_VIDEO_H_
