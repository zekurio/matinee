#ifndef RUNNER_SYSTEM_DIALOGS_H_
#define RUNNER_SYSTEM_DIALOGS_H_

#include <flutter/binary_messenger.h>
#include <flutter/encodable_value.h>
#include <flutter/method_channel.h>
#include <windows.h>

#include <memory>

// Native file picker for the Windows runner on `io.github.zekurio.matinee/system`.
class SystemDialogsChannel {
 public:
  SystemDialogsChannel(HWND window, flutter::BinaryMessenger* messenger);
  ~SystemDialogsChannel();

  SystemDialogsChannel(const SystemDialogsChannel&) = delete;
  SystemDialogsChannel& operator=(const SystemDialogsChannel&) = delete;

 private:
  void PickImage(
      const flutter::EncodableValue* arguments,
      std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result);

  HWND window_;
  std::unique_ptr<flutter::MethodChannel<flutter::EncodableValue>> channel_;
};

#endif  // RUNNER_SYSTEM_DIALOGS_H_
