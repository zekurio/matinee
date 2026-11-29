#include "system_dialogs.h"

#include <gtk/gtk.h>

#include <algorithm>
#include <cstdint>

// The app's GTK dialogs, on the channel `lib/core/linux_dialogs.dart`
// names. A file chooser is the one thing Dart can't put up on its own, and
// GtkFileChooserNative is the one dialog that goes through the desktop's
// portal when there is one and falls back to GTK's own when there isn't.

namespace {

constexpr const char kChannelName[] = "io.github.zekurio.matinee/system";

// A whole picture fits; a file that doesn't is read only this far, so a
// person who picks a film by mistake doesn't pull it over the bridge.
constexpr gsize kMaxRead = 64 * 1024 * 1024;

struct PickRequest {
  FlMethodCall* call;
  guint64 max_bytes;
};

gchar* argument_string(FlValue* args, const gchar* key) {
  if (args == nullptr || fl_value_get_type(args) != FL_VALUE_TYPE_MAP) {
    return nullptr;
  }
  FlValue* value = fl_value_lookup_string(args, key);
  if (value == nullptr || fl_value_get_type(value) != FL_VALUE_TYPE_STRING) {
    return nullptr;
  }
  return g_strdup(fl_value_get_string(value));
}

guint64 argument_uint(FlValue* args, const gchar* key, guint64 fallback) {
  if (args == nullptr || fl_value_get_type(args) != FL_VALUE_TYPE_MAP) {
    return fallback;
  }
  FlValue* value = fl_value_lookup_string(args, key);
  if (value == nullptr || fl_value_get_type(value) != FL_VALUE_TYPE_INT) {
    return fallback;
  }
  const int64_t number = fl_value_get_int(value);
  return number < 0 ? 0 : static_cast<guint64>(number);
}

void respond_null(FlMethodCall* call) {
  fl_method_call_respond_success(call, nullptr, nullptr);
}

void respond_error(FlMethodCall* call, const gchar* code, const gchar* message) {
  fl_method_call_respond_error(call, code, message, nullptr, nullptr);
}

// Reads the first `limit` bytes of `file`, and guesses its media type from
// the name and those bytes. Null bytes when the file can't be read.
FlValue* ReadHead(GFile* file, const gchar* path, gsize limit,
                  gchar** mime_type, GError** error) {
  g_autoptr(GFileInputStream) stream = g_file_read(file, nullptr, error);
  if (stream == nullptr) return nullptr;
  const gsize capacity = std::min(limit + 1, kMaxRead);
  g_autofree uint8_t* bytes = static_cast<uint8_t*>(
      g_malloc(capacity == 0 ? 1 : capacity));
  gsize total = 0;
  while (total < capacity) {
    const gssize read = g_input_stream_read(G_INPUT_STREAM(stream),
                                            bytes + total, capacity - total,
                                            nullptr, error);
    if (read <= 0) break;
    total += static_cast<gsize>(read);
  }
  if (error != nullptr && *error != nullptr) return nullptr;
  g_autofree gchar* guessed =
      g_content_type_guess(path, bytes, total, nullptr);
  if (guessed != nullptr) {
    *mime_type = g_content_type_get_mime_type(guessed);
  }
  return fl_value_new_uint8_list(bytes, total);
}

void file_chooser_response(GtkNativeDialog* dialog, gint response,
                           gpointer user_data) {
  PickRequest* request = static_cast<PickRequest*>(user_data);
  if (response == GTK_RESPONSE_ACCEPT) {
    g_autoptr(GFile) file =
        gtk_file_chooser_get_file(GTK_FILE_CHOOSER(dialog));
    if (file == nullptr) {
      respond_null(request->call);
    } else {
      g_autofree gchar* path = g_file_get_path(file);
      g_autofree gchar* mime_type = nullptr;
      g_autoptr(GError) error = nullptr;
      FlValue* bytes = ReadHead(file, path, request->max_bytes, &mime_type,
                                &error);
      if (bytes == nullptr) {
        respond_error(request->call, "read_failed",
                      error == nullptr ? "The image couldn't be read."
                                       : error->message);
      } else {
        FlValue* result = fl_value_new_map();
        fl_value_set_string_take(
            result, "type",
            mime_type == nullptr ? fl_value_new_null()
                                 : fl_value_new_string(mime_type));
        fl_value_set_string_take(result, "bytes", bytes);
        fl_method_call_respond_success(request->call, result, nullptr);
        fl_value_unref(result);
      }
    }
  } else {
    respond_null(request->call);
  }
  g_object_unref(request->call);
  g_free(request);
  gtk_native_dialog_hide(dialog);
  g_object_unref(dialog);
}

void pick_image(FlView* view, FlMethodCall* method_call) {
  FlValue* args = fl_method_call_get_args(method_call);
  g_autofree gchar* title = argument_string(args, "title");
  g_autofree gchar* filter_name = argument_string(args, "filterName");
  const guint64 max_bytes = argument_uint(args, "maxBytes", 0);

  GtkWindow* window = nullptr;
  GtkWidget* toplevel = gtk_widget_get_toplevel(GTK_WIDGET(view));
  if (GTK_IS_WINDOW(toplevel)) window = GTK_WINDOW(toplevel);

  GtkFileChooserNative* dialog = gtk_file_chooser_native_new(
      title == nullptr ? "Choose an image" : title, window,
      GTK_FILE_CHOOSER_ACTION_OPEN, nullptr, nullptr);
  gtk_native_dialog_set_modal(GTK_NATIVE_DIALOG(dialog), TRUE);
  GtkFileFilter* filter = gtk_file_filter_new();
  gtk_file_filter_set_name(filter,
                           filter_name == nullptr ? "Images" : filter_name);
  gtk_file_filter_add_mime_type(filter, "image/*");
  gtk_file_chooser_add_filter(GTK_FILE_CHOOSER(dialog), filter);
  const gchar* pictures = g_get_user_special_dir(G_USER_DIRECTORY_PICTURES);
  if (pictures != nullptr) {
    gtk_file_chooser_set_current_folder(GTK_FILE_CHOOSER(dialog), pictures);
  }

  PickRequest* request = g_new0(PickRequest, 1);
  request->call = FL_METHOD_CALL(g_object_ref(method_call));
  request->max_bytes = max_bytes;
  g_signal_connect(dialog, "response", G_CALLBACK(file_chooser_response),
                   request);
  gtk_native_dialog_show(GTK_NATIVE_DIALOG(dialog));
}

void method_call_handler(FlMethodChannel* channel, FlMethodCall* method_call,
                         gpointer user_data) {
  FlView* view = FL_VIEW(user_data);
  const gchar* method = fl_method_call_get_name(method_call);
  if (g_strcmp0(method, "pickImage") == 0) {
    pick_image(view, method_call);
    return;
  }
  fl_method_call_respond_not_implemented(method_call, nullptr);
}

}  // namespace

void matinee_register_system_dialogs(FlView* view) {
  FlEngine* engine = fl_view_get_engine(view);
  FlBinaryMessenger* messenger = fl_engine_get_binary_messenger(engine);
  g_autoptr(FlStandardMethodCodec) codec = fl_standard_method_codec_new();
  FlMethodChannel* channel =
      fl_method_channel_new(messenger, kChannelName, FL_METHOD_CODEC(codec));
  fl_method_channel_set_method_call_handler(channel, method_call_handler, view,
                                            nullptr);
  g_object_unref(channel);
}
