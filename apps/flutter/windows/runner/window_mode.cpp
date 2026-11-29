#include "window_mode.h"

#include <flutter/standard_method_codec.h>

#include <variant>

namespace {

constexpr char kChannelName[] = "matinee/window";

}  // namespace

WindowModeChannel::WindowModeChannel(HWND window,
                                     flutter::BinaryMessenger* messenger)
    : window_(window) {
  saved_placement_.length = sizeof(WINDOWPLACEMENT);
  channel_ = std::make_unique<flutter::MethodChannel<flutter::EncodableValue>>(
      messenger, kChannelName, &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler(
      [this](const flutter::MethodCall<flutter::EncodableValue>& call,
             std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>>
                 result) {
        if (call.method_name() == "setFullscreen") {
          const auto* args = call.arguments();
          const auto* enabled =
              args == nullptr ? nullptr : std::get_if<bool>(args);
          if (enabled == nullptr) {
            result->Error("bad-args", "setFullscreen takes a bool");
            return;
          }
          SetFullscreen(*enabled);
          result->Success();
          return;
        }
        if (call.method_name() == "isFullscreen") {
          result->Success(flutter::EncodableValue(fullscreen_));
          return;
        }
        result->NotImplemented();
      });
}

WindowModeChannel::~WindowModeChannel() {
  if (channel_) {
    channel_->SetMethodCallHandler(nullptr);
  }
}

void WindowModeChannel::SetFullscreen(bool fullscreen) {
  if (window_ == nullptr || fullscreen == fullscreen_) {
    return;
  }

  if (fullscreen) {
    saved_placement_.length = sizeof(WINDOWPLACEMENT);
    ::GetWindowPlacement(window_, &saved_placement_);
    saved_style_ = ::GetWindowLongPtr(window_, GWL_STYLE);

    MONITORINFO monitor_info{};
    monitor_info.cbSize = sizeof(MONITORINFO);
    HMONITOR monitor = ::MonitorFromWindow(window_, MONITOR_DEFAULTTOPRIMARY);
    if (::GetMonitorInfo(monitor, &monitor_info)) {
      ::SetWindowLongPtr(window_, GWL_STYLE,
                         saved_style_ & ~static_cast<LONG_PTR>(WS_OVERLAPPEDWINDOW));
      const RECT& rect = monitor_info.rcMonitor;
      ::SetWindowPos(window_, HWND_TOP, rect.left, rect.top,
                     rect.right - rect.left, rect.bottom - rect.top,
                     SWP_NOOWNERZORDER | SWP_FRAMECHANGED);
      fullscreen_ = true;
    }
    return;
  }

  ::SetWindowLongPtr(window_, GWL_STYLE, saved_style_);
  ::SetWindowPlacement(window_, &saved_placement_);
  ::SetWindowPos(window_, nullptr, 0, 0, 0, 0,
                 SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER |
                     SWP_FRAMECHANGED);
  fullscreen_ = false;
}
