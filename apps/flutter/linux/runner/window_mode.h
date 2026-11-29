#ifndef RUNNER_WINDOW_MODE_H_
#define RUNNER_WINDOW_MODE_H_

#include <flutter_linux/flutter_linux.h>
#include <gtk/gtk.h>

// The window's side of `matinee/window`: setFullscreen and isFullscreen.
void matinee_register_window_mode(GtkWindow* window, FlView* view);

#endif  // RUNNER_WINDOW_MODE_H_
