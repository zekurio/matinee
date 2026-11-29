#ifndef RUNNER_WINDOW_MODE_H_
#define RUNNER_WINDOW_MODE_H_

#include <flutter/binary_messenger.h>
#include <flutter/encodable_value.h>
#include <flutter/method_channel.h>
#include <windows.h>

#include <memory>

// Native fullscreen toggle for the Windows runner, answering Dart's
// `matinee/window` method channel (`setFullscreen`, `isFullscreen`).
class WindowModeChannel {
 public:
  WindowModeChannel(HWND window, flutter::BinaryMessenger* messenger);
  ~WindowModeChannel();

  WindowModeChannel(const WindowModeChannel&) = delete;
  WindowModeChannel& operator=(const WindowModeChannel&) = delete;

 private:
  void SetFullscreen(bool fullscreen);

  HWND window_;
  bool fullscreen_ = false;
  LONG_PTR saved_style_ = 0;
  WINDOWPLACEMENT saved_placement_{};
  std::unique_ptr<flutter::MethodChannel<flutter::EncodableValue>> channel_;
};

#endif  // RUNNER_WINDOW_MODE_H_
