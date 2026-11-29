// The Linux video output: mpv's render API on a private EGL context, shared
// with Flutter as an EGLImage. The model — an offscreen context, a frame
// callback that renders on its own thread, and an EGLImage bound into the
// Flutter texture — follows media_kit_video's Linux output (MIT,
// https://github.com/media-kit). See NOTICE.md.
#include "mpv_video.h"

#include <dlfcn.h>
#include <string.h>

#include <EGL/egl.h>
#include <EGL/eglext.h>
#define GL_GLEXT_PROTOTYPES 1
#include <GL/gl.h>
#include <GL/glext.h>
#include <gdk/gdk.h>
#ifdef GDK_WINDOWING_WAYLAND
#include <gdk/gdkwayland.h>
#endif
#ifdef GDK_WINDOWING_X11
#include <GL/glx.h>
#include <gdk/gdkx.h>
#endif

#include <mpv/client.h>
#include <mpv/render.h>
#include <mpv/render_gl.h>

static constexpr char kChannelName[] = "matinee/mpv_video";

typedef EGLDisplay (*GetPlatformDisplay)(EGLenum platform,
                                         void* native_display,
                                         const EGLint* attributes);
typedef EGLImageKHR (*CreateImage)(EGLDisplay display,
                                   EGLContext context,
                                   EGLenum target,
                                   EGLClientBuffer buffer,
                                   const EGLint* attributes);
typedef EGLBoolean (*DestroyImage)(EGLDisplay display, EGLImageKHR image);
typedef void (*ImageTargetTexture2D)(GLenum target, GLeglImageOES image);

static GetPlatformDisplay g_get_platform_display = nullptr;
static CreateImage g_create_image = nullptr;
static DestroyImage g_destroy_image = nullptr;
static ImageTargetTexture2D g_image_target_texture_2d = nullptr;
// Whether the app runs on X11, where mpv's GL functions fall back to GLX.
static gboolean g_x11 = FALSE;

static FlView* g_view = nullptr;
static FlTextureRegistrar* g_registrar = nullptr;
static FlMethodChannel* g_channel = nullptr;
// Texture id (its address in the engine) to MatineeMpvTexture, owning a ref.
static GHashTable* g_textures = nullptr;

// A picture mpv draws into a texture of our own OpenGL context. Flutter's
// engine draws on a context of its own, which shares nothing with ours, so
// each frame is handed over as an EGLImage wrapping that texture; Flutter's
// context binds the image into a texture of its own in populate().
//
// The render context and everything OpenGL it uses live on [thread], which
// is the thread the context was made current on. populate() runs on Flutter's
// raster thread and only wraps the latest image in a texture of its own.
typedef struct {
  FlTextureGL parent_instance;

  FlTextureRegistrar* registrar;  // The engine's, alive with the view.
  mpv_handle* mpv;                // Dart's; it outlives every render context.
  mpv_render_context* render_context;  // The render thread's.

  // Wakes the render thread. The update callback takes only this one, so
  // tearing the render context down can wait on mpv without a deadlock.
  GMutex queue_mutex;
  GCond queue_cond;
  GThread* thread;
  gboolean pending;
  gboolean quit;
  gboolean setup_done;
  gboolean setup_ok;
  // Guards the EGL context, the target, and the image Flutter reads.
  GMutex render_mutex;
  gint destroyed;  // atomic; no frame renders after it is set

  EGLenum platform;
  void* native_display;
  EGLDisplay display;
  EGLContext context;
  EGLConfig config;
  EGLSurface surface;

  EGLImageKHR image;
  GLuint fbo;
  GLuint color_texture;
  guint64 image_generation;
  gint width;
  gint height;
  gint requested_width;
  gint requested_height;

  // Flutter's context only.
  GLuint flutter_texture;
  guint64 flutter_generation;
  gint flutter_width;
  gint flutter_height;
  gboolean flutter_black;
} MatineeMpvTexture;

typedef struct {
  FlTextureGLClass parent_class;
} MatineeMpvTextureClass;

G_DEFINE_TYPE(MatineeMpvTexture, matinee_mpv_texture, fl_texture_gl_get_type())

static MatineeMpvTexture* texture_of(FlTexture* texture) {
  // FlTextureGL is the first member, so the addresses are the same.
  return reinterpret_cast<MatineeMpvTexture*>(texture);
}

// --- Flutter's side -------------------------------------------------------

// The names a wrapper texture of Flutter's context holds; only populate()
// calls these, with that context current.
static void clear_flutter_texture(MatineeMpvTexture* self) {
  if (self->flutter_texture != 0) {
    glDeleteTextures(1, &self->flutter_texture);
    self->flutter_texture = 0;
  }
  self->flutter_black = FALSE;
}

static void make_black_flutter_texture(MatineeMpvTexture* self) {
  clear_flutter_texture(self);
  GLuint name = 0;
  glGenTextures(1, &name);
  glBindTexture(GL_TEXTURE_2D, name);
  const guint8 black[4] = {0, 0, 0, 255};
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA, 1, 1, 0, GL_RGBA, GL_UNSIGNED_BYTE,
               black);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glBindTexture(GL_TEXTURE_2D, 0);
  self->flutter_texture = name;
  self->flutter_width = 1;
  self->flutter_height = 1;
  self->flutter_black = TRUE;
  self->flutter_generation = self->image_generation;
}

static gboolean texture_populate(FlTextureGL* texture, uint32_t* target,
                                 uint32_t* name, uint32_t* width,
                                 uint32_t* height, GError** error) {
  MatineeMpvTexture* self = texture_of(FL_TEXTURE(texture));
  (void)error;
  g_mutex_lock(&self->render_mutex);
  if (g_atomic_int_get(&self->destroyed) ||
      self->image == EGL_NO_IMAGE_KHR) {
    if (self->flutter_texture == 0 || !self->flutter_black) {
      make_black_flutter_texture(self);
    }
  } else if (self->flutter_texture == 0 || self->flutter_black ||
             self->flutter_generation != self->image_generation) {
    clear_flutter_texture(self);
    GLuint created = 0;
    glGenTextures(1, &created);
    glBindTexture(GL_TEXTURE_2D, created);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    g_image_target_texture_2d(GL_TEXTURE_2D, self->image);
    glBindTexture(GL_TEXTURE_2D, 0);
    self->flutter_texture = created;
    self->flutter_black = FALSE;
    self->flutter_generation = self->image_generation;
    self->flutter_width = self->width;
    self->flutter_height = self->height;
  }
  *target = GL_TEXTURE_2D;
  *name = self->flutter_texture;
  *width = static_cast<uint32_t>(MAX(1, self->flutter_width));
  *height = static_cast<uint32_t>(MAX(1, self->flutter_height));
  g_mutex_unlock(&self->render_mutex);
  return TRUE;
}

// --- The render thread ----------------------------------------------------

static gboolean mark_idle(gpointer data) {
  MatineeMpvTexture* self = static_cast<MatineeMpvTexture*>(data);
  if (!g_atomic_int_get(&self->destroyed)) {
    fl_texture_registrar_mark_texture_frame_available(self->registrar,
                                                      FL_TEXTURE(self));
  }
  return G_SOURCE_REMOVE;
}

static void wake_flutter(MatineeMpvTexture* self) {
  if (g_atomic_int_get(&self->destroyed)) return;
  g_object_ref(self);
  g_idle_add_full(G_PRIORITY_HIGH, mark_idle, self, g_object_unref);
}

static gboolean make_current(MatineeMpvTexture* self) {
  if (self->display == EGL_NO_DISPLAY || self->context == EGL_NO_CONTEXT) {
    return FALSE;
  }
  return eglMakeCurrent(self->display, self->surface, self->surface,
                        self->context) == EGL_TRUE;
}

static void clear_current(MatineeMpvTexture* self) {
  if (self->display != EGL_NO_DISPLAY) {
    eglMakeCurrent(self->display, EGL_NO_SURFACE, EGL_NO_SURFACE,
                   EGL_NO_CONTEXT);
  }
}

static void* get_proc_address(void* /*context*/, const char* name) {
  void* proc = reinterpret_cast<void*>(eglGetProcAddress(name));
  if (proc != nullptr) return proc;
  proc = dlsym(RTLD_DEFAULT, name);
  if (proc != nullptr) return proc;
#ifdef GDK_WINDOWING_X11
  if (g_x11) {
    proc = reinterpret_cast<void*>(
        glXGetProcAddressARB(reinterpret_cast<const GLubyte*>(name)));
  }
#endif
  return proc;
}

// A display and a context of our own on the app's native display. They share
// nothing with Flutter's contexts but the EGL display, which is what the
// EGLImage handover needs.
static gboolean start_egl(MatineeMpvTexture* self) {
  self->display = g_get_platform_display != nullptr
                      ? g_get_platform_display(self->platform,
                                               self->native_display, nullptr)
                      : eglGetDisplay(reinterpret_cast<EGLNativeDisplayType>(
                            self->native_display));
  if (self->display == EGL_NO_DISPLAY) return FALSE;
  EGLint major = 0;
  EGLint minor = 0;
  if (eglInitialize(self->display, &major, &minor) != EGL_TRUE) {
    self->display = EGL_NO_DISPLAY;
    return FALSE;
  }
  const char* extensions = eglQueryString(self->display, EGL_EXTENSIONS);
  if (extensions == nullptr ||
      strstr(extensions, "EGL_KHR_image_base") == nullptr ||
      strstr(extensions, "EGL_KHR_gl_texture_2D_image") == nullptr) {
    return FALSE;
  }

  const EGLint config_attributes[] = {
      EGL_SURFACE_TYPE, EGL_PBUFFER_BIT, EGL_RENDERABLE_TYPE, EGL_OPENGL_BIT,
      EGL_RED_SIZE,     8,               EGL_GREEN_SIZE,   8,
      EGL_BLUE_SIZE,    8,               EGL_ALPHA_SIZE,   8,
      EGL_NONE,
  };
  EGLint configs = 0;
  if (eglChooseConfig(self->display, config_attributes, &self->config, 1,
                      &configs) != EGL_TRUE ||
      configs == 0) {
    const EGLint fallback_attributes[] = {
        EGL_RENDERABLE_TYPE, EGL_OPENGL_BIT, EGL_RED_SIZE,   8,
        EGL_GREEN_SIZE,      8,              EGL_BLUE_SIZE,  8,
        EGL_ALPHA_SIZE,      8,              EGL_NONE,
    };
    if (eglChooseConfig(self->display, fallback_attributes, &self->config, 1,
                        &configs) != EGL_TRUE ||
        configs == 0) {
      return FALSE;
    }
  }

  const EGLenum api = eglQueryAPI();
  eglBindAPI(EGL_OPENGL_API);
  const EGLint context_attributes[] = {
      EGL_CONTEXT_MAJOR_VERSION, 3,
      EGL_CONTEXT_MINOR_VERSION, 3,
      EGL_CONTEXT_OPENGL_PROFILE_MASK, EGL_CONTEXT_OPENGL_CORE_PROFILE_BIT,
      EGL_NONE,
  };
  self->context = eglCreateContext(self->display, self->config, EGL_NO_CONTEXT,
                                   context_attributes);
  if (self->context == EGL_NO_CONTEXT) {
    // Older drivers: a context of whatever version the display gives.
    const EGLint legacy_attributes[] = {EGL_NONE};
    self->context = eglCreateContext(self->display, self->config,
                                     EGL_NO_CONTEXT, legacy_attributes);
  }
  eglBindAPI(api);
  if (self->context == EGL_NO_CONTEXT) return FALSE;
  if (!make_current(self)) {
    // Surfaceless contexts need EGL_KHR_surfaceless_context; a pixel buffer
    // stands in where it is missing.
    const EGLint surface_attributes[] = {EGL_WIDTH, 1, EGL_HEIGHT, 1,
                                         EGL_NONE};
    self->surface = eglCreatePbufferSurface(self->display, self->config,
                                            surface_attributes);
    if (self->surface == EGL_NO_SURFACE || !make_current(self)) return FALSE;
  }
  return TRUE;
}

static gboolean start_render_context(MatineeMpvTexture* self) {
  mpv_opengl_init_params init_params = {};
  init_params.get_proc_address = get_proc_address;
  init_params.get_proc_address_ctx = nullptr;
  mpv_render_param params[5] = {};
  int index = 0;
  params[index].type = MPV_RENDER_PARAM_API_TYPE;
  params[index].data = const_cast<char*>(MPV_RENDER_API_TYPE_OPENGL);
  index++;
  params[index].type = MPV_RENDER_PARAM_OPENGL_INIT_PARAMS;
  params[index].data = &init_params;
  index++;
  if (self->platform == EGL_PLATFORM_WAYLAND_EXT) {
    params[index].type = MPV_RENDER_PARAM_WL_DISPLAY;
    params[index].data = self->native_display;
    index++;
  }
#if defined(GDK_WINDOWING_X11)
  if (self->platform == EGL_PLATFORM_X11_EXT) {
    params[index].type = MPV_RENDER_PARAM_X11_DISPLAY;
    params[index].data = self->native_display;
    index++;
  }
#endif
  params[index].type = MPV_RENDER_PARAM_INVALID;
  params[index].data = nullptr;
  if (!make_current(self)) return FALSE;
  const int status =
      mpv_render_context_create(&self->render_context, self->mpv, params);
  if (status < 0 || self->render_context == nullptr) {
    self->render_context = nullptr;
    clear_current(self);
    return FALSE;
  }
  return TRUE;
}

// A picture of the requested size in our context, and the EGLImage Flutter
// reads it through. Called on the render thread with the context current.
static gboolean ensure_target(MatineeMpvTexture* self, gint width,
                              gint height) {
  width = CLAMP(width, 1, 8192);
  height = CLAMP(height, 1, 8192);
  if (self->fbo != 0 && self->width == width && self->height == height) {
    return TRUE;
  }
  if (self->image != EGL_NO_IMAGE_KHR) {
    g_destroy_image(self->display, self->image);
    self->image = EGL_NO_IMAGE_KHR;
  }
  if (self->fbo != 0) {
    glDeleteFramebuffers(1, &self->fbo);
    self->fbo = 0;
  }
  if (self->color_texture != 0) {
    glDeleteTextures(1, &self->color_texture);
    self->color_texture = 0;
  }

  glGenTextures(1, &self->color_texture);
  glBindTexture(GL_TEXTURE_2D, self->color_texture);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
  glTexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
  glTexImage2D(GL_TEXTURE_2D, 0, GL_RGBA8, width, height, 0, GL_RGBA,
               GL_UNSIGNED_BYTE, nullptr);

  glGenFramebuffers(1, &self->fbo);
  glBindFramebuffer(GL_FRAMEBUFFER, self->fbo);
  glFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D,
                         self->color_texture, 0);
  const GLenum status = glCheckFramebufferStatus(GL_FRAMEBUFFER);
  glClearColor(0.0F, 0.0F, 0.0F, 1.0F);
  glClear(GL_COLOR_BUFFER_BIT);
  glBindFramebuffer(GL_FRAMEBUFFER, 0);
  glBindTexture(GL_TEXTURE_2D, 0);
  if (status != GL_FRAMEBUFFER_COMPLETE) {
    glDeleteFramebuffers(1, &self->fbo);
    self->fbo = 0;
    glDeleteTextures(1, &self->color_texture);
    self->color_texture = 0;
    return FALSE;
  }

  const EGLint image_attributes[] = {EGL_IMAGE_PRESERVED_KHR, EGL_TRUE,
                                     EGL_NONE};
  self->image = g_create_image(
      self->display, self->context, EGL_GL_TEXTURE_2D_KHR,
      reinterpret_cast<EGLClientBuffer>(
          static_cast<uintptr_t>(self->color_texture)),
      image_attributes);
  if (self->image == EGL_NO_IMAGE_KHR) {
    glDeleteFramebuffers(1, &self->fbo);
    self->fbo = 0;
    glDeleteTextures(1, &self->color_texture);
    self->color_texture = 0;
    return FALSE;
  }
  self->width = width;
  self->height = height;
  self->image_generation++;
  return TRUE;
}

static void render_frame(MatineeMpvTexture* self) {
  g_mutex_lock(&self->render_mutex);
  const gboolean destroyed = g_atomic_int_get(&self->destroyed) != 0;
  gint width = self->requested_width;
  gint height = self->requested_height;
  g_mutex_unlock(&self->render_mutex);
  if (destroyed || self->render_context == nullptr) return;
  if (width <= 0 || height <= 0) {
    width = self->width;
    height = self->height;
  }
  if (!make_current(self)) return;
  g_mutex_lock(&self->render_mutex);
  const gboolean target = ensure_target(self, width, height);
  const gint frame_width = self->width;
  const gint frame_height = self->height;
  const GLuint fbo = self->fbo;
  g_mutex_unlock(&self->render_mutex);
  if (target && fbo != 0) {
    mpv_opengl_fbo mpv_fbo = {};
    mpv_fbo.fbo = static_cast<int>(fbo);
    mpv_fbo.w = frame_width;
    mpv_fbo.h = frame_height;
    mpv_fbo.internal_format = GL_RGBA8;
    int flip_y = 0;
    mpv_render_param params[3] = {};
    params[0].type = MPV_RENDER_PARAM_OPENGL_FBO;
    params[0].data = &mpv_fbo;
    params[1].type = MPV_RENDER_PARAM_FLIP_Y;
    params[1].data = &flip_y;
    params[2].type = MPV_RENDER_PARAM_INVALID;
    params[2].data = nullptr;
    glBindFramebuffer(GL_FRAMEBUFFER, fbo);
    mpv_render_context_render(self->render_context, params);
    glBindFramebuffer(GL_FRAMEBUFFER, 0);
    glFlush();
  }
  clear_current(self);
  if (target) wake_flutter(self);
}

// mpv calls this on a thread of its own, whenever a new frame is ready.
static void update_callback(void* data) {
  MatineeMpvTexture* self = static_cast<MatineeMpvTexture*>(data);
  if (g_atomic_int_get(&self->destroyed)) return;
  g_mutex_lock(&self->queue_mutex);
  if (!self->quit) {
    self->pending = TRUE;
    g_cond_signal(&self->queue_cond);
  }
  g_mutex_unlock(&self->queue_mutex);
}

static void teardown(MatineeMpvTexture* self) {
  if (!make_current(self)) {
    // No context left to clean up with; mpv's own context goes anyway.
    if (self->render_context != nullptr) {
      mpv_render_context_set_update_callback(self->render_context, nullptr,
                                             nullptr);
      mpv_render_context_free(self->render_context);
      self->render_context = nullptr;
    }
  } else {
    if (self->render_context != nullptr) {
      mpv_render_context_set_update_callback(self->render_context, nullptr,
                                             nullptr);
      mpv_render_context_free(self->render_context);
      self->render_context = nullptr;
    }
    if (self->image != EGL_NO_IMAGE_KHR) {
      g_destroy_image(self->display, self->image);
      self->image = EGL_NO_IMAGE_KHR;
    }
    if (self->fbo != 0) {
      glDeleteFramebuffers(1, &self->fbo);
      self->fbo = 0;
    }
    if (self->color_texture != 0) {
      glDeleteTextures(1, &self->color_texture);
      self->color_texture = 0;
    }
    clear_current(self);
  }
  if (self->surface != EGL_NO_SURFACE) {
    eglDestroySurface(self->display, self->surface);
    self->surface = EGL_NO_SURFACE;
  }
  if (self->context != EGL_NO_CONTEXT) {
    eglDestroyContext(self->display, self->context);
    self->context = EGL_NO_CONTEXT;
  }
  // The EGL display is Flutter's too, so it is never terminated here.
  self->display = EGL_NO_DISPLAY;
}

static gpointer render_thread(gpointer data) {
  MatineeMpvTexture* self = static_cast<MatineeMpvTexture*>(data);
  g_mutex_lock(&self->render_mutex);
  gboolean ready = start_egl(self);
  if (ready) ready = start_render_context(self);
  if (ready) {
    ready = ensure_target(self, self->requested_width, self->requested_height);
  }
  g_mutex_unlock(&self->render_mutex);
  g_mutex_lock(&self->queue_mutex);
  self->setup_ok = ready;
  self->setup_done = TRUE;
  g_cond_broadcast(&self->queue_cond);
  g_mutex_unlock(&self->queue_mutex);
  if (ready) {
    // mpv calls the callback at once, before it returns, so it must not run
    // under either mutex.
    mpv_render_context_set_update_callback(self->render_context,
                                           update_callback, self);
  }
  g_mutex_lock(&self->queue_mutex);
  while (self->setup_ok && !self->quit) {
    while (!self->pending && !self->quit) {
      g_cond_wait(&self->queue_cond, &self->queue_mutex);
    }
    if (self->quit) break;
    self->pending = FALSE;
    g_mutex_unlock(&self->queue_mutex);
    render_frame(self);
    g_mutex_lock(&self->queue_mutex);
  }
  g_mutex_unlock(&self->queue_mutex);
  if (self->context != EGL_NO_CONTEXT || self->render_context != nullptr) {
    g_mutex_lock(&self->render_mutex);
    teardown(self);
    g_mutex_unlock(&self->render_mutex);
  }
  return nullptr;
}

static void matinee_mpv_texture_stop(MatineeMpvTexture* self) {
  if (g_atomic_int_compare_and_exchange(&self->destroyed, 0, 1)) {
    g_mutex_lock(&self->queue_mutex);
    self->quit = TRUE;
    g_cond_signal(&self->queue_cond);
    g_mutex_unlock(&self->queue_mutex);
  }
  if (self->thread != nullptr) {
    g_thread_join(self->thread);
    self->thread = nullptr;
  }
}

static void matinee_mpv_texture_resize(MatineeMpvTexture* self, gint width,
                                       gint height) {
  if (width <= 0 || height <= 0) return;
  g_mutex_lock(&self->render_mutex);
  self->requested_width = width;
  self->requested_height = height;
  g_mutex_unlock(&self->render_mutex);
  g_mutex_lock(&self->queue_mutex);
  if (!self->quit && self->setup_ok) {
    self->pending = TRUE;
    g_cond_signal(&self->queue_cond);
  }
  g_mutex_unlock(&self->queue_mutex);
}

// --- The GObject ----------------------------------------------------------

static void matinee_mpv_texture_dispose(GObject* object) {
  MatineeMpvTexture* self = texture_of(FL_TEXTURE(object));
  matinee_mpv_texture_stop(self);
  G_OBJECT_CLASS(matinee_mpv_texture_parent_class)->dispose(object);
}

// The locks go last: dispose can run more than once, and stop takes them.
static void matinee_mpv_texture_finalize(GObject* object) {
  MatineeMpvTexture* self = texture_of(FL_TEXTURE(object));
  g_mutex_clear(&self->queue_mutex);
  g_cond_clear(&self->queue_cond);
  g_mutex_clear(&self->render_mutex);
  G_OBJECT_CLASS(matinee_mpv_texture_parent_class)->finalize(object);
}

static void matinee_mpv_texture_class_init(MatineeMpvTextureClass* klass) {
  FL_TEXTURE_GL_CLASS(klass)->populate = texture_populate;
  G_OBJECT_CLASS(klass)->dispose = matinee_mpv_texture_dispose;
  G_OBJECT_CLASS(klass)->finalize = matinee_mpv_texture_finalize;
}

static void matinee_mpv_texture_init(MatineeMpvTexture* self) {
  self->registrar = nullptr;
  self->mpv = nullptr;
  self->render_context = nullptr;
  g_mutex_init(&self->queue_mutex);
  g_cond_init(&self->queue_cond);
  g_mutex_init(&self->render_mutex);
  self->thread = nullptr;
  self->pending = FALSE;
  self->quit = FALSE;
  self->setup_done = FALSE;
  self->setup_ok = FALSE;
  self->destroyed = 0;
  self->platform = 0;
  self->native_display = nullptr;
  self->display = EGL_NO_DISPLAY;
  self->context = EGL_NO_CONTEXT;
  self->config = nullptr;
  self->surface = EGL_NO_SURFACE;
  self->image = EGL_NO_IMAGE_KHR;
  self->fbo = 0;
  self->color_texture = 0;
  self->image_generation = 0;
  self->width = 0;
  self->height = 0;
  self->requested_width = 0;
  self->requested_height = 0;
  self->flutter_texture = 0;
  self->flutter_generation = 0;
  self->flutter_width = 0;
  self->flutter_height = 0;
  self->flutter_black = FALSE;
}

static MatineeMpvTexture* matinee_mpv_texture_new(FlTextureRegistrar* registrar,
                                                  mpv_handle* mpv, gint width,
                                                  gint height) {
  MatineeMpvTexture* self = texture_of(
      FL_TEXTURE(g_object_new(matinee_mpv_texture_get_type(), nullptr)));
  self->registrar = registrar;
  self->mpv = mpv;
  self->requested_width = MAX(width, 1);
  self->requested_height = MAX(height, 1);

  GdkDisplay* display = gtk_widget_get_display(GTK_WIDGET(g_view));
#if defined(GDK_WINDOWING_WAYLAND)
  if (GDK_IS_WAYLAND_DISPLAY(display)) {
    self->platform = EGL_PLATFORM_WAYLAND_EXT;
    self->native_display = gdk_wayland_display_get_wl_display(display);
  }
#endif
#if defined(GDK_WINDOWING_X11)
  if (self->native_display == nullptr && GDK_IS_X11_DISPLAY(display)) {
    self->platform = EGL_PLATFORM_X11_EXT;
    self->native_display = gdk_x11_display_get_xdisplay(display);
  }
#endif
  if (self->native_display == nullptr) {
    g_object_unref(self);
    return nullptr;
  }

  self->thread = g_thread_new("matinee-mpv-render", render_thread, self);
  g_mutex_lock(&self->queue_mutex);
  while (!self->setup_done) {
    g_cond_wait(&self->queue_cond, &self->queue_mutex);
  }
  const gboolean ready = self->setup_ok;
  g_mutex_unlock(&self->queue_mutex);
  if (!ready) {
    g_warning("matinee: the video output could not start");
    matinee_mpv_texture_stop(self);
    g_object_unref(self);
    return nullptr;
  }
  return self;
}

// --- The platform channel -------------------------------------------------

static FlValue* int_argument(FlValue* arguments, const char* name) {
  if (arguments == nullptr ||
      fl_value_get_type(arguments) != FL_VALUE_TYPE_MAP) {
    return nullptr;
  }
  FlValue* value = fl_value_lookup_string(arguments, name);
  if (value == nullptr || fl_value_get_type(value) != FL_VALUE_TYPE_INT) {
    return nullptr;
  }
  return value;
}

static void method_call_cb(FlMethodChannel* channel, FlMethodCall* method_call,
                           gpointer /*user_data*/) {
  (void)channel;
  const gchar* method = fl_method_call_get_name(method_call);
  FlValue* arguments = fl_method_call_get_args(method_call);
  g_autoptr(FlMethodResponse) response = nullptr;

  if (g_strcmp0(method, "create") == 0) {
    FlValue* handle_value = int_argument(arguments, "handle");
    FlValue* width_value = int_argument(arguments, "width");
    FlValue* height_value = int_argument(arguments, "height");
    if (handle_value == nullptr) {
      response = FL_METHOD_RESPONSE(fl_method_error_response_new(
          "argument", "No mpv handle to draw.", nullptr));
    } else {
      MatineeMpvTexture* texture = matinee_mpv_texture_new(
          g_registrar,
          reinterpret_cast<mpv_handle*>(
              static_cast<intptr_t>(fl_value_get_int(handle_value))),
          width_value == nullptr
              ? 1280
              : static_cast<gint>(fl_value_get_int(width_value)),
          height_value == nullptr
              ? 720
              : static_cast<gint>(fl_value_get_int(height_value)));
      if (texture == nullptr) {
        response = FL_METHOD_RESPONSE(fl_method_error_response_new(
            "texture", "The video output could not start.", nullptr));
      } else if (!fl_texture_registrar_register_texture(
                     g_registrar, FL_TEXTURE(texture))) {
        g_object_unref(texture);
        response = FL_METHOD_RESPONSE(fl_method_error_response_new(
            "texture", "The video texture could not be registered.", nullptr));
      } else {
        const gint64 id = fl_texture_get_id(FL_TEXTURE(texture));
        // The table's ref is the one the id keeps alive.
        g_hash_table_insert(g_textures,
                            GSIZE_TO_POINTER(static_cast<gsize>(id)),
                            texture);
        wake_flutter(texture);
        response = FL_METHOD_RESPONSE(
            fl_method_success_response_new(fl_value_new_int(id)));
      }
    }
  } else if (g_strcmp0(method, "resize") == 0) {
    FlValue* id_value = int_argument(arguments, "texture");
    FlValue* width_value = int_argument(arguments, "width");
    FlValue* height_value = int_argument(arguments, "height");
    MatineeMpvTexture* texture =
        id_value == nullptr
            ? nullptr
            : static_cast<MatineeMpvTexture*>(g_hash_table_lookup(
                  g_textures,
                  GSIZE_TO_POINTER(
                      static_cast<gsize>(fl_value_get_int(id_value)))));
    if (texture != nullptr && width_value != nullptr &&
        height_value != nullptr) {
      matinee_mpv_texture_resize(
          texture, static_cast<gint>(fl_value_get_int(width_value)),
          static_cast<gint>(fl_value_get_int(height_value)));
    }
    response = FL_METHOD_RESPONSE(fl_method_success_response_new(nullptr));
  } else if (g_strcmp0(method, "dispose") == 0) {
    FlValue* id_value = int_argument(arguments, "texture");
    if (id_value != nullptr) {
      gpointer key = GSIZE_TO_POINTER(
          static_cast<gsize>(fl_value_get_int(id_value)));
      MatineeMpvTexture* texture =
          static_cast<MatineeMpvTexture*>(g_hash_table_lookup(g_textures, key));
      if (texture != nullptr) {
        matinee_mpv_texture_stop(texture);
        fl_texture_registrar_unregister_texture(g_registrar,
                                                FL_TEXTURE(texture));
        g_hash_table_remove(g_textures, key);
      }
    }
    response = FL_METHOD_RESPONSE(fl_method_success_response_new(nullptr));
  } else {
    response = FL_METHOD_RESPONSE(fl_method_not_implemented_response_new());
  }

  g_autoptr(GError) error = nullptr;
  if (!fl_method_call_respond(method_call, response, &error)) {
    g_warning("Failed to respond to %s: %s", method,
              error != nullptr ? error->message : "unknown error");
  }
}

void matinee_mpv_video_register(FlView* view) {
  g_view = view;
  g_registrar = fl_engine_get_texture_registrar(fl_view_get_engine(view));
#ifdef GDK_WINDOWING_X11
  g_x11 = GDK_IS_X11_DISPLAY(gtk_widget_get_display(GTK_WIDGET(view)));
#endif

  g_get_platform_display = reinterpret_cast<GetPlatformDisplay>(
      eglGetProcAddress("eglGetPlatformDisplay"));
  if (g_get_platform_display == nullptr) {
    g_get_platform_display = reinterpret_cast<GetPlatformDisplay>(
        eglGetProcAddress("eglGetPlatformDisplayEXT"));
  }
  g_create_image = reinterpret_cast<CreateImage>(
      eglGetProcAddress("eglCreateImageKHR"));
  g_destroy_image = reinterpret_cast<DestroyImage>(
      eglGetProcAddress("eglDestroyImageKHR"));
  g_image_target_texture_2d = reinterpret_cast<ImageTargetTexture2D>(
      eglGetProcAddress("glEGLImageTargetTexture2DOES"));

  g_textures = g_hash_table_new_full(g_direct_hash, g_direct_equal, nullptr,
                                     g_object_unref);
  g_autoptr(FlStandardMethodCodec) codec = fl_standard_method_codec_new();
  g_channel = fl_method_channel_new(
      fl_engine_get_binary_messenger(fl_view_get_engine(view)), kChannelName,
      FL_METHOD_CODEC(codec));
  fl_method_channel_set_method_call_handler(g_channel, method_call_cb, nullptr,
                                            nullptr);
}
