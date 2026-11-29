#ifndef RUNNER_FLUTTER_WINDOW_H_
#define RUNNER_FLUTTER_WINDOW_H_

#include <flutter/dart_project.h>
#include <flutter/flutter_view_controller.h>

#include <memory>

#include "mpv_video.h"
#include "system_dialogs.h"
#include "win32_window.h"
#include "window_mode.h"

// A window that hosts the Flutter view and desktop platform channels.
class FlutterWindow : public Win32Window {
 public:
  // Creates a new FlutterWindow hosting a Flutter view running |project|.
  explicit FlutterWindow(const flutter::DartProject& project);
  virtual ~FlutterWindow();

 protected:
  // Win32Window:
  bool OnCreate() override;
  void OnDestroy() override;
  LRESULT MessageHandler(HWND window, UINT const message, WPARAM const wparam,
                         LPARAM const lparam) noexcept override;

 private:
  // The project to run.
  flutter::DartProject project_;

  // The Flutter instance hosted by this window.
  std::unique_ptr<flutter::FlutterViewController> flutter_controller_;

  // Native desktop bridges owned for the lifetime of the Flutter engine.
  std::unique_ptr<WindowModeChannel> window_mode_;
  std::unique_ptr<MpvVideoChannel> mpv_video_;
  std::unique_ptr<SystemDialogsChannel> system_dialogs_;
};

#endif  // RUNNER_FLUTTER_WINDOW_H_
