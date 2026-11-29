#include "system_dialogs.h"

#include <flutter/standard_method_codec.h>
#include <knownfolders.h>
#include <shobjidl.h>

#include <algorithm>
#include <cstdint>
#include <cwctype>
#include <string>
#include <variant>
#include <vector>

namespace {

constexpr char kChannelName[] = "io.github.zekurio.matinee/system";
constexpr uint64_t kMaxRead = 64ULL * 1024ULL * 1024ULL;

template <typename T>
class ComPtr {
 public:
  ComPtr() = default;
  ~ComPtr() { Reset(); }

  ComPtr(const ComPtr&) = delete;
  ComPtr& operator=(const ComPtr&) = delete;

  T** Put() {
    Reset();
    return &ptr_;
  }
  T* Get() const { return ptr_; }
  T* operator->() const { return ptr_; }
  explicit operator bool() const { return ptr_ != nullptr; }

  void Reset() {
    if (ptr_ != nullptr) {
      ptr_->Release();
      ptr_ = nullptr;
    }
  }

 private:
  T* ptr_ = nullptr;
};

struct CoTaskMemDeleter {
  void operator()(wchar_t* ptr) const {
    if (ptr != nullptr) {
      ::CoTaskMemFree(ptr);
    }
  }
};

std::wstring Utf16FromUtf8(const std::string& utf8) {
  if (utf8.empty()) {
    return {};
  }
  const int length = ::MultiByteToWideChar(
      CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()), nullptr, 0);
  if (length <= 0) {
    return {};
  }
  std::wstring out(static_cast<size_t>(length), L'\0');
  ::MultiByteToWideChar(CP_UTF8, 0, utf8.data(), static_cast<int>(utf8.size()),
                        out.data(), length);
  return out;
}

const std::string* MapString(const flutter::EncodableMap& map,
                             const char* key) {
  const auto it = map.find(flutter::EncodableValue(key));
  if (it == map.end()) {
    return nullptr;
  }
  return std::get_if<std::string>(&it->second);
}

uint64_t MapUint(const flutter::EncodableMap& map, const char* key) {
  const auto it = map.find(flutter::EncodableValue(key));
  if (it == map.end()) {
    return 0;
  }
  if (const auto* i32 = std::get_if<int32_t>(&it->second)) {
    return *i32 < 0 ? 0 : static_cast<uint64_t>(*i32);
  }
  if (const auto* i64 = std::get_if<int64_t>(&it->second)) {
    return *i64 < 0 ? 0 : static_cast<uint64_t>(*i64);
  }
  return 0;
}

const char* MimeForPath(const std::wstring& path) {
  const size_t dot = path.find_last_of(L'.');
  if (dot == std::wstring::npos || dot + 1 >= path.size()) {
    return nullptr;
  }
  std::wstring ext = path.substr(dot + 1);
  for (wchar_t& ch : ext) {
    ch = static_cast<wchar_t>(::towlower(ch));
  }
  if (ext == L"png") return "image/png";
  if (ext == L"jpg" || ext == L"jpeg") return "image/jpeg";
  if (ext == L"webp") return "image/webp";
  if (ext == L"gif") return "image/gif";
  if (ext == L"bmp") return "image/bmp";
  return nullptr;
}

bool ReadFileHead(const wchar_t* path, uint64_t max_bytes,
                  std::vector<uint8_t>* out) {
  HANDLE file =
      ::CreateFileW(path, GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                    FILE_ATTRIBUTE_NORMAL, nullptr);
  if (file == INVALID_HANDLE_VALUE) {
    return false;
  }
  const uint64_t cap = std::min<uint64_t>(
      max_bytes >= kMaxRead ? kMaxRead : max_bytes + 1, kMaxRead);
  out->clear();
  out->reserve(static_cast<size_t>(std::min<uint64_t>(cap, 1024ULL * 1024ULL)));

  constexpr DWORD kChunkSize = 64 * 1024;
  std::vector<uint8_t> chunk(kChunkSize);
  while (out->size() < cap) {
    const uint64_t remaining = cap - out->size();
    const DWORD to_read =
        static_cast<DWORD>(std::min<uint64_t>(remaining, kChunkSize));
    DWORD read = 0;
    if (!::ReadFile(file, chunk.data(), to_read, &read, nullptr)) {
      ::CloseHandle(file);
      return false;
    }
    if (read == 0) {
      break;
    }
    out->insert(out->end(), chunk.begin(), chunk.begin() + read);
  }
  ::CloseHandle(file);
  return true;
}

}  // namespace

SystemDialogsChannel::SystemDialogsChannel(HWND window,
                                           flutter::BinaryMessenger* messenger)
    : window_(window) {
  channel_ = std::make_unique<flutter::MethodChannel<flutter::EncodableValue>>(
      messenger, kChannelName, &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler(
      [this](const flutter::MethodCall<flutter::EncodableValue>& call,
             std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>>
                 result) {
        if (call.method_name() == "pickImage") {
          PickImage(call.arguments(), std::move(result));
          return;
        }
        result->NotImplemented();
      });
}

SystemDialogsChannel::~SystemDialogsChannel() {
  if (channel_) {
    channel_->SetMethodCallHandler(nullptr);
  }
}

void SystemDialogsChannel::PickImage(
    const flutter::EncodableValue* arguments,
    std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result) {
  std::wstring title = L"Choose an image";
  std::wstring filter_name = L"Images";
  uint64_t max_bytes = 0;
  if (arguments != nullptr) {
    if (const auto* map = std::get_if<flutter::EncodableMap>(arguments)) {
      if (const auto* raw_title = MapString(*map, "title")) {
        const std::wstring wide = Utf16FromUtf8(*raw_title);
        if (!wide.empty()) title = wide;
      }
      if (const auto* raw_filter = MapString(*map, "filterName")) {
        const std::wstring wide = Utf16FromUtf8(*raw_filter);
        if (!wide.empty()) filter_name = wide;
      }
      max_bytes = MapUint(*map, "maxBytes");
    }
  }

  ComPtr<IFileOpenDialog> dialog;
  if (FAILED(::CoCreateInstance(CLSID_FileOpenDialog, nullptr,
                                CLSCTX_INPROC_SERVER,
                                IID_PPV_ARGS(dialog.Put())))) {
    result->Success();
    return;
  }

  DWORD options = 0;
  if (SUCCEEDED(dialog->GetOptions(&options))) {
    dialog->SetOptions(options | FOS_FORCEFILESYSTEM | FOS_FILEMUSTEXIST |
                       FOS_PATHMUSTEXIST);
  }
  dialog->SetTitle(title.c_str());

  const COMDLG_FILTERSPEC filters[] = {
      {filter_name.c_str(), L"*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp"},
  };
  dialog->SetFileTypes(1, filters);
  dialog->SetFileTypeIndex(1);

  ComPtr<IShellItem> pictures;
  if (SUCCEEDED(::SHCreateItemInKnownFolder(FOLDERID_Pictures, 0, nullptr,
                                            IID_PPV_ARGS(pictures.Put())))) {
    dialog->SetDefaultFolder(pictures.Get());
  }

  const HRESULT show_hr = dialog->Show(window_);
  if (FAILED(show_hr)) {
    result->Success();
    return;
  }

  ComPtr<IShellItem> item;
  if (FAILED(dialog->GetResult(item.Put()))) {
    result->Success();
    return;
  }

  wchar_t* raw_path = nullptr;
  if (FAILED(item->GetDisplayName(SIGDN_FILESYSPATH, &raw_path)) ||
      raw_path == nullptr) {
    result->Success();
    return;
  }
  std::unique_ptr<wchar_t, CoTaskMemDeleter> path(raw_path);

  std::vector<uint8_t> bytes;
  if (!ReadFileHead(path.get(), max_bytes, &bytes)) {
    result->Error("read_failed", "The image couldn't be read.");
    return;
  }

  const char* mime = MimeForPath(std::wstring(path.get()));
  flutter::EncodableMap payload;
  payload[flutter::EncodableValue("type")] =
      mime == nullptr ? flutter::EncodableValue()
                      : flutter::EncodableValue(std::string(mime));
  payload[flutter::EncodableValue("bytes")] =
      flutter::EncodableValue(std::move(bytes));
  result->Success(flutter::EncodableValue(std::move(payload)));
}
