#ifndef RUNNER_MPV_VIDEO_H_
#define RUNNER_MPV_VIDEO_H_

#include <flutter_linux/flutter_linux.h>
#include <gtk/gtk.h>

// The video picture: mpv's render API drawn into a Flutter texture. The mpv
// handle belongs to Dart; this side owns only the OpenGL output. The
// window's full screen is window_mode's.
void matinee_mpv_video_register(FlView* view);

#endif  // RUNNER_MPV_VIDEO_H_
