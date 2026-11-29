import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/downloads/desktop_download_fetcher.dart';
import 'package:matinee/downloads/desktop_download_http.dart';
import 'package:matinee/downloads/desktop_download_store.dart';
import 'package:matinee/downloads/desktop_downloads_platform.dart';
import 'package:matinee/platform/downloads.g.dart' as wire;

DownloadResponse _body(
  int status,
  List<int> bytes, {
  Map<String, String> headers = const {},
}) => DownloadResponse(status, headers, Stream.value(bytes));

final class FakeHttp implements DownloadHttp {
  FakeHttp({this.onGet, this.onPost, this.onDelete});

  Future<DownloadResponse> Function(
    Uri url, {
    required int from,
    required bool slow,
  })?
  onGet;
  Future<DownloadResponse> Function(Uri url, String json)? onPost;
  Future<DownloadResponse> Function(Uri url)? onDelete;
  final requested = <Uri>[];
  var closed = false;

  @override
  Future<DownloadResponse> get(Uri url, {int from = 0, bool slow = false}) {
    requested.add(url);
    final get = onGet;
    if (get == null) return Future.value(_body(404, const []));
    return Future.value(get(url, from: from, slow: slow));
  }

  @override
  Future<DownloadResponse> post(Uri url, String json) {
    requested.add(url);
    final post = onPost;
    if (post == null) return Future.value(_body(404, const []));
    return Future.value(post(url, json));
  }

  @override
  Future<DownloadResponse> delete(Uri url) {
    requested.add(url);
    final delete = onDelete;
    if (delete == null) return Future.value(_body(204, const []));
    return Future.value(delete(url));
  }

  @override
  Future<void> close() async => closed = true;
}

DesktopDownload _entry({
  required String id,
  required wire.DownloadKindMessage kind,
  required String file,
  String streamUrl = 'http://server.test/api/media/a/stream',
  String? spec,
  List<DesktopSavedSubtitle> subtitles = const [],
}) => DesktopDownload(
  id: id,
  server: 'http://server.test/',
  apiBase: 'http://server.test/api',
  kind: kind,
  file: file,
  name: 'A film',
  meta: '{}',
  streamUrl: streamUrl,
  spec: spec,
  subtitles: subtitles,
  addedAt: 1,
);

DesktopDownloadFetcher _fetcher(
  DesktopDownloadStore store,
  DownloadHttp http, {
  bool Function()? cancelled,
  Future<void> Function(Duration)? wait,
}) => DesktopDownloadFetcher(
  store: store,
  http: http,
  wait: wait ?? (_) async {},
  cancelled: cancelled ?? () => false,
);

void main() {
  late Directory root;

  setUp(() async {
    root = await Directory.systemTemp.createTemp('matinee-download-test');
  });

  tearDown(() async {
    if (root.existsSync()) await root.delete(recursive: true);
  });

  test('an original file downloads, and resumes with a byte range', () async {
    final store = DesktopDownloadStore(root);
    store.put(
      _entry(
        id: 'a',
        kind: wire.DownloadKindMessage.original,
        file: 'a/video.mkv',
      ),
    );
    final file = File('${root.path}/a/video.mkv');

    var http = FakeHttp(
      onGet: (url, {required from, required slow}) {
        expect(from, 0);
        return Future.value(
          _body(200, [1, 2, 3], headers: {'content-length': '3'}),
        );
      },
    );
    await _fetcher(store, http).fetch('a');
    expect(file.readAsBytesSync(), [1, 2, 3]);
    expect(store['a']!.bytes, 3);
    expect(store['a']!.totalBytes, 3);

    // A file already holding two bytes asks for the rest.
    file.writeAsBytesSync([1, 2]);
    store.update('a', (entry) => entry.bytes = 2);
    var askedFrom = -1;
    http = FakeHttp(
      onGet: (url, {required from, required slow}) {
        askedFrom = from;
        return Future.value(
          _body(206, [3], headers: {'content-range': 'bytes 2-2/3'}),
        );
      },
    );
    await _fetcher(store, http).fetch('a');
    expect(askedFrom, 2);
    expect(file.readAsBytesSync(), [1, 2, 3]);
    expect(store['a']!.bytes, 3);
  });

  test(
    'a device version takes its init segment and segments in order',
    () async {
      final store = DesktopDownloadStore(root);
      store.put(
        _entry(
          id: 'b',
          kind: wire.DownloadKindMessage.device,
          file: 'b/video.mp4',
          spec: '{"container":"mp4"}',
        ),
      );
      final file = File('${root.path}/b/video.mp4');
      var deleted = false;
      final http = FakeHttp(
        onPost: (url, json) {
          expect(json, '{"spec":{"container":"mp4"}}');
          return Future.value(
            _body(
              200,
              utf8.encode('{"id":"srv-1","plan":{"estimatedBytes":10}}'),
            ),
          );
        },
        onGet: (url, {required from, required slow}) {
          if (url.path.endsWith('/init.mp4')) {
            return Future.value(_body(200, [1, 2]));
          }
          if (url.path.endsWith('/0.m4s')) {
            return Future.value(_body(200, [3, 4]));
          }
          if (url.path.endsWith('/1.m4s')) {
            return Future.value(
              _body(200, [5, 6], headers: {'x-matinee-last-segment': '1'}),
            );
          }
          return Future.value(_body(204, const []));
        },
        onDelete: (url) {
          deleted = url.path.endsWith('/v1/downloads/srv-1');
          return Future.value(_body(204, const []));
        },
      );
      await _fetcher(store, http).fetch('b');
      expect(file.readAsBytesSync(), [1, 2, 3, 4, 5, 6]);
      expect(store['b']!.segment, 2);
      expect(store['b']!.bytes, 6);
      expect(deleted, isTrue);
    },
  );

  test('resuming a device version trims trailing partial bytes without wiping committed segments', () async {
    final store = DesktopDownloadStore(root);
    store.put(
      _entry(
        id: 'trim',
        kind: wire.DownloadKindMessage.device,
        file: 'trim/video.mp4',
        spec: '{}',
      ),
    );
    final file = File('${root.path}/trim/video.mp4')
      ..parent.createSync(recursive: true)
      ..writeAsBytesSync([10, 20, 30, 99, 99]);
    store.update('trim', (entry) {
      entry.serverId = 'srv-trim';
      entry.segment = 1;
      entry.bytes = 3;
    });
    final http = FakeHttp(
      onGet: (url, {required from, required slow}) {
        if (url.path.endsWith('/1.m4s')) {
          return Future.value(
            _body(200, [40, 50], headers: {'x-matinee-last-segment': '1'}),
          );
        }
        return Future.value(_body(204, const []));
      },
    );
    await _fetcher(store, http).fetch('trim');
    expect(file.readAsBytesSync(), [10, 20, 30, 40, 50]);
  });

  test('a 503 waits out Retry-After before asking again', () async {
    final store = DesktopDownloadStore(root);
    store.put(
      _entry(
        id: 'c',
        kind: wire.DownloadKindMessage.device,
        file: 'c/video.mp4',
        spec: '{}',
      ),
    );
    final waited = <Duration>[];
    var init = 0;
    final http = FakeHttp(
      onPost: (url, json) =>
          Future.value(_body(200, utf8.encode('{"id":"srv-c"}'))),
      onGet: (url, {required from, required slow}) {
        if (!url.path.endsWith('/init.mp4')) {
          return Future.value(_body(204, const []));
        }
        init++;
        if (init == 1) {
          return Future.value(
            _body(503, const [], headers: {'retry-after': '2'}),
          );
        }
        return Future.value(_body(200, [7]));
      },
    );
    await _fetcher(
      store,
      http,
      wait: (duration) async => waited.add(duration),
    ).fetch('c');
    expect(waited, [const Duration(seconds: 2)]);
    expect(File('${root.path}/c/video.mp4').readAsBytesSync(), [7]);
  });

  test('a changed version starts over', () async {
    final store = DesktopDownloadStore(root);
    store.put(
      _entry(
        id: 'd',
        kind: wire.DownloadKindMessage.device,
        file: 'd/video.mp4',
        spec: '{}',
      ),
    );
    var posts = 0;
    var init = 0;
    final http = FakeHttp(
      onPost: (url, json) {
        posts++;
        return Future.value(_body(200, utf8.encode('{"id":"srv-$posts"}')));
      },
      onGet: (url, {required from, required slow}) {
        if (!url.path.endsWith('/init.mp4')) {
          return Future.value(_body(204, const []));
        }
        init++;
        return Future.value(init == 1 ? _body(409, const []) : _body(200, [9]));
      },
    );
    await _fetcher(store, http).fetch('d');
    expect(posts, 2);
    expect(File('${root.path}/d/video.mp4').readAsBytesSync(), [9]);
    expect(store['d']!.serverId, 'srv-2');
  });

  test('the manager runs a queued download and a pause keeps it', () async {
    final store = DesktopDownloadStore(root);
    store.put(
      _entry(
        id: 'e',
        kind: wire.DownloadKindMessage.original,
        file: 'e/video.mkv',
      ),
    );
    final http = FakeHttp(
      onGet: (url, {required from, required slow}) =>
          Future.value(_body(200, [1, 2, 3])),
    );
    final manager = DesktopDownloadManager(
      store: store,
      httpFor: (_) => http,
      wait: (_) async {},
    );
    manager.restore();
    await _until(() => store['e']!.state == wire.DownloadStateMessage.done);
    expect(File('${root.path}/e/video.mkv').readAsBytesSync(), [1, 2, 3]);

    store.put(
      _entry(
        id: 'f',
        kind: wire.DownloadKindMessage.original,
        file: 'f/video.mkv',
      ),
    );
    manager.pause('f');
    expect(store['f']!.state, wire.DownloadStateMessage.paused);
    manager.resume('f');
    await _until(() => store['f']!.state == wire.DownloadStateMessage.done);
  });

  test('a download waits for its server\'s sign-in', () async {
    final store = DesktopDownloadStore(root);
    store.put(
      _entry(
        id: 'g',
        kind: wire.DownloadKindMessage.original,
        file: 'g/video.mkv',
      ),
    );
    final manager = DesktopDownloadManager(store: store, httpFor: (_) => null);
    manager.restore();
    await Future<void>.delayed(const Duration(milliseconds: 20));
    expect(store['g']!.state, wire.DownloadStateMessage.queued);
  });

  test('the index survives a restart', () async {
    final store = DesktopDownloadStore(root);
    store.put(
      _entry(
        id: 'h',
        kind: wire.DownloadKindMessage.original,
        file: 'h/video.mkv',
        subtitles: const [
          DesktopSavedSubtitle(
            trackId: 'sub-1',
            file: 'h/subtitles/0.vtt',
            url: 'http://server.test/sub',
          ),
        ],
      ),
    );
    store.update('h', (entry) => entry.bytes = 10);
    final again = DesktopDownloadStore(root);
    expect(again['h']!.file, 'h/video.mkv');
    expect(again['h']!.bytes, 10);
    expect(again['h']!.subtitles.single.trackId, 'sub-1');
  });

  test('the downloads folder follows the desktop\'s', () {
    expect(
      chooseDesktopDownloadsRoot(
        environment: {'HOME': '/home/me'},
        home: '/home/me',
        downloadsDir: '/home/me/Downloads',
        separator: '/',
      ),
      '/home/me/Downloads/Matinee',
    );
    expect(
      chooseDesktopDownloadsRoot(
        environment: {'HOME': '/home/me'},
        home: '/home/me',
        downloadsDir: '/home/me',
        fallbackSubdir: 'Videos',
        separator: '/',
      ),
      '/home/me/Videos/Matinee',
    );
    expect(
      chooseDesktopDownloadsRoot(
        environment: {'HOME': '/home/me', 'MATINEE_DOWNLOAD_DIR': '/srv/media'},
        home: '/home/me',
        downloadsDir: '/home/me/Downloads',
        separator: '/',
      ),
      '/srv/media',
    );
  });

  test('POSIX df -kP parsing works for Linux and macOS formats', () {
    const linuxDf = '''
Filesystem     1024-blocks      Used Available Capacity Mounted on
/dev/nvme0n1p2   487654321 123456789 340000000      27% /home/me
''';
    expect(parsePosixDfAvailBytes(linuxDf), 340000000 * 1024);

    const macDfWithSpaces = '''
Filesystem   1024-blocks      Used Available Capacity Mounted on
/dev/disk3s5   482797652 210000000 250000000      46% /System/Volumes/Data/My Drive
''';
    expect(parsePosixDfAvailBytes(macDfWithSpaces), 250000000 * 1024);
  });

  test('free space comes from df, or throws where it can\'t say', () async {
    expect(await freeBytesAt(root.path), greaterThan(0));
    await expectLater(
      freeBytesAt('${root.path}/missing'),
      throwsA(isA<ProcessException>()),
    );
  });
}

Future<void> _until(bool Function() done) async {
  for (var i = 0; i < 200; i++) {
    if (done()) return;
    await Future<void>.delayed(const Duration(milliseconds: 5));
  }
  fail('timed out');
}
