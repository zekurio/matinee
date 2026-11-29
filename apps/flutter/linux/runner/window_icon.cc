#include "window_icon.h"

#include <glib.h>
#include <gtk/gtk.h>

// The app id the desktop file, the metainfo file, and the icon theme all
// use.
namespace {
constexpr const char kAppId[] = "io.github.zekurio.matinee";
}

void matinee_set_window_icon(GtkWindow* window) {
  // An installed app finds the icon in the theme by its app id; a bundle
  // run from a build folder has no theme entry, so it loads the copy the
  // build puts beside the binary.
  gtk_window_set_default_icon_name(kAppId);

  g_autofree gchar* executable = g_file_read_link("/proc/self/exe", nullptr);
  if (executable == nullptr) return;
  g_autofree gchar* folder = g_path_get_dirname(executable);
  g_autofree gchar* icon = g_build_filename(
      folder, "data", "icons", "hicolor", "256x256", "apps",
      "io.github.zekurio.matinee.png", nullptr);
  g_autoptr(GError) error = nullptr;
  if (!gtk_window_set_icon_from_file(window, icon, &error)) {
    // The theme's copy may still be there, and the window shows a default
    // icon otherwise.
    g_printerr("Matinee: could not load %s: %s\n", icon,
               error == nullptr ? "unknown error" : error->message);
  }
  // Windows GTK creates later, and the one here if it's mapped after this,
  // take it too. The file is the same.
  gtk_window_set_default_icon_from_file(icon, nullptr);
}
