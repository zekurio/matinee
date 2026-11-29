#ifndef RUNNER_SYSTEM_DIALOGS_H_
#define RUNNER_SYSTEM_DIALOGS_H_

#include <flutter_linux/flutter_linux.h>

// GTK's file chooser, for the one thing Dart can't do on Linux without a
// native dialog: picking an image. See system_dialogs.cc.
void matinee_register_system_dialogs(FlView* view);

#endif  // RUNNER_SYSTEM_DIALOGS_H_
