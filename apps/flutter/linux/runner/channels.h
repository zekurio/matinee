#ifndef RUNNER_CHANNELS_H_
#define RUNNER_CHANNELS_H_

#include <flutter_linux/flutter_linux.h>
#include <gtk/gtk.h>

// Sets up the app's own platform channels on the view, after the plugins.
// Each feature keeps its native side in a file of its own and adds one call
// here; see channels.cc.
void matinee_register_channels(GtkWindow* window, FlView* view);

#endif  // RUNNER_CHANNELS_H_
