#include "window_mode.h"

#include <flutter_linux/flutter_linux.h>
#include <gtk/gtk.h>

// The window's full screen, for HTPC mode. GTK keeps the state the window
// manager works out; isFullscreen reads it back.
namespace {

void window_method_call(FlMethodChannel* channel,
                        FlMethodCall* method_call,
                        gpointer user_data) {
  GtkWindow* window = GTK_WINDOW(user_data);
  const gchar* method = fl_method_call_get_name(method_call);
  FlValue* args = fl_method_call_get_args(method_call);
  if (g_strcmp0(method, "setFullscreen") == 0) {
    if (args == nullptr || fl_value_get_type(args) != FL_VALUE_TYPE_BOOL) {
      fl_method_call_respond_error(method_call, "bad-args",
                                   "setFullscreen takes a bool", nullptr,
                                   nullptr);
      return;
    }
    if (fl_value_get_bool(args)) {
      gtk_window_fullscreen(window);
    } else {
      gtk_window_unfullscreen(window);
    }
    fl_method_call_respond_success(method_call, nullptr, nullptr);
    return;
  }
  if (g_strcmp0(method, "isFullscreen") == 0) {
    gboolean fullscreen = FALSE;
    GdkWindow* gdk_window = gtk_widget_get_window(GTK_WIDGET(window));
    if (gdk_window != nullptr) {
      fullscreen =
          (gdk_window_get_state(gdk_window) & GDK_WINDOW_STATE_FULLSCREEN) != 0;
    }
    fl_method_call_respond_success(method_call, fl_value_new_bool(fullscreen),
                                   nullptr);
    return;
  }
  fl_method_call_respond_not_implemented(method_call, nullptr);
}

}  // namespace

void matinee_register_window_mode(GtkWindow* window, FlView* view) {
  g_autoptr(FlMethodChannel) channel = fl_method_channel_new(
      fl_engine_get_binary_messenger(fl_view_get_engine(view)),
      "matinee/window",
      FL_METHOD_CODEC(fl_standard_method_codec_new()));
  fl_method_channel_set_method_call_handler(
      channel, window_method_call, window, nullptr);
}
