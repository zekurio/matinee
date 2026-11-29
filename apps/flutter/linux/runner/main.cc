#include <locale.h>

#include "my_application.h"

int main(int argc, char** argv) {
  // libmpv builds a core only where numbers parse as C, and GTK would take
  // LC_NUMERIC from the environment. Pin it before GTK starts and keep GTK
  // from setting the locale again.
  setlocale(LC_ALL, "");
  setlocale(LC_NUMERIC, "C");
  gtk_disable_setlocale();
  // Dart reads the app's version here; see lib/core/device.dart.
  g_setenv("MATINEE_VERSION", MATINEE_VERSION, TRUE);
  g_autoptr(MyApplication) app = my_application_new();
  return g_application_run(G_APPLICATION(app), argc, argv);
}
