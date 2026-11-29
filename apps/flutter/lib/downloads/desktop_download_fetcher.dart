import 'dart:async';
import 'dart:convert';
import 'dart:io';

import '../platform/downloads.g.dart' as wire;
import 'desktop_download_http.dart';
import 'desktop_download_store.dart';

/// The download stopped because the person paused it or removed it.
final class DownloadPaused implements Exception {
  const DownloadPaused();
}

/// The server wants the download started over: the file or its settings
/// changed.
final class DownloadStartOver implements Exception {
  const DownloadStartOver();
}

/// The connection ended before the file did.
final class DownloadIncomplete implements Exception {
  const DownloadIncomplete();
}

/// Why a download stopped, as the store keeps it.
sealed class DownloadFailure {
  const DownloadFailure();

  wire.DownloadErrorMessage get kind;

  /// The server's own words, for a refusal.
  String? get message => null;
}

final class ServerFailure extends DownloadFailure {
  const ServerFailure(this.message);

  @override
  final String? message;

  @override
  wire.DownloadErrorMessage get kind => wire.DownloadErrorMessage.server;
}

final class UnreachableFailure extends DownloadFailure {
  const UnreachableFailure();

  @override
  wire.DownloadErrorMessage get kind => wire.DownloadErrorMessage.unreachable;
}

final class BrokeOffFailure extends DownloadFailure {
  const BrokeOffFailure();

  @override
  wire.DownloadErrorMessage get kind => wire.DownloadErrorMessage.brokeOff;
}

final class ForbiddenFailure extends DownloadFailure {
  const ForbiddenFailure();

  @override
  wire.DownloadErrorMessage get kind => wire.DownloadErrorMessage.forbidden;
}

/// What [error] means for the download: the server's refusal, a network that
/// never answered, or a connection that broke off.
DownloadFailure downloadFailureOf(Object error) => switch (error) {
  DownloadHttpException(:final status, :final message) =>
    status == 403 ? const ForbiddenFailure() : ServerFailure(message),
  SocketException() ||
  TimeoutException() ||
  TlsException() ||
  HandshakeException() => const UnreachableFailure(),
  _ => const BrokeOffFailure(),
};

/// Fetches one download: its picture and subtitles, then the file as it is
/// with byte ranges, or a device version's init segment and segments in
/// order. Every step is written down, so a later run picks up from there.
final class DesktopDownloadFetcher {
  DesktopDownloadFetcher({
    required this.store,
    required this.http,
    required this.wait,
    required this.cancelled,
    DateTime Function()? now,
  }) : _now = now ?? DateTime.now;

  final DesktopDownloadStore store;
  final DownloadHttp http;

  /// How long a 503 asks to wait before asking again.
  final Future<void> Function(Duration) wait;

  /// Whether the person paused or removed it.
  final bool Function() cancelled;
  final DateTime Function() _now;

  DateTime? _lastSaved;

  /// Everything of [id] that isn't here yet. Throws on what should stop it.
  Future<void> fetch(String id) async {
    final entry = store[id];
    if (entry == null) return;
    await _saveImage(id);
    await _saveSubtitles(id);
    var tries = 0;
    while (true) {
      try {
        if (entry.kind == wire.DownloadKindMessage.device) {
          await _fetchVersion(id);
        } else {
          await _fetchOriginal(id);
        }
        return;
      } on DownloadStartOver {
        if (++tries > 2) rethrow;
        _startOver(id);
      }
    }
  }

  void _progress(String id, int bytes, {bool force = false}) {
    if (cancelled()) throw const DownloadPaused();
    final now = _now();
    final last = _lastSaved;
    if (!force &&
        last != null &&
        now.difference(last) < const Duration(seconds: 1)) {
      return;
    }
    _lastSaved = now;
    store.update(id, (entry) {
      entry.bytes = bytes;
    });
  }

  Future<void> _saveImage(String id) async {
    final entry = store[id];
    if (entry == null || entry.image != null) return;
    final url = entry.imageUrl;
    if (url == null) return;
    final name = '${entry.id}/image.jpg';
    final file = File('${store.root.path}/$name');
    try {
      await file.parent.create(recursive: true);
      final response = await http.get(Uri.parse(url));
      if (!response.ok) {
        await response.body.drain<void>();
        return;
      }
      final sink = file.openWrite();
      try {
        await _copy(response.body, sink);
      } finally {
        await sink.close();
      }
      store.update(id, (entry) => entry.image = name);
    } on DownloadPaused {
      rethrow;
    } on Object {
      // The list shows the title's tone instead.
    }
  }

  Future<void> _saveSubtitles(String id) async {
    final entry = store[id];
    if (entry == null) return;
    final kept = <DesktopSavedSubtitle>[];
    for (final subtitle in entry.subtitles) {
      final file = File('${store.root.path}/${subtitle.file}');
      if (file.existsSync()) {
        kept.add(subtitle);
        continue;
      }
      await file.parent.create(recursive: true);
      final partial = File('${file.path}.part');
      final response = await http.get(Uri.parse(subtitle.url), slow: true);
      // A track the server can't convert is left out rather than holding up
      // the video.
      if (!response.ok) {
        await response.body.drain<void>();
        continue;
      }
      try {
        final sink = partial.openWrite();
        try {
          await _copy(response.body, sink);
        } finally {
          await sink.close();
        }
        await partial.rename(file.path);
        kept.add(subtitle);
      } on DownloadPaused {
        rethrow;
      } on FileSystemException {
        // A track that can't be saved is left out too.
      }
    }
    store.update(id, (entry) {
      // Leave out what didn't come, so the player doesn't offer it.
      entry.subtitles = kept;
    });
  }

  Future<int> _copy(Stream<List<int>> body, IOSink sink) async {
    final iterator = StreamIterator(body);
    var total = 0;
    try {
      while (await iterator.moveNext()) {
        if (cancelled()) throw const DownloadPaused();
        sink.add(iterator.current);
        total += iterator.current.length;
      }
    } finally {
      await iterator.cancel();
    }
    await sink.flush();
    return total;
  }

  Future<int> _copyToFile(
    Stream<List<int>> body,
    RandomAccessFile file, {
    required int from,
  }) async {
    final iterator = StreamIterator(body);
    var total = from;
    try {
      while (await iterator.moveNext()) {
        if (cancelled()) throw const DownloadPaused();
        file.writeFromSync(iterator.current);
        total += iterator.current.length;
      }
    } finally {
      await iterator.cancel();
    }
    await file.flush();
    return total;
  }

  /// The file as it is, resumed with a byte range after a break.
  Future<void> _fetchOriginal(String id) async {
    final entry = store[id];
    if (entry == null) return;
    final file = store.file(entry);
    await file.parent.create(recursive: true);
    var have = file.existsSync() ? file.lengthSync() : 0;
    final response = await http.get(Uri.parse(entry.streamUrl), from: have);
    if (response.status == 416 && have > 0) {
      await response.body.drain<void>();
      return;
    }
    if (!response.ok) {
      await response.body.drain<void>();
      throw DownloadHttpException(response.status);
    }
    final resumed = response.status == 206;
    if (!resumed) have = 0;
    final range = response.header('content-range');
    final length = int.tryParse(response.header('content-length') ?? '');
    final total =
        int.tryParse(range == null ? '' : range.split('/').last) ??
        (length == null ? null : length + have);
    store.update(id, (entry) {
      entry.bytes = have;
      entry.totalBytes = total ?? entry.totalBytes;
    });
    final sink = file.openWrite(
      mode: resumed ? FileMode.append : FileMode.write,
    );
    try {
      have = await _copyToFileLike(response.body, sink, have, id);
    } finally {
      await sink.close();
    }
    _progress(id, have, force: true);
    if (total != null && have < total) throw const DownloadIncomplete();
  }

  /// Like [_copyToFile] for an [IOSink], reporting as it writes; the
  /// progress goes down once a second.
  Future<int> _copyToFileLike(
    Stream<List<int>> body,
    IOSink sink,
    int from,
    String id,
  ) async {
    final iterator = StreamIterator(body);
    var total = from;
    try {
      while (await iterator.moveNext()) {
        if (cancelled()) throw const DownloadPaused();
        sink.add(iterator.current);
        total += iterator.current.length;
        _progress(id, total);
      }
    } finally {
      await iterator.cancel();
    }
    await sink.flush();
    return total;
  }

  /// A version the server makes for this device: set up once, then the init
  /// segment and every segment in order until the server answers 204.
  Future<void> _fetchVersion(String id) async {
    final entry = store[id];
    if (entry == null) return;
    final file = store.file(entry);
    await file.parent.create(recursive: true);
    var serverId = entry.serverId;
    if (serverId == null) {
      final spec = entry.spec;
      if (spec == null) throw const DownloadIncomplete();
      final started = await _start(entry, spec);
      await file.delete().catchError((Object _) => file);
      store.update(id, (entry) {
        entry.serverId = started.$1;
        entry.segment = 0;
        entry.bytes = 0;
        entry.totalBytes = started.$2 ?? entry.totalBytes;
      });
      serverId = started.$1;
    }
    final versionId = serverId;
    // The file holds the init segment and the segments before `segment`; a
    // segment cut off by a break goes. A file shorter than what was written
    // down lost its place, as when the power went, so the version starts
    // over.
    final length = file.existsSync() ? file.lengthSync() : 0;
    if (entry.bytes > 0 && length < entry.bytes) {
      throw const DownloadStartOver();
    }
    if (length > entry.bytes) {
      // Open without truncating on open (`FileMode.append`), then trim only
      // the trailing partial segment so the already-committed prefix stays.
      final handle = await file.open(mode: FileMode.append);
      try {
        await handle.truncate(entry.bytes);
      } finally {
        await handle.close();
      }
    }
    // A version still waiting its turn on the server answers 503, as a
    // segment being made does: wait as it says, then ask again. Many
    // downloads started together wait so, and none of them is a failure.
    while (entry.bytes == 0) {
      if (cancelled()) throw const DownloadPaused();
      final response = await http.get(
        route(entry.apiBase, ['downloads', versionId, 'init.mp4']),
      );
      switch (response.status) {
        case 404 || 409:
          await response.body.drain<void>();
          throw const DownloadStartOver();
        case 503:
          await response.body.drain<void>();
          await wait(_retryAfter(response));
        case final status when status < 200 || status > 299:
          await response.body.drain<void>();
          throw DownloadHttpException(response.status);
        default:
          final handle = await file.open(mode: FileMode.write);
          try {
            await _copyToFile(response.body, handle, from: 0);
          } finally {
            await handle.close();
          }
          final size = file.lengthSync();
          if (size == 0) throw const DownloadIncomplete();
          store.update(id, (entry) {
            entry.bytes = size;
            entry.segment = 0;
          });
      }
    }
    var segment = entry.segment;
    var bytes = entry.bytes;
    while (true) {
      if (cancelled()) throw const DownloadPaused();
      final response = await http.get(
        route(entry.apiBase, ['downloads', versionId, '$segment.m4s']),
      );
      switch (response.status) {
        case 200:
          final handle = await file.open(mode: FileMode.append);
          try {
            bytes = await _copyToFile(response.body, handle, from: bytes);
          } finally {
            await handle.close();
          }
          segment++;
          store.update(id, (entry) {
            entry.segment = segment;
            entry.bytes = bytes;
          });
          // Written down above; the list hears at most once a second, as
          // small segments come many to a second.
          _progress(id, bytes);
          if (response.header('x-matinee-last-segment') == '1') {
            await _finishVersion(entry, versionId);
            return;
          }
        case 204:
          await response.body.drain<void>();
          await _finishVersion(entry, versionId);
          return;
        case 503:
          await response.body.drain<void>();
          await wait(_retryAfter(response));
        case 404 || 409:
          await response.body.drain<void>();
          throw const DownloadStartOver();
        default:
          await response.body.drain<void>();
          throw DownloadHttpException(response.status);
      }
    }
  }

  /// The server can let go of the version; the file is here.
  Future<void> _finishVersion(DesktopDownload entry, String serverId) async {
    try {
      final response = await http.delete(
        route(entry.apiBase, ['v1', 'downloads', serverId]),
      );
      await response.body.drain<void>();
    } on Object {
      // It cleans up after itself in time.
    }
  }

  Future<(String, int?)> _start(DesktopDownload entry, String spec) async {
    final response = await http.post(
      route(entry.apiBase, ['v1', 'media', entry.id, 'downloads']),
      jsonEncode({'spec': jsonDecode(spec)}),
    );
    final text = await response.body.transform(utf8.decoder).join();
    if (!response.ok) {
      throw DownloadHttpException(response.status, serverMessage(text));
    }
    final decoded = switch (jsonDecode(text)) {
      final Map<String, Object?> map => map,
      _ => null,
    };
    final id = decoded?['id'];
    if (id is! String) throw const DownloadIncomplete();
    final plan = decoded?['plan'];
    final estimate = plan is Map ? plan['estimatedBytes'] : null;
    return (id, estimate is int ? estimate : null);
  }

  /// How long a 503 asks to wait: its Retry-After, kept between a second and
  /// a minute.
  Duration _retryAfter(DownloadResponse response) {
    final seconds = int.tryParse(response.header('retry-after') ?? '') ?? 5;
    return Duration(seconds: seconds.clamp(1, 60));
  }

  void _startOver(String id) {
    final entry = store[id];
    if (entry == null) return;
    try {
      store.file(entry).deleteSync();
    } on FileSystemException {
      // Already gone.
    }
    store.update(id, (entry) {
      entry.serverId = null;
      entry.segment = 0;
      entry.bytes = 0;
    });
  }
}

/// [base] and [segments] as one address, each segment escaped.
Uri route(String base, List<String> segments) {
  final uri = Uri.parse(base);
  return uri.replace(
    pathSegments: [
      for (final part in uri.pathSegments)
        if (part.isNotEmpty) part,
      ...segments,
    ],
  );
}
