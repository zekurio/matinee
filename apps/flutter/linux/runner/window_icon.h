#ifndef RUNNER_WINDOW_ICON_H_
#define RUNNER_WINDOW_ICON_H_

#include <gtk/gtk.h>

// The window's icon, from the bundle the runner was installed with, and the
// icon theme's copy of it when the app is installed. See window_icon.cc.
void matinee_set_window_icon(GtkWindow* window);

#endif  // RUNNER_WINDOW_ICON_H_
