#include "channels.h"

#include "mpv_video.h"
#include "system_dialogs.h"
#include "window_icon.h"
#include "window_mode.h"

// One line per feature, each with its own file in this folder and in
// CMakeLists.txt's source list.
void matinee_register_channels(GtkWindow* window, FlView* view) {
  matinee_register_window_mode(window, view);
  matinee_mpv_video_register(view);
  matinee_set_window_icon(window);
  matinee_register_system_dialogs(view);
}
