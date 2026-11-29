// The Windows video output: mpv's render API on a dedicated render thread,
// preferring WGL_NV_DX_interop2 + D3D11 shared textures (zero-copy GPU
// handover to Flutter's ANGLE engine) and falling back cleanly to mpv's
// software renderer into a Flutter pixel buffer when GPU interop isn't
// available (for example on WARP or virtualized GPUs).
#include "mpv_video.h"

#include <windows.h>

#include <GL/gl.h>
#include <d3d11.h>
#include <dxgi.h>
#include <flutter/standard_method_codec.h>
#include <flutter_plugin_registrar.h>
#include <mpv/client.h>
#include <mpv/render.h>
#include <mpv/render_gl.h>

#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <iterator>
#include <memory>
#include <mutex>
#include <optional>
#include <thread>
#include <utility>
#include <variant>
#include <vector>

namespace {

constexpr char kChannelName[] = "matinee/mpv_video";
constexpr wchar_t kGlHostClassName[] = L"MatineeMpvGlHost";
constexpr int kMinDimension = 1;
constexpr int kMaxDimension = 8192;

#ifndef GL_RGBA8
#define GL_RGBA8 0x8058
#endif
#ifndef GL_CLAMP_TO_EDGE
#define GL_CLAMP_TO_EDGE 0x812F
#endif
#ifndef GL_FRAMEBUFFER
#define GL_FRAMEBUFFER 0x8D40
#endif
#ifndef GL_COLOR_ATTACHMENT0
#define GL_COLOR_ATTACHMENT0 0x8CE0
#endif
#ifndef GL_FRAMEBUFFER_COMPLETE
#define GL_FRAMEBUFFER_COMPLETE 0x8CD5
#endif

constexpr int kWglContextMajorVersionArb = 0x2091;
constexpr int kWglContextMinorVersionArb = 0x2092;
constexpr int kWglContextProfileMaskArb = 0x9126;
constexpr int kWglContextCoreProfileBitArb = 0x00000001;
constexpr GLenum kWglAccessReadWriteNv = 0x0001;

// Dynamically resolved libmpv render API symbols so the runner needs no
// MSVC import library alongside libmpv-2.dll.
struct MpvRenderApi {
  using CreateFn = int (*)(mpv_render_context**, mpv_handle*,
                           mpv_render_param*);
  using SetUpdateCallbackFn = void (*)(mpv_render_context*,
                                       mpv_render_update_fn, void*);
  using RenderFn = int (*)(mpv_render_context*, mpv_render_param*);
  using FreeFn = void (*)(mpv_render_context*);

  CreateFn create = nullptr;
  SetUpdateCallbackFn set_update_callback = nullptr;
  RenderFn render = nullptr;
  FreeFn free = nullptr;

  bool loaded() const {
    return create != nullptr && set_update_callback != nullptr &&
           render != nullptr && free != nullptr;
  }
};

const MpvRenderApi* LoadMpvRenderApi() {
  static MpvRenderApi api;
  static std::once_flag once;
  std::call_once(once, []() {
    HMODULE module = ::GetModuleHandleW(L"libmpv-2.dll");
    if (module == nullptr) {
      module = ::LoadLibraryW(L"libmpv-2.dll");
    }
    if (module == nullptr) {
      return;
    }
    api.create = reinterpret_cast<MpvRenderApi::CreateFn>(
        ::GetProcAddress(module, "mpv_render_context_create"));
    api.set_update_callback =
        reinterpret_cast<MpvRenderApi::SetUpdateCallbackFn>(::GetProcAddress(
            module, "mpv_render_context_set_update_callback"));
    api.render = reinterpret_cast<MpvRenderApi::RenderFn>(
        ::GetProcAddress(module, "mpv_render_context_render"));
    api.free = reinterpret_cast<MpvRenderApi::FreeFn>(
        ::GetProcAddress(module, "mpv_render_context_free"));
  });
  return api.loaded() ? &api : nullptr;
}

using PfnGlGenFramebuffers = void(APIENTRY*)(GLsizei, GLuint*);
using PfnGlDeleteFramebuffers = void(APIENTRY*)(GLsizei, const GLuint*);
using PfnGlBindFramebuffer = void(APIENTRY*)(GLenum, GLuint);
using PfnGlFramebufferTexture2D = void(APIENTRY*)(GLenum, GLenum, GLenum,
                                                  GLuint, GLint);
using PfnGlCheckFramebufferStatus = GLenum(APIENTRY*)(GLenum);
using PfnWglCreateContextAttribsArb = HGLRC(WINAPI*)(HDC, HGLRC, const int*);
using PfnWglDxOpenDeviceNv = HANDLE(WINAPI*)(void*);
using PfnWglDxCloseDeviceNv = BOOL(WINAPI*)(HANDLE);
using PfnWglDxRegisterObjectNv = HANDLE(WINAPI*)(HANDLE, void*, GLuint, GLenum,
                                                 GLenum);
using PfnWglDxUnregisterObjectNv = BOOL(WINAPI*)(HANDLE, HANDLE);
using PfnWglDxLockObjectsNv = BOOL(WINAPI*)(HANDLE, GLint, HANDLE*);
using PfnWglDxUnlockObjectsNv = BOOL(WINAPI*)(HANDLE, GLint, HANDLE*);

struct GlProcs {
  PfnGlGenFramebuffers gen_framebuffers = nullptr;
  PfnGlDeleteFramebuffers delete_framebuffers = nullptr;
  PfnGlBindFramebuffer bind_framebuffer = nullptr;
  PfnGlFramebufferTexture2D framebuffer_texture_2d = nullptr;
  PfnGlCheckFramebufferStatus check_framebuffer_status = nullptr;
  PfnWglDxOpenDeviceNv dx_open_device = nullptr;
  PfnWglDxCloseDeviceNv dx_close_device = nullptr;
  PfnWglDxRegisterObjectNv dx_register_object = nullptr;
  PfnWglDxUnregisterObjectNv dx_unregister_object = nullptr;
  PfnWglDxLockObjectsNv dx_lock_objects = nullptr;
  PfnWglDxUnlockObjectsNv dx_unlock_objects = nullptr;

  bool complete() const {
    return gen_framebuffers != nullptr && delete_framebuffers != nullptr &&
           bind_framebuffer != nullptr && framebuffer_texture_2d != nullptr &&
           check_framebuffer_status != nullptr && dx_open_device != nullptr &&
           dx_close_device != nullptr && dx_register_object != nullptr &&
           dx_unregister_object != nullptr && dx_lock_objects != nullptr &&
           dx_unlock_objects != nullptr;
  }
};

void* GetGlProcAddress(void* /*ctx*/, const char* name) {
  PROC proc = ::wglGetProcAddress(name);
  // WGL returns 0, 1, 2, 3, or -1 for missing extensions.
  const auto addr = reinterpret_cast<intptr_t>(proc);
  if (addr != 0 && addr != 1 && addr != 2 && addr != 3 && addr != -1) {
    return reinterpret_cast<void*>(proc);
  }
  static HMODULE opengl32 = ::GetModuleHandleW(L"opengl32.dll");
  if (opengl32 == nullptr) {
    opengl32 = ::LoadLibraryW(L"opengl32.dll");
  }
  return opengl32 == nullptr
             ? nullptr
             : reinterpret_cast<void*>(::GetProcAddress(opengl32, name));
}

void EnsureGlHostClassRegistered() {
  static std::once_flag once;
  std::call_once(once, []() {
    WNDCLASSW wc{};
    wc.style = CS_OWNDC;
    wc.lpfnWndProc = ::DefWindowProcW;
    wc.hInstance = ::GetModuleHandleW(nullptr);
    wc.lpszClassName = kGlHostClassName;
    ::RegisterClassW(&wc);
  });
}

std::optional<int64_t> MapInt64(const flutter::EncodableValue* arguments,
                                const char* key) {
  if (arguments == nullptr) {
    return std::nullopt;
  }
  const auto* map = std::get_if<flutter::EncodableMap>(arguments);
  if (map == nullptr) {
    return std::nullopt;
  }
  const auto it = map->find(flutter::EncodableValue(key));
  if (it == map->end()) {
    return std::nullopt;
  }
  if (const auto* i32 = std::get_if<int32_t>(&it->second)) {
    return static_cast<int64_t>(*i32);
  }
  if (const auto* i64 = std::get_if<int64_t>(&it->second)) {
    return *i64;
  }
  return std::nullopt;
}

struct GpuSurfaceLease {
  FlutterDesktopGpuSurfaceDescriptor descriptor{};
  ID3D11Texture2D* texture = nullptr;
};

void ReleaseGpuSurfaceLease(void* context) {
  auto* lease = static_cast<GpuSurfaceLease*>(context);
  if (lease != nullptr) {
    if (lease->texture != nullptr) {
      lease->texture->Release();
    }
    delete lease;
  }
}

struct PixelFrame {
  std::vector<uint8_t> pixels;
  size_t width = 0;
  size_t height = 0;
};

struct PixelBufferLease {
  FlutterDesktopPixelBuffer buffer{};
  std::shared_ptr<PixelFrame> frame;
};

void ReleasePixelBufferLease(void* context) {
  delete static_cast<PixelBufferLease*>(context);
}

}  // namespace

class MpvVideoChannel::Session {
 public:
  enum class Backend {
    kNone,
    kDxgiOpenGl,
    kSoftware,
  };

  Session(FlutterDesktopTextureRegistrarRef registrar,
          const MpvRenderApi* api,
          mpv_handle* mpv,
          IDXGIAdapter* adapter,
          int width,
          int height)
      : registrar_(registrar),
        api_(api),
        mpv_(mpv),
        adapter_(adapter),
        requested_width_(std::clamp(width, kMinDimension, kMaxDimension)),
        requested_height_(std::clamp(height, kMinDimension, kMaxDimension)) {
    if (adapter_ != nullptr) {
      adapter_->AddRef();
    }
  }

  ~Session() {
    Stop();
    if (adapter_ != nullptr) {
      adapter_->Release();
      adapter_ = nullptr;
    }
  }

  bool Start() {
    thread_ = std::thread([this]() { RenderLoop(); });
    std::unique_lock<std::mutex> lock(queue_mutex_);
    queue_cv_.wait(lock, [this]() { return setup_done_; });
    return setup_ok_;
  }

  Backend backend() const { return backend_; }

  void SetTextureId(int64_t texture_id) {
    texture_id_.store(texture_id, std::memory_order_release);
    MarkFrameAvailable();
  }

  void Resize(int width, int height) {
    if (width <= 0 || height <= 0) {
      return;
    }
    {
      std::lock_guard<std::mutex> lock(render_mutex_);
      requested_width_ = std::clamp(width, kMinDimension, kMaxDimension);
      requested_height_ = std::clamp(height, kMinDimension, kMaxDimension);
    }
    {
      std::lock_guard<std::mutex> lock(queue_mutex_);
      if (!quit_ && setup_ok_) {
        pending_ = true;
        queue_cv_.notify_one();
      }
    }
  }

  void Stop() {
    if (!destroyed_.exchange(true, std::memory_order_acq_rel)) {
      {
        std::lock_guard<std::mutex> lock(queue_mutex_);
        quit_ = true;
      }
      queue_cv_.notify_all();
    }
    if (thread_.joinable()) {
      thread_.join();
    }
  }

  static const FlutterDesktopGpuSurfaceDescriptor* GpuSurfaceCallback(
      size_t /*width*/, size_t /*height*/, void* user_data) {
    auto* self = static_cast<Session*>(user_data);
    return self->AcquireGpuSurface();
  }

  static const FlutterDesktopPixelBuffer* PixelBufferCallback(
      size_t /*width*/, size_t /*height*/, void* user_data) {
    auto* self = static_cast<Session*>(user_data);
    return self->AcquirePixelBuffer();
  }

 private:
  static void UpdateCallback(void* data) {
    auto* self = static_cast<Session*>(data);
    if (self->destroyed_.load(std::memory_order_acquire)) {
      return;
    }
    std::lock_guard<std::mutex> lock(self->queue_mutex_);
    if (!self->quit_) {
      self->pending_ = true;
      self->queue_cv_.notify_one();
    }
  }

  void MarkFrameAvailable() {
    if (destroyed_.load(std::memory_order_acquire)) {
      return;
    }
    const int64_t id = texture_id_.load(std::memory_order_acquire);
    if (id >= 0 && registrar_ != nullptr) {
      FlutterDesktopTextureRegistrarMarkExternalTextureFrameAvailable(
          registrar_, id);
    }
  }

  const FlutterDesktopGpuSurfaceDescriptor* AcquireGpuSurface() {
    std::lock_guard<std::mutex> lock(render_mutex_);
    if (destroyed_.load(std::memory_order_acquire) ||
        d3d_texture_ == nullptr || shared_handle_ == nullptr || width_ <= 0 ||
        height_ <= 0) {
      return nullptr;
    }
    auto* lease = new GpuSurfaceLease();
    d3d_texture_->AddRef();
    lease->texture = d3d_texture_;
    lease->descriptor.struct_size = sizeof(FlutterDesktopGpuSurfaceDescriptor);
    lease->descriptor.handle = shared_handle_;
    lease->descriptor.width = static_cast<size_t>(width_);
    lease->descriptor.height = static_cast<size_t>(height_);
    lease->descriptor.visible_width = static_cast<size_t>(width_);
    lease->descriptor.visible_height = static_cast<size_t>(height_);
    lease->descriptor.format = kFlutterDesktopPixelFormatBGRA8888;
    lease->descriptor.release_callback = ReleaseGpuSurfaceLease;
    lease->descriptor.release_context = lease;
    return &lease->descriptor;
  }

  const FlutterDesktopPixelBuffer* AcquirePixelBuffer() {
    std::shared_ptr<PixelFrame> frame;
    {
      std::lock_guard<std::mutex> lock(render_mutex_);
      if (destroyed_.load(std::memory_order_acquire)) {
        return nullptr;
      }
      frame = front_frame_;
    }
    if (!frame || frame->pixels.empty() || frame->width == 0 ||
        frame->height == 0) {
      return nullptr;
    }
    auto* lease = new PixelBufferLease();
    lease->frame = std::move(frame);
    lease->buffer.buffer = lease->frame->pixels.data();
    lease->buffer.width = lease->frame->width;
    lease->buffer.height = lease->frame->height;
    lease->buffer.release_callback = ReleasePixelBufferLease;
    lease->buffer.release_context = lease;
    return &lease->buffer;
  }

  bool InitGpuBackend() {
    const D3D_FEATURE_LEVEL feature_levels[] = {
        D3D_FEATURE_LEVEL_11_1,
        D3D_FEATURE_LEVEL_11_0,
    };
    const D3D_DRIVER_TYPE driver_type =
        adapter_ != nullptr ? D3D_DRIVER_TYPE_UNKNOWN
                            : D3D_DRIVER_TYPE_HARDWARE;
    const HRESULT hr = ::D3D11CreateDevice(
        adapter_, driver_type, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
        feature_levels, static_cast<UINT>(std::size(feature_levels)),
        D3D11_SDK_VERSION, &d3d_device_, nullptr, &d3d_context_);
    if (FAILED(hr) || d3d_device_ == nullptr || d3d_context_ == nullptr) {
      return false;
    }

    EnsureGlHostClassRegistered();
    gl_hwnd_ = ::CreateWindowExW(0, kGlHostClassName, L"", WS_POPUP, 0, 0, 1, 1,
                                 nullptr, nullptr, ::GetModuleHandleW(nullptr),
                                 nullptr);
    if (gl_hwnd_ == nullptr) {
      return false;
    }
    gl_dc_ = ::GetDC(gl_hwnd_);
    if (gl_dc_ == nullptr) {
      return false;
    }

    PIXELFORMATDESCRIPTOR pfd{};
    pfd.nSize = sizeof(PIXELFORMATDESCRIPTOR);
    pfd.nVersion = 1;
    pfd.dwFlags = PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER;
    pfd.iPixelType = PFD_TYPE_RGBA;
    pfd.cColorBits = 32;
    pfd.cAlphaBits = 8;
    pfd.iLayerType = PFD_MAIN_PLANE;
    const int pixel_format = ::ChoosePixelFormat(gl_dc_, &pfd);
    if (pixel_format == 0 || !::SetPixelFormat(gl_dc_, pixel_format, &pfd)) {
      return false;
    }

    HGLRC legacy_ctx = ::wglCreateContext(gl_dc_);
    if (legacy_ctx == nullptr || !::wglMakeCurrent(gl_dc_, legacy_ctx)) {
      if (legacy_ctx != nullptr) {
        ::wglDeleteContext(legacy_ctx);
      }
      return false;
    }

    auto create_attribs = reinterpret_cast<PfnWglCreateContextAttribsArb>(
        ::wglGetProcAddress("wglCreateContextAttribsARB"));
    if (create_attribs != nullptr) {
      const int attribs[] = {
          kWglContextMajorVersionArb, 3,
          kWglContextMinorVersionArb, 3,
          kWglContextProfileMaskArb,  kWglContextCoreProfileBitArb,
          0,
      };
      HGLRC core_ctx = create_attribs(gl_dc_, nullptr, attribs);
      if (core_ctx != nullptr && ::wglMakeCurrent(gl_dc_, core_ctx)) {
        ::wglDeleteContext(legacy_ctx);
        gl_ctx_ = core_ctx;
      } else {
        if (core_ctx != nullptr) {
          ::wglDeleteContext(core_ctx);
        }
        ::wglMakeCurrent(gl_dc_, legacy_ctx);
        gl_ctx_ = legacy_ctx;
      }
    } else {
      gl_ctx_ = legacy_ctx;
    }

    gl_.gen_framebuffers = reinterpret_cast<PfnGlGenFramebuffers>(
        GetGlProcAddress(nullptr, "glGenFramebuffers"));
    gl_.delete_framebuffers = reinterpret_cast<PfnGlDeleteFramebuffers>(
        GetGlProcAddress(nullptr, "glDeleteFramebuffers"));
    gl_.bind_framebuffer = reinterpret_cast<PfnGlBindFramebuffer>(
        GetGlProcAddress(nullptr, "glBindFramebuffer"));
    gl_.framebuffer_texture_2d = reinterpret_cast<PfnGlFramebufferTexture2D>(
        GetGlProcAddress(nullptr, "glFramebufferTexture2D"));
    gl_.check_framebuffer_status =
        reinterpret_cast<PfnGlCheckFramebufferStatus>(
            GetGlProcAddress(nullptr, "glCheckFramebufferStatus"));
    gl_.dx_open_device = reinterpret_cast<PfnWglDxOpenDeviceNv>(
        ::wglGetProcAddress("wglDXOpenDeviceNV"));
    gl_.dx_close_device = reinterpret_cast<PfnWglDxCloseDeviceNv>(
        ::wglGetProcAddress("wglDXCloseDeviceNV"));
    gl_.dx_register_object = reinterpret_cast<PfnWglDxRegisterObjectNv>(
        ::wglGetProcAddress("wglDXRegisterObjectNV"));
    gl_.dx_unregister_object = reinterpret_cast<PfnWglDxUnregisterObjectNv>(
        ::wglGetProcAddress("wglDXUnregisterObjectNV"));
    gl_.dx_lock_objects = reinterpret_cast<PfnWglDxLockObjectsNv>(
        ::wglGetProcAddress("wglDXLockObjectsNV"));
    gl_.dx_unlock_objects = reinterpret_cast<PfnWglDxUnlockObjectsNv>(
        ::wglGetProcAddress("wglDXUnlockObjectsNV"));
    if (!gl_.complete()) {
      return false;
    }

    dx_interop_ = gl_.dx_open_device(d3d_device_);
    if (dx_interop_ == nullptr) {
      return false;
    }

    mpv_opengl_init_params init_params{};
    init_params.get_proc_address = GetGlProcAddress;
    init_params.get_proc_address_ctx = nullptr;

    mpv_render_param params[3]{};
    params[0].type = MPV_RENDER_PARAM_API_TYPE;
    params[0].data = const_cast<char*>(MPV_RENDER_API_TYPE_OPENGL);
    params[1].type = MPV_RENDER_PARAM_OPENGL_INIT_PARAMS;
    params[1].data = &init_params;
    params[2].type = MPV_RENDER_PARAM_INVALID;
    params[2].data = nullptr;

    if (api_->create(&render_context_, mpv_, params) < 0 ||
        render_context_ == nullptr) {
      render_context_ = nullptr;
      return false;
    }

    if (!EnsureGpuTarget(requested_width_, requested_height_)) {
      return false;
    }
    ::wglMakeCurrent(nullptr, nullptr);
    backend_ = Backend::kDxgiOpenGl;
    return true;
  }

  bool InitSoftwareBackend() {
    mpv_render_param params[2]{};
    params[0].type = MPV_RENDER_PARAM_API_TYPE;
    params[0].data = const_cast<char*>(MPV_RENDER_API_TYPE_SW);
    params[1].type = MPV_RENDER_PARAM_INVALID;
    params[1].data = nullptr;
    if (api_->create(&render_context_, mpv_, params) < 0 ||
        render_context_ == nullptr) {
      render_context_ = nullptr;
      return false;
    }
    auto initial = std::make_shared<PixelFrame>();
    initial->width = 1;
    initial->height = 1;
    initial->pixels = {0, 0, 0, 255};
    front_frame_ = std::move(initial);
    backend_ = Backend::kSoftware;
    return true;
  }

  void DestroyGpuTarget() {
    if (dx_object_ != nullptr && dx_interop_ != nullptr &&
        gl_.dx_unregister_object != nullptr) {
      gl_.dx_unregister_object(dx_interop_, dx_object_);
      dx_object_ = nullptr;
    }
    if (fbo_ != 0 && gl_.delete_framebuffers != nullptr) {
      gl_.delete_framebuffers(1, &fbo_);
      fbo_ = 0;
    }
    if (color_texture_ != 0) {
      ::glDeleteTextures(1, &color_texture_);
      color_texture_ = 0;
    }
    shared_handle_ = nullptr;
    if (d3d_texture_ != nullptr) {
      d3d_texture_->Release();
      d3d_texture_ = nullptr;
    }
    width_ = 0;
    height_ = 0;
  }

  // Must run on the render thread with gl_ctx_ current and render_mutex_ held.
  bool EnsureGpuTarget(int width, int height) {
    width = std::clamp(width, kMinDimension, kMaxDimension);
    height = std::clamp(height, kMinDimension, kMaxDimension);
    if (d3d_texture_ != nullptr && dx_object_ != nullptr && fbo_ != 0 &&
        width_ == width && height_ == height) {
      return true;
    }
    DestroyGpuTarget();

    D3D11_TEXTURE2D_DESC desc{};
    desc.Width = static_cast<UINT>(width);
    desc.Height = static_cast<UINT>(height);
    desc.MipLevels = 1;
    desc.ArraySize = 1;
    desc.Format = DXGI_FORMAT_B8G8R8A8_UNORM;
    desc.SampleDesc.Count = 1;
    desc.Usage = D3D11_USAGE_DEFAULT;
    desc.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE;
    desc.MiscFlags = D3D11_RESOURCE_MISC_SHARED;

    if (FAILED(d3d_device_->CreateTexture2D(&desc, nullptr, &d3d_texture_)) ||
        d3d_texture_ == nullptr) {
      return false;
    }

    IDXGIResource* dxgi_resource = nullptr;
    if (FAILED(d3d_texture_->QueryInterface(
            __uuidof(IDXGIResource),
            reinterpret_cast<void**>(&dxgi_resource))) ||
        dxgi_resource == nullptr) {
      DestroyGpuTarget();
      return false;
    }
    const HRESULT handle_hr = dxgi_resource->GetSharedHandle(&shared_handle_);
    dxgi_resource->Release();
    if (FAILED(handle_hr) || shared_handle_ == nullptr) {
      DestroyGpuTarget();
      return false;
    }

    ::glGenTextures(1, &color_texture_);
    ::glBindTexture(GL_TEXTURE_2D, color_texture_);
    ::glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    ::glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    ::glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    ::glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    ::glBindTexture(GL_TEXTURE_2D, 0);

    dx_object_ = gl_.dx_register_object(dx_interop_, d3d_texture_,
                                        color_texture_, GL_TEXTURE_2D,
                                        kWglAccessReadWriteNv);
    if (dx_object_ == nullptr) {
      DestroyGpuTarget();
      return false;
    }

    gl_.gen_framebuffers(1, &fbo_);
    if (!gl_.dx_lock_objects(dx_interop_, 1, &dx_object_)) {
      DestroyGpuTarget();
      return false;
    }
    gl_.bind_framebuffer(GL_FRAMEBUFFER, fbo_);
    gl_.framebuffer_texture_2d(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0,
                               GL_TEXTURE_2D, color_texture_, 0);
    const GLenum status = gl_.check_framebuffer_status(GL_FRAMEBUFFER);
    ::glClearColor(0.0f, 0.0f, 0.0f, 1.0f);
    ::glClear(GL_COLOR_BUFFER_BIT);
    gl_.bind_framebuffer(GL_FRAMEBUFFER, 0);
    ::glFlush();
    gl_.dx_unlock_objects(dx_interop_, 1, &dx_object_);
    d3d_context_->Flush();

    if (status != GL_FRAMEBUFFER_COMPLETE) {
      DestroyGpuTarget();
      return false;
    }
    width_ = width;
    height_ = height;
    return true;
  }

  void RenderGpuFrame(int width, int height) {
    if (gl_dc_ == nullptr || gl_ctx_ == nullptr ||
        !::wglMakeCurrent(gl_dc_, gl_ctx_)) {
      return;
    }

    bool ready = false;
    int frame_width = 0;
    int frame_height = 0;
    GLuint fbo = 0;
    HANDLE dx_obj = nullptr;
    {
      std::lock_guard<std::mutex> lock(render_mutex_);
      if (!destroyed_.load(std::memory_order_acquire) &&
          EnsureGpuTarget(width, height)) {
        ready = true;
        frame_width = width_;
        frame_height = height_;
        fbo = fbo_;
        dx_obj = dx_object_;
      }
    }

    if (ready && fbo != 0 && dx_obj != nullptr &&
        gl_.dx_lock_objects(dx_interop_, 1, &dx_obj)) {
      mpv_opengl_fbo mpv_fbo{};
      mpv_fbo.fbo = static_cast<int>(fbo);
      mpv_fbo.w = frame_width;
      mpv_fbo.h = frame_height;
      mpv_fbo.internal_format = GL_RGBA8;
      // Flip Y so OpenGL's bottom-left origin matches D3D11's top-left origin.
      int flip_y = 1;
      mpv_render_param params[3]{};
      params[0].type = MPV_RENDER_PARAM_OPENGL_FBO;
      params[0].data = &mpv_fbo;
      params[1].type = MPV_RENDER_PARAM_FLIP_Y;
      params[1].data = &flip_y;
      params[2].type = MPV_RENDER_PARAM_INVALID;
      params[2].data = nullptr;

      gl_.bind_framebuffer(GL_FRAMEBUFFER, fbo);
      api_->render(render_context_, params);
      gl_.bind_framebuffer(GL_FRAMEBUFFER, 0);
      ::glFlush();
      gl_.dx_unlock_objects(dx_interop_, 1, &dx_obj);
      d3d_context_->Flush();
    }

    ::wglMakeCurrent(nullptr, nullptr);
    if (ready) {
      MarkFrameAvailable();
    }
  }

  void RenderSoftwareFrame(int width, int height) {
    const int clamped_w = std::clamp(width, kMinDimension, kMaxDimension);
    const int clamped_h = std::clamp(height, kMinDimension, kMaxDimension);
    const size_t stride = static_cast<size_t>(clamped_w) * 4;
    const size_t byte_count = stride * static_cast<size_t>(clamped_h);

    auto frame = std::make_shared<PixelFrame>();
    frame->width = static_cast<size_t>(clamped_w);
    frame->height = static_cast<size_t>(clamped_h);
    frame->pixels.resize(byte_count);

    int size[2] = {clamped_w, clamped_h};
    size_t sw_stride = stride;
    mpv_render_param params[5]{};
    params[0].type = MPV_RENDER_PARAM_SW_SIZE;
    params[0].data = size;
    params[1].type = MPV_RENDER_PARAM_SW_FORMAT;
    params[1].data = const_cast<char*>("rgba");
    params[2].type = MPV_RENDER_PARAM_SW_STRIDE;
    params[2].data = &sw_stride;
    params[3].type = MPV_RENDER_PARAM_SW_POINTER;
    params[3].data = frame->pixels.data();
    params[4].type = MPV_RENDER_PARAM_INVALID;
    params[4].data = nullptr;

    if (api_->render(render_context_, params) < 0) {
      return;
    }
    {
      std::lock_guard<std::mutex> lock(render_mutex_);
      if (destroyed_.load(std::memory_order_acquire)) {
        return;
      }
      front_frame_ = std::move(frame);
    }
    MarkFrameAvailable();
  }

  void RenderFrame() {
    int width = 0;
    int height = 0;
    {
      std::lock_guard<std::mutex> lock(render_mutex_);
      if (destroyed_.load(std::memory_order_acquire) ||
          render_context_ == nullptr) {
        return;
      }
      width = requested_width_;
      height = requested_height_;
    }
    if (width <= 0 || height <= 0) {
      return;
    }
    if (backend_ == Backend::kDxgiOpenGl) {
      RenderGpuFrame(width, height);
    } else if (backend_ == Backend::kSoftware) {
      RenderSoftwareFrame(width, height);
    }
  }

  void TeardownGpuResources() {
    const bool current =
        gl_dc_ != nullptr && gl_ctx_ != nullptr && ::wglMakeCurrent(gl_dc_, gl_ctx_);
    if (render_context_ != nullptr) {
      api_->set_update_callback(render_context_, nullptr, nullptr);
      api_->free(render_context_);
      render_context_ = nullptr;
    }
    if (current) {
      DestroyGpuTarget();
      if (dx_interop_ != nullptr && gl_.dx_close_device != nullptr) {
        gl_.dx_close_device(dx_interop_);
        dx_interop_ = nullptr;
      }
      ::wglMakeCurrent(nullptr, nullptr);
    } else {
      shared_handle_ = nullptr;
      if (d3d_texture_ != nullptr) {
        d3d_texture_->Release();
        d3d_texture_ = nullptr;
      }
      dx_object_ = nullptr;
      dx_interop_ = nullptr;
      fbo_ = 0;
      color_texture_ = 0;
    }
    if (gl_ctx_ != nullptr) {
      ::wglDeleteContext(gl_ctx_);
      gl_ctx_ = nullptr;
    }
    if (gl_dc_ != nullptr && gl_hwnd_ != nullptr) {
      ::ReleaseDC(gl_hwnd_, gl_dc_);
      gl_dc_ = nullptr;
    }
    if (gl_hwnd_ != nullptr) {
      ::DestroyWindow(gl_hwnd_);
      gl_hwnd_ = nullptr;
    }
    if (d3d_context_ != nullptr) {
      d3d_context_->Release();
      d3d_context_ = nullptr;
    }
    if (d3d_device_ != nullptr) {
      d3d_device_->Release();
      d3d_device_ = nullptr;
    }
  }

  void Teardown() {
    if (backend_ == Backend::kDxgiOpenGl) {
      TeardownGpuResources();
    } else if (render_context_ != nullptr) {
      api_->set_update_callback(render_context_, nullptr, nullptr);
      api_->free(render_context_);
      render_context_ = nullptr;
    }
    front_frame_.reset();
    backend_ = Backend::kNone;
  }

  void RenderLoop() {
    bool ready = false;
    {
      std::lock_guard<std::mutex> lock(render_mutex_);
      if (InitGpuBackend()) {
        ready = true;
      } else {
        TeardownGpuResources();
        ready = InitSoftwareBackend();
      }
    }
    {
      std::lock_guard<std::mutex> lock(queue_mutex_);
      setup_ok_ = ready;
      setup_done_ = true;
      queue_cv_.notify_all();
    }
    if (ready) {
      // mpv may invoke the callback synchronously, so call outside mutexes.
      api_->set_update_callback(render_context_, UpdateCallback, this);
    }

    std::unique_lock<std::mutex> lock(queue_mutex_);
    while (setup_ok_ && !quit_) {
      queue_cv_.wait(lock, [this]() { return pending_ || quit_; });
      if (quit_) {
        break;
      }
      pending_ = false;
      lock.unlock();
      RenderFrame();
      lock.lock();
    }
    lock.unlock();

    {
      std::lock_guard<std::mutex> render_lock(render_mutex_);
      Teardown();
    }
  }

  FlutterDesktopTextureRegistrarRef registrar_;
  const MpvRenderApi* api_;
  mpv_handle* mpv_;
  IDXGIAdapter* adapter_;
  mpv_render_context* render_context_ = nullptr;
  Backend backend_ = Backend::kNone;

  std::mutex queue_mutex_;
  std::condition_variable queue_cv_;
  std::thread thread_;
  bool pending_ = false;
  bool quit_ = false;
  bool setup_done_ = false;
  bool setup_ok_ = false;

  std::mutex render_mutex_;
  std::atomic<bool> destroyed_{false};
  std::atomic<int64_t> texture_id_{-1};

  int width_ = 0;
  int height_ = 0;
  int requested_width_ = 0;
  int requested_height_ = 0;

  // GPU interop state (render thread only; d3d_texture_/shared_handle_ read
  // under render_mutex_).
  ID3D11Device* d3d_device_ = nullptr;
  ID3D11DeviceContext* d3d_context_ = nullptr;
  ID3D11Texture2D* d3d_texture_ = nullptr;
  HANDLE shared_handle_ = nullptr;
  HWND gl_hwnd_ = nullptr;
  HDC gl_dc_ = nullptr;
  HGLRC gl_ctx_ = nullptr;
  HANDLE dx_interop_ = nullptr;
  HANDLE dx_object_ = nullptr;
  GLuint fbo_ = 0;
  GLuint color_texture_ = 0;
  GlProcs gl_{};

  // Software fallback front buffer, guarded by render_mutex_.
  std::shared_ptr<PixelFrame> front_frame_;
};

namespace {

void OnTextureUnregistered(void* user_data) {
  delete static_cast<std::shared_ptr<MpvVideoChannel::Session>*>(user_data);
}

}  // namespace

MpvVideoChannel::MpvVideoChannel(flutter::FlutterEngine* engine)
    : engine_(engine) {
  FlutterDesktopPluginRegistrarRef plugin_registrar =
      engine_->GetRegistrarForPlugin("MatineeMpvVideo");
  if (plugin_registrar != nullptr) {
    registrar_ = FlutterDesktopRegistrarGetTextureRegistrar(plugin_registrar);
  }
  channel_ = std::make_unique<flutter::MethodChannel<flutter::EncodableValue>>(
      engine_->messenger(), kChannelName,
      &flutter::StandardMethodCodec::GetInstance());
  channel_->SetMethodCallHandler(
      [this](const flutter::MethodCall<flutter::EncodableValue>& call,
             std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>>
                 result) {
        if (call.method_name() == "create") {
          HandleCreate(call.arguments(), std::move(result));
        } else if (call.method_name() == "resize") {
          HandleResize(call.arguments(), std::move(result));
        } else if (call.method_name() == "dispose") {
          HandleDispose(call.arguments(), std::move(result));
        } else {
          result->NotImplemented();
        }
      });
}

MpvVideoChannel::~MpvVideoChannel() {
  DisposeAll();
  if (channel_) {
    channel_->SetMethodCallHandler(nullptr);
  }
}

void MpvVideoChannel::DisposeAll() {
  auto active = std::move(sessions_);
  sessions_.clear();
  for (auto& entry : active) {
    entry.second->Stop();
    if (registrar_ != nullptr) {
      auto* keep_alive = new std::shared_ptr<Session>(entry.second);
      FlutterDesktopTextureRegistrarUnregisterExternalTexture(
          registrar_, entry.first, OnTextureUnregistered, keep_alive);
    }
  }
}

void MpvVideoChannel::HandleCreate(
    const flutter::EncodableValue* arguments,
    std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result) {
  const auto handle_arg = MapInt64(arguments, "handle");
  if (!handle_arg.has_value() || *handle_arg == 0) {
    result->Error("argument", "No mpv handle to draw.");
    return;
  }
  if (registrar_ == nullptr) {
    result->Error("texture", "The texture registrar is unavailable.");
    return;
  }
  const MpvRenderApi* api = LoadMpvRenderApi();
  if (api == nullptr) {
    result->Error("texture", "libmpv-2.dll could not be loaded.");
    return;
  }

  const int width = static_cast<int>(MapInt64(arguments, "width").value_or(1280));
  const int height =
      static_cast<int>(MapInt64(arguments, "height").value_or(720));

  IDXGIAdapter* adapter = nullptr;
  engine_->GetGraphicsAdapter(&adapter);
  auto session = std::make_shared<Session>(
      registrar_, api,
      reinterpret_cast<mpv_handle*>(static_cast<intptr_t>(*handle_arg)),
      adapter, width, height);
  if (adapter != nullptr) {
    adapter->Release();
  }

  if (!session->Start()) {
    session->Stop();
    result->Error("texture", "The video output could not start.");
    return;
  }

  FlutterDesktopTextureInfo info{};
  if (session->backend() == Session::Backend::kDxgiOpenGl) {
    info.type = kFlutterDesktopGpuSurfaceTexture;
    info.gpu_surface_config.struct_size =
        sizeof(FlutterDesktopGpuSurfaceTextureConfig);
    info.gpu_surface_config.type =
        kFlutterDesktopGpuSurfaceTypeDxgiSharedHandle;
    info.gpu_surface_config.callback = &Session::GpuSurfaceCallback;
    info.gpu_surface_config.user_data = session.get();
  } else {
    info.type = kFlutterDesktopPixelBufferTexture;
    info.pixel_buffer_config.callback = &Session::PixelBufferCallback;
    info.pixel_buffer_config.user_data = session.get();
  }

  const int64_t texture_id =
      FlutterDesktopTextureRegistrarRegisterExternalTexture(registrar_, &info);
  if (texture_id < 0) {
    session->Stop();
    result->Error("texture", "The video texture could not be registered.");
    return;
  }

  sessions_.emplace(texture_id, session);
  session->SetTextureId(texture_id);
  result->Success(flutter::EncodableValue(texture_id));
}

void MpvVideoChannel::HandleResize(
    const flutter::EncodableValue* arguments,
    std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result) {
  const auto id_arg = MapInt64(arguments, "texture");
  const auto width_arg = MapInt64(arguments, "width");
  const auto height_arg = MapInt64(arguments, "height");
  if (id_arg.has_value() && width_arg.has_value() && height_arg.has_value()) {
    const auto it = sessions_.find(*id_arg);
    if (it != sessions_.end()) {
      it->second->Resize(static_cast<int>(*width_arg),
                         static_cast<int>(*height_arg));
    }
  }
  result->Success();
}

void MpvVideoChannel::HandleDispose(
    const flutter::EncodableValue* arguments,
    std::unique_ptr<flutter::MethodResult<flutter::EncodableValue>> result) {
  const auto id_arg = MapInt64(arguments, "texture");
  if (id_arg.has_value()) {
    const auto it = sessions_.find(*id_arg);
    if (it != sessions_.end()) {
      auto session = std::move(it->second);
      sessions_.erase(it);
      session->Stop();
      if (registrar_ != nullptr) {
        auto* keep_alive = new std::shared_ptr<Session>(std::move(session));
        FlutterDesktopTextureRegistrarUnregisterExternalTexture(
            registrar_, *id_arg, OnTextureUnregistered, keep_alive);
      }
    }
  }
  result->Success();
}
