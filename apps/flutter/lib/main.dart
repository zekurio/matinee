import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path_provider/path_provider.dart';

import 'api/matinee_api.dart' show DevicePlatform;
import 'app.dart';
import 'core/apple_tv.dart';
import 'core/desktop_log.dart';
import 'core/device.dart';
import 'core/frame_stats.dart';
import 'core/fresh_start.dart';
import 'core/linux_secrets.dart';
import 'core/session.dart';
import 'core/session_lifecycle.dart';
import 'core/session_store.dart';
import 'downloads/downloads_lifecycle.dart';
import 'input/focus_rings.dart';
import 'input/smooth_wheel.dart';
import 'media/artwork.dart';

Future<void> main() async {
  // Desktop scroll wheels glide like a browser's and track wheel settle.
  if (isDesktopTarget) {
    SmoothWheelBinding.ensureInitialized();
    if (defaultTargetPlatform == TargetPlatform.linux ||
        defaultTargetPlatform == TargetPlatform.windows) {
      installDesktopLog();
    }
  } else {
    WidgetsFlutterBinding.ensureInitialized();
  }
  // Only a profile build made with `--dart-define=MATINEE_FRAME_STATS=true`
  // registers the frame timing callback.
  startFrameStats();
  // The Kotlin app's leftovers go before anything reads storage.
  await freshStart();
  final device = await Device.load();
  // Touch comes at its own rate, which doesn't line up with the display's
  // frames, so resample it to them and a scroll moves evenly under the
  // finger. A TV's remote and a desktop's mouse would only gain the delay.
  if (!device.isTv &&
      (device.platform == DevicePlatform.android ||
          device.platform == DevicePlatform.ios)) {
    GestureBinding.instance.resamplingEnabled = true;
  }
  // The storage plugins have no tvOS side, so an Apple TV's settings and
  // tokens go through the app's own channel, set up before the first read.
  final appleTv = device.platform == DevicePlatform.tvos
      ? await AppleTv.open()
      : null;
  final store = await SessionStore.open(
    await PlatformPreferences.open(),
    appleTv?.secrets ??
        (device.platform == DevicePlatform.linux
            ? await openLinuxSecrets()
            : const PlatformSecretStore()),
  );
  final httpStorage = device.platform == DevicePlatform.android
      ? await getApplicationCacheDirectory()
      : null;
  // A TV is driven by the remote alone, so focus shows from the start,
  // before the first key, and a stray touch event doesn't hide it. A desktop
  // follows `:focus-visible`: rings show on keyboard input and hide on click.
  if (device.isTv) {
    FocusManager.instance.highlightStrategy =
        FocusHighlightStrategy.alwaysTraditional;
  } else if (device.isDesktop) {
    FocusRings.follow(always: false);
  }
  runApp(
    ProviderScope(
      overrides: [
        deviceProvider.overrideWithValue(device),
        sessionStoreProvider.overrideWithValue(store),
        httpStorageProvider.overrideWithValue(httpStorage),
        if (appleTv != null) ...[
          networkMonitorProvider.overrideWithValue(appleTv.network),
          cacheFolderProvider.overrideWithValue(
            Future.value(appleTv.cacheFolder),
          ),
        ],
      ],
      child: const SessionLifecycle(
        child: DownloadsLifecycle(child: MatineeApp()),
      ),
    ),
  );
}
