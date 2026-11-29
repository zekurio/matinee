import 'dart:async';
import 'dart:io';
import 'dart:math';

import '../platform/downloads.g.dart' as wire;
import 'desktop_download_fetcher.dart';
import 'desktop_download_http.dart';
import 'desktop_download_store.dart';
import 'downloads_platform.dart';

/// The downloads of a desktop (Linux, macOS, Windows): a folder, the store's
/// JSON index, and one fetch at a time, in this process. They stop when the
/// app closes, and start again where they were when it opens.
final class DesktopDownloadsPlatform implements DownloadsPlatform {
  DesktopDownloadsPlatform({
    Future<Directory> Function()? folder,
    Future<int> Function(String path)? freeBytes,
    Future<void> Function(Duration)? wait,
    DownloadHttp Function(
      DesktopDownload entry,
      String? token,
      String userAgent,
    )?
    http,
    DateTime Function()? now,
  }) : _openFolder = folder ?? openDesktopDownloadsFolder,
       _freeBytes = freeBytes ?? freeBytesAt,
       _wait = wait ?? Future<void>.delayed,
       _http =
           http ??
           ((entry, token, userAgent) => ClientDownloadHttp(
             server: entry.server,
             token: token,
             userAgent: userAgent,
           )),
       _now = now ?? DateTime.now;

  final Future<Directory> Function() _openFolder;
  final Future<int> Function(String path) _freeBytes;
  final Future<void> Function(Duration) _wait;
  final DownloadHttp Function(
    DesktopDownload entry,
    String? token,
    String userAgent,
  )
  _http;
  final DateTime Function() _now;

  final _changes =
      StreamController<List<wire.DownloadEntryMessage>>.broadcast();
  final _signIns = <String, ({String? token, String userAgent})>{};
  Future<DesktopDownloadStore>? _opening;
  DesktopDownloadManager? _manager;
  bool _wantsRestore = false;
  bool _closed = false;

  Future<DesktopDownloadStore> _ready() => _opening ??= _open();

  Future<DesktopDownloadStore> _open() async {
    final store = DesktopDownloadStore(await _openFolder());
    store.listen(_changed);
    final manager = _manager = DesktopDownloadManager(
      store: store,
      httpFor: _httpFor,
      wait: _wait,
      now: _now,
    );
    if (_wantsRestore) {
      manager.restore();
    } else {
      manager.kick();
    }
    return store;
  }

  DownloadHttp? _httpFor(DesktopDownload entry) {
    final signIn = _signIns[entry.server];
    if (signIn == null) return null;
    return _http(entry, signIn.token, signIn.userAgent);
  }

  void _changed(List<DesktopDownload> entries) {
    if (_closed) return;
    _changes.add([for (final entry in entries) _message(entry)]);
  }

  @override
  Future<String> folder() async => (await _ready()).root.path;

  @override
  Future<List<wire.DownloadEntryMessage>> entries() async => [
    for (final entry in (await _ready()).all) _message(entry),
  ];

  @override
  Stream<List<wire.DownloadEntryMessage>> get changes => _changes.stream;

  @override
  Future<void> enqueue(wire.DownloadRequestMessage request) async {
    final store = await _ready();
    store.put(
      DesktopDownload(
        id: request.id,
        server: request.server,
        apiBase: request.apiBase,
        kind: request.kind,
        file: request.file,
        name: request.name,
        meta: request.meta,
        streamUrl: request.streamUrl,
        imageUrl: request.imageUrl,
        spec: request.spec,
        totalBytes: request.totalBytes,
        subtitles: [
          for (final subtitle in request.subtitles)
            DesktopSavedSubtitle(
              trackId: subtitle.trackId,
              file: subtitle.file,
              url: subtitle.url,
            ),
        ],
        addedAt: _now().millisecondsSinceEpoch,
      ),
    );
    _manager?.kick();
  }

  @override
  Future<void> pause(String id) async {
    await _ready();
    _manager?.pause(id);
  }

  @override
  Future<void> resume(String id) async {
    await _ready();
    _manager?.resume(id);
  }

  @override
  Future<void> remove(String id) async {
    await _ready();
    _manager?.remove(id);
  }

  @override
  Future<void> forgetServer(String server) async {
    await _ready();
    _manager?.forgetServer(server);
    _signIns.remove(server);
  }

  @override
  Future<void> setUnmeteredOnly(bool on) async {
    // A desktop's wired and Wi-Fi networks are treated as unmetered; a
    // metered one isn't something this side can tell.
  }

  @override
  Future<void> setCredentials(
    String server,
    String? token,
    String userAgent,
  ) async {
    _signIns[server] = (token: token, userAgent: userAgent);
    _manager?.kick();
  }

  @override
  Future<void> restore() async {
    _wantsRestore = true;
    _manager?.restore();
  }

  @override
  Future<int> freeBytes() async => _freeBytes((await _ready()).root.path);

  @override
  Future<bool> askToNotify() async => true;

  /// Stops the fetches and the changes stream; the downloads stay in their
  /// index.
  Future<void> dispose() async {
    _closed = true;
    _manager?.cancelAll();
    await _changes.close();
  }
}

final class _DownloadToken {
  _DownloadToken(this.http);

  final DownloadHttp http;
  var cancelled = false;

  void cancel() {
    cancelled = true;
    unawaited(http.close());
  }
}

/// Runs one queued download at a time, waits as a 503 asks, and tries a
/// broken download again a few times before it fails.
final class DesktopDownloadManager {
  DesktopDownloadManager({
    required this.store,
    required this.httpFor,
    this.wait = Future<void>.delayed,
    DateTime Function()? now,
  }) : _now = now ?? DateTime.now;

  final DesktopDownloadStore store;
  final DownloadHttp? Function(DesktopDownload entry) httpFor;
  final Future<void> Function(Duration) wait;
  final DateTime Function() _now;

  static const maxAttempts = 8;

  final _tokens = <String, _DownloadToken>{};
  final _attempts = <String, int>{};
  final _retryAt = <String, DateTime>{};
  Future<void>? _worker;

  /// Starts the queue if it isn't running. A download with no sign-in for
  /// its server waits, as one whose turn hasn't come.
  void kick() {
    if (_worker != null) return;
    _worker = _run().whenComplete(() => _worker = null);
  }

  Future<void> _run() async {
    while (true) {
      final now = _now();
      final candidates = [
        for (final entry in store.all)
          if (entry.state == wire.DownloadStateMessage.queued &&
              !(_retryAt[entry.id]?.isAfter(now) ?? false))
            entry,
      ];
      var ran = false;
      for (final entry in candidates) {
        final http = httpFor(entry);
        // A server Dart never named, or forgot, waits for its sign-in.
        if (http == null) continue;
        await _fetch(entry, http);
        ran = true;
        break;
      }
      if (!ran) return;
    }
  }

  Future<void> _fetch(DesktopDownload entry, DownloadHttp http) async {
    final token = _DownloadToken(http);
    _tokens[entry.id] = token;
    store.update(entry.id, (entry) {
      entry.state = wire.DownloadStateMessage.running;
      entry.error = null;
      entry.errorMessage = null;
    });
    final fetcher = DesktopDownloadFetcher(
      store: store,
      http: http,
      wait: wait,
      cancelled: () => token.cancelled,
      now: _now,
    );
    try {
      await fetcher.fetch(entry.id);
      if (token.cancelled) return;
      _attempts.remove(entry.id);
      _retryAt.remove(entry.id);
      store.update(entry.id, (entry) {
        entry.state = wire.DownloadStateMessage.done;
        entry.serverId = null;
        entry.totalBytes = entry.bytes;
        entry.error = null;
        entry.errorMessage = null;
      });
    } on DownloadPaused {
      // Paused or removed, which set the state already.
    } on Object catch (error) {
      if (token.cancelled) return;
      final failure = downloadFailureOf(error);
      final attempt = (_attempts[entry.id] ?? 0) + 1;
      _attempts[entry.id] = attempt;
      if (failure is ForbiddenFailure || attempt >= maxAttempts) {
        _attempts.remove(entry.id);
        _retryAt.remove(entry.id);
        store.update(entry.id, (entry) {
          entry.state = wire.DownloadStateMessage.failed;
          entry.error = failure.kind;
          entry.errorMessage = failure.message;
        });
      } else {
        // Only a refusal keeps the server's words; the rest are shown in the
        // app's language.
        final delay = Duration(
          seconds: min(30 * (1 << (attempt - 1)), 10 * 60),
        );
        _retryAt[entry.id] = _now().add(delay);
        store.update(entry.id, (entry) {
          entry.state = wire.DownloadStateMessage.queued;
          entry.error = failure.kind;
          entry.errorMessage = failure.message;
        });
        unawaited(wait(delay).then((_) => kick()));
      }
    } finally {
      _tokens.remove(entry.id);
      await http.close();
    }
  }

  void pause(String id) {
    _tokens[id]?.cancel();
    _attempts.remove(id);
    _retryAt.remove(id);
    store.update(id, (entry) {
      if (entry.state != wire.DownloadStateMessage.done) {
        entry.state = wire.DownloadStateMessage.paused;
      }
    });
  }

  void resume(String id) {
    _attempts.remove(id);
    _retryAt.remove(id);
    final entry = store.update(id, (entry) {
      if (entry.state == wire.DownloadStateMessage.done) return;
      entry.state = wire.DownloadStateMessage.queued;
      entry.error = null;
      entry.errorMessage = null;
    });
    if (entry != null && entry.state != wire.DownloadStateMessage.done) {
      kick();
    }
  }

  void remove(String id) {
    _tokens.remove(id)?.cancel();
    _attempts.remove(id);
    _retryAt.remove(id);
    store.remove(id);
  }

  void forgetServer(String server) {
    for (final entry in List.of(store.all)) {
      if (entry.server == server) remove(entry.id);
    }
  }

  /// Start again what was waiting or running, as after a restart.
  void restore() {
    for (final entry in List.of(store.all)) {
      if (entry.state != wire.DownloadStateMessage.queued &&
          entry.state != wire.DownloadStateMessage.running) {
        continue;
      }
      store.update(entry.id, (entry) {
        entry.state = wire.DownloadStateMessage.queued;
      });
    }
    kick();
  }

  void cancelAll() {
    for (final token in List.of(_tokens.values)) {
      token.cancel();
    }
    _tokens.clear();
  }
}

wire.DownloadEntryMessage _message(DesktopDownload entry) =>
    wire.DownloadEntryMessage(
      id: entry.id,
      server: entry.server,
      kind: entry.kind,
      file: entry.file,
      name: entry.name,
      meta: entry.meta,
      state: entry.state,
      bytes: entry.bytes,
      segment: entry.segment,
      subtitles: [
        for (final subtitle in entry.subtitles)
          wire.SavedSubtitleMessage(
            trackId: subtitle.trackId,
            file: subtitle.file,
            url: subtitle.url,
          ),
      ],
      addedAt: entry.addedAt,
      totalBytes: entry.totalBytes,
      serverId: entry.serverId,
      image: entry.image,
      error: entry.error,
      errorMessage: entry.errorMessage,
    );
