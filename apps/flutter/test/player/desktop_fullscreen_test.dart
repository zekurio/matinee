import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/player/playback_screen.dart'
    show playbackFullscreenProvider, playbackWindowProvider;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('matinee/window');
  final messenger =
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  late List<Object?> requests;

  setUp(() {
    requests = [];
    messenger.setMockMethodCallHandler(channel, (call) async {
      if (call.method == 'setFullscreen') requests.add(call.arguments);
      return null;
    });
  });

  tearDown(() {
    debugDefaultTargetPlatformOverride = null;
    messenger.setMockMethodCallHandler(channel, null);
  });

  for (final platform in const [TargetPlatform.linux, TargetPlatform.windows]) {
    test(
      'a closing player gives the ${platform.name} desktop its window back',
      () async {
        debugDefaultTargetPlatformOverride = platform;
        final container = ProviderContainer();
        addTearDown(container.dispose);

        final window = container.read(playbackFullscreenProvider);
        await window(1, true);
        await window(1, false);
        expect(requests, [true, false]);
      },
    );
  }

  test('PlaybackWindow ignores stale release after a newer player adopts', () {
    debugDefaultTargetPlatformOverride = TargetPlatform.linux;
    final container = ProviderContainer();
    addTearDown(container.dispose);

    final notifier = container.read(playbackWindowProvider.notifier);
    notifier.adopt(1);
    expect(container.read(playbackWindowProvider), isTrue);
    notifier.adopt(2);
    notifier.release(1);
    expect(container.read(playbackWindowProvider), isTrue);
    notifier.toggle();
    expect(container.read(playbackWindowProvider), isFalse);
    notifier.release(2);
    expect(container.read(playbackWindowProvider), isFalse);
  });
}
