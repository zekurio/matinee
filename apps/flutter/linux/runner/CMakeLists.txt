cmake_minimum_required(VERSION 3.13)
project(runner LANGUAGES CXX)

# Define the application target. To change its name, change BINARY_NAME in the
# top-level CMakeLists.txt, not the value here, or `flutter run` will no longer
# work.
#
# Any new source files that you add to the application should be added here.
add_executable(${BINARY_NAME}
  "main.cc"
  "my_application.cc"
  "channels.cc"
  "window_mode.cc"
  "mpv_video.cc"
  "system_dialogs.cc"
  "window_icon.cc"
  "${FLUTTER_MANAGED_DIR}/generated_plugin_registrant.cc"
)

# Apply the standard set of build settings. This can be removed for applications
# that need different build settings.
apply_standard_settings(${BINARY_NAME})

# Add preprocessor definitions for the application ID.
add_definitions(-DAPPLICATION_ID="${APPLICATION_ID}")

# The version is the root package.json's, as on Android and iOS. The runner
# hands it to Dart in MATINEE_VERSION.
file(READ "${CMAKE_SOURCE_DIR}/../../../package.json" MATINEE_PACKAGE_JSON)
string(JSON MATINEE_VERSION GET "${MATINEE_PACKAGE_JSON}" version)
add_definitions(-DMATINEE_VERSION="${MATINEE_VERSION}")

# Add dependency libraries. Add any application-specific dependencies here.
target_link_libraries(${BINARY_NAME} PRIVATE flutter)
target_link_libraries(${BINARY_NAME} PRIVATE PkgConfig::GTK)

# The video output: mpv's render API draws through EGL and OpenGL, which the
# runner hands to Flutter as a texture.
#
# libmpv's .pc lists every library mpv was built with as a private
# requirement, and this shell carries only the ones the app links, so its
# --static query fails. The two flags wanted are read without it.
execute_process(
  COMMAND ${PKG_CONFIG_EXECUTABLE} --cflags-only-I mpv
  OUTPUT_VARIABLE MATINEE_MPV_CFLAGS
  OUTPUT_STRIP_TRAILING_WHITESPACE
  RESULT_VARIABLE MATINEE_MPV_CFLAGS_STATUS)
execute_process(
  COMMAND ${PKG_CONFIG_EXECUTABLE} --libs mpv
  OUTPUT_VARIABLE MATINEE_MPV_LIBS
  OUTPUT_STRIP_TRAILING_WHITESPACE
  RESULT_VARIABLE MATINEE_MPV_LIBS_STATUS)
if(NOT MATINEE_MPV_CFLAGS_STATUS EQUAL 0 OR
   NOT MATINEE_MPV_LIBS_STATUS EQUAL 0)
  message(FATAL_ERROR "libmpv is missing; the Flutter shell provides it.")
endif()
separate_arguments(MATINEE_MPV_CFLAGS NATIVE_COMMAND "${MATINEE_MPV_CFLAGS}")
separate_arguments(MATINEE_MPV_LIBS NATIVE_COMMAND "${MATINEE_MPV_LIBS}")
target_compile_options(${BINARY_NAME} PRIVATE ${MATINEE_MPV_CFLAGS})
target_link_libraries(${BINARY_NAME} PRIVATE ${MATINEE_MPV_LIBS})

pkg_check_modules(EGL REQUIRED IMPORTED_TARGET egl)
pkg_check_modules(GL REQUIRED IMPORTED_TARGET gl)
# gdkwayland.h includes Wayland's own headers. Its functions come from GTK,
# so only the includes are taken: linking it would add a library the bundle
# doesn't carry.
pkg_check_modules(WAYLAND REQUIRED wayland-client)
target_link_libraries(${BINARY_NAME} PRIVATE PkgConfig::EGL)
target_link_libraries(${BINARY_NAME} PRIVATE PkgConfig::GL)
target_include_directories(${BINARY_NAME} PRIVATE ${WAYLAND_INCLUDE_DIRS})

target_include_directories(${BINARY_NAME} PRIVATE "${CMAKE_SOURCE_DIR}")
