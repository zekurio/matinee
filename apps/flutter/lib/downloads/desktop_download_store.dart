import 'dart:convert';
import 'dart:ffi' as ffi;
import 'dart:io';

import 'package:ffi/ffi.dart' as pkg_ffi;
import 'package:path_provider/path_provider.dart';

import '../platform/downloads.g.dart' as wire;

/// A subtitle saved beside a desktop download as WebVTT.
final class DesktopSavedSubtitle {
  const DesktopSavedSubtitle({
    required this.trackId,
    required this.file,
    required this.url,
  });

  final String trackId;

  /// Where it's saved, relative to the downloads folder.
  final String file;

  /// Where it's fetched from, on the download's server.
  final String url;

  Map<String, Object?> toJson() => {
    'trackId': trackId,
    'file': file,
    'url': url,
  };

  static DesktopSavedSubtitle? fromJson(Object? value) {
    if (value is! Map<String, Object?>) return null;
    final trackId = value['trackId'];
    final file = value['file'];
    final url = value['url'];
    if (trackId is! String || trackId.isEmpty) return null;
    if (file is! String || file.isEmpty) return null;
    if (url is! String) return null;
    return DesktopSavedSubtitle(trackId: trackId, file: file, url: url);
  }
}

/// One download as a desktop keeps it, with what Dart's request said. The
/// fields the fetch changes are mutable; the store writes them back as they
/// change, so the list survives a restart.
final class DesktopDownload {
  DesktopDownload({
    required this.id,
    required this.server,
    required this.apiBase,
    required this.kind,
    required this.file,
    required this.name,
    required this.meta,
    required this.streamUrl,
    required this.addedAt,
    this.imageUrl,
    this.spec,
    this.state = wire.DownloadStateMessage.queued,
    this.serverId,
    this.segment = 0,
    this.bytes = 0,
    this.totalBytes,
    this.subtitles = const [],
    this.image,
    this.error,
    this.errorMessage,
  });

  final String id;

  /// The saved server it comes from, by its origin key.
  final String server;

  /// The server's `/api` address, which a device version's routes go under.
  final String apiBase;
  final wire.DownloadKindMessage kind;

  /// The video file, relative to the downloads folder.
  final String file;
  final String name;

  /// Dart's own record of it, kept as it came.
  final String meta;
  final String streamUrl;
  final String? imageUrl;

  /// Of a device version, the spec `downloads.start` takes.
  final String? spec;
  final int addedAt;

  wire.DownloadStateMessage state;

  /// The server's id of a device version while it's being fetched.
  String? serverId;
  int segment;
  int bytes;
  int? totalBytes;
  List<DesktopSavedSubtitle> subtitles;
  String? image;
  wire.DownloadErrorMessage? error;
  String? errorMessage;

  Map<String, Object?> toJson() => {
    'id': id,
    'server': server,
    'apiBase': apiBase,
    'kind': kind.name,
    'file': file,
    'name': name,
    'meta': meta,
    'streamUrl': streamUrl,
    'imageUrl': ?imageUrl,
    'state': state.name,
    'spec': ?spec,
    'serverId': ?serverId,
    'segment': segment,
    'bytes': bytes,
    'totalBytes': ?totalBytes,
    'subtitles': [for (final subtitle in subtitles) subtitle.toJson()],
    'image': ?image,
    'error': ?error?.name,
    'errorMessage': ?errorMessage,
    'addedAt': addedAt,
  };

  /// One entry as it was written, or null when it can't be read; the others
  /// stay.
  static DesktopDownload? fromJson(Object? value) {
    if (value is! Map<String, Object?>) return null;
    final id = value['id'];
    final server = value['server'];
    final apiBase = value['apiBase'];
    final file = value['file'];
    final meta = value['meta'];
    final streamUrl = value['streamUrl'];
    if (id is! String || server is! String || apiBase is! String) return null;
    if (file is! String || meta is! String || streamUrl is! String) return null;
    final kind = wire.DownloadKindMessage.values.asNameMap()[value['kind']];
    if (kind == null) return null;
    final state =
        wire.DownloadStateMessage.values.asNameMap()[value['state']] ??
        wire.DownloadStateMessage.queued;
    final error = wire.DownloadErrorMessage.values.asNameMap()[value['error']];
    final subtitles = value['subtitles'];
    return DesktopDownload(
      id: id,
      server: server,
      apiBase: apiBase,
      kind: kind,
      file: file,
      name: _string(value['name']) ?? '',
      meta: meta,
      streamUrl: streamUrl,
      imageUrl: _string(value['imageUrl']),
      spec: _string(value['spec']),
      state: state,
      serverId: _string(value['serverId']),
      segment: _int(value['segment']) ?? 0,
      bytes: _int(value['bytes']) ?? 0,
      totalBytes: _int(value['totalBytes']),
      subtitles: [
        for (final subtitle in subtitles is List ? subtitles : const [])
          ?DesktopSavedSubtitle.fromJson(subtitle),
      ],
      image: _string(value['image']),
      error: error,
      errorMessage: _string(value['errorMessage']),
      addedAt: _int(value['addedAt']) ?? 0,
    );
  }
}

/// The downloads, kept as one JSON file, with a folder per item. Every
/// change writes the list again to a temporary file first, so a crash
/// leaves the old one. Every server's downloads are here; Dart shows only
/// those of the server in use.
final class DesktopDownloadStore {
  DesktopDownloadStore(this.root) {
    root.createSync(recursive: true);
    _index = File(_join(root.path, 'index.json'));
    _entries = _read();
    _loaded = true;
  }

  final Directory root;
  late final File _index;
  final _listeners = <void Function(List<DesktopDownload>)>[];
  late Map<String, DesktopDownload> _entries;
  bool _loaded = false;

  /// Every download, oldest first.
  List<DesktopDownload> get all =>
      _entries.values.toList()..sort((a, b) => a.addedAt.compareTo(b.addedAt));

  DesktopDownload? operator [](String id) {
    _ensureLoaded();
    return _entries[id];
  }

  File file(DesktopDownload entry) => File(_join(root.path, entry.file));

  Directory folder(String id) => Directory(_join(root.path, id));

  Map<String, DesktopDownload> _read() {
    if (!_index.existsSync()) return {};
    try {
      final decoded = jsonDecode(_index.readAsStringSync());
      if (decoded is! List) return {};
      final entries = <String, DesktopDownload>{};
      for (final value in decoded) {
        final entry = DesktopDownload.fromJson(value);
        if (entry != null) entries[entry.id] = entry;
      }
      return entries;
    } on FileSystemException {
      return {};
    } on FormatException {
      return {};
    }
  }

  void _ensureLoaded() {
    if (_loaded) return;
    _entries = _read();
    _loaded = true;
  }

  void _write() {
    final temporary = File('${_index.path}.tmp');
    try {
      temporary.writeAsStringSync(
        jsonEncode([for (final entry in all) entry.toJson()]),
        flush: true,
      );
      temporary.renameSync(_index.path);
    } on FileSystemException {
      // The list in memory is still right; the next change writes it again.
    }
  }

  void _set(void Function() change) {
    change();
    _write();
    final shown = all;
    for (final listener in List.of(_listeners)) {
      listener(shown);
    }
  }

  /// Hears every change, with every download after it.
  void Function() listen(void Function(List<DesktopDownload>) listener) {
    _listeners.add(listener);
    return () => _listeners.remove(listener);
  }

  void put(DesktopDownload entry) {
    _ensureLoaded();
    if (_entries.containsKey(entry.id)) return;
    _set(() => _entries[entry.id] = entry);
  }

  /// Changes an entry if it's still there, and answers what it became.
  DesktopDownload? update(
    String id,
    void Function(DesktopDownload entry) change,
  ) {
    _ensureLoaded();
    final entry = _entries[id];
    if (entry == null) return null;
    _set(() => change(entry));
    return entry;
  }

  void remove(String id) {
    _ensureLoaded();
    if (!_entries.containsKey(id)) return;
    try {
      folder(id).deleteSync(recursive: true);
    } on FileSystemException {
      // A file held open still goes with the entry.
    }
    _set(() => _entries.remove(id));
  }

  void forgetServer(String server) {
    _ensureLoaded();
    final ids = [
      for (final entry in _entries.values)
        if (entry.server == server) entry.id,
    ];
    for (final id in ids) {
      remove(id);
    }
  }
}

/// The folder the downloads go in: `MATINEE_DOWNLOAD_DIR` when it's set,
/// else `Matinee` inside the desktop's downloads folder, else inside the
/// person's videos/movies folder.
Future<Directory> openDesktopDownloadsFolder({
  Map<String, String>? environment,
  Future<String?> Function()? downloadsDir,
}) async {
  final env = environment ?? Platform.environment;
  final home = env['HOME'] ?? env['USERPROFILE'] ?? Directory.current.path;
  final resolved = downloadsDir != null
      ? await downloadsDir()
      : await _platformDownloadsDir(env);
  return Directory(
    chooseDesktopDownloadsRoot(
      environment: env,
      home: home,
      downloadsDir: resolved,
    ),
  );
}

/// Pure choice behind [openDesktopDownloadsFolder], so tests can check it
/// without touching the user's home.
String chooseDesktopDownloadsRoot({
  required Map<String, String> environment,
  required String home,
  String? downloadsDir,
  String? fallbackSubdir,
  String? separator,
}) {
  final sep = separator ?? Platform.pathSeparator;
  final override = environment['MATINEE_DOWNLOAD_DIR']?.trim();
  if (override != null && override.isNotEmpty) return override;
  final downloads = downloadsDir?.trim();
  if (downloads != null && downloads.isNotEmpty && downloads != home) {
    return '$downloads${sep}Matinee';
  }
  final subdir = fallbackSubdir ?? (Platform.isMacOS ? 'Movies' : 'Videos');
  return '$home$sep$subdir${sep}Matinee';
}

Future<String?> _platformDownloadsDir(Map<String, String> env) async {
  if (Platform.isLinux) {
    final xdg = env['XDG_DOWNLOAD_DIR']?.trim();
    if (xdg != null && xdg.isNotEmpty) return xdg;
    final fromTool = await _xdgDownloadDir();
    if (fromTool != null) return fromTool;
  }
  try {
    return (await getDownloadsDirectory())?.path;
  } on Object {
    return null;
  }
}

Future<String?> _xdgDownloadDir() async {
  try {
    final result = await Process.run('xdg-user-dir', [
      'DOWNLOAD',
    ]).timeout(const Duration(seconds: 2));
    if (result.exitCode != 0) return null;
    final text = _stdout(result);
    return text.trim().isEmpty ? null : text.trim();
  } on Object {
    return null;
  }
}

/// Space left where [path] is, in bytes. Uses POSIX `df -kP` on Linux and
/// macOS, and Win32 `GetDiskFreeSpaceExW` on Windows. Throws when the system
/// can't say, and the settings page shows `–` instead.
Future<int> freeBytesAt(String path) async {
  if (Platform.isWindows) return _windowsFreeBytes(path);
  final result = await Process.run('df', [
    '-kP',
    path,
  ]).timeout(const Duration(seconds: 2));
  if (result.exitCode != 0) {
    throw ProcessException('df', ['-kP', path]);
  }
  return parsePosixDfAvailBytes(_stdout(result));
}

/// Parses available bytes from POSIX `df -kP` output (column 4, 1024-byte
/// blocks). Works identically on GNU `df` (Linux) and BSD `df` (macOS).
int parsePosixDfAvailBytes(String output) {
  final lines = const LineSplitter()
      .convert(output.trim())
      .map((line) => line.trim())
      .where((line) => line.isNotEmpty)
      .toList();
  if (lines.length < 2) throw const FormatException('df returned no rows');
  final columns = lines.last.split(RegExp(r'\s+'));
  // POSIX columns: Filesystem 1024-blocks Used Available Capacity Mounted-on
  // Filesystem names without spaces sit in col 0, so Available is index 3;
  // scanning from the end past Mounted-on and Capacity handles mount paths
  // with spaces too when we find the trailing `%` column.
  final capacityIndex = columns.lastIndexWhere((part) => part.endsWith('%'));
  final availIndex = capacityIndex > 0 ? capacityIndex - 1 : 3;
  final blocks = availIndex >= 0 && availIndex < columns.length
      ? int.tryParse(columns[availIndex])
      : null;
  if (blocks == null || blocks < 0) {
    throw const FormatException('df said no number');
  }
  return blocks * 1024;
}

typedef _GetDiskFreeSpaceExWNative = ffi.Int32 Function(
  ffi.Pointer<pkg_ffi.Utf16> lpDirectoryName,
  ffi.Pointer<ffi.Uint64> lpFreeBytesAvailableToCaller,
  ffi.Pointer<ffi.Uint64> lpTotalNumberOfBytes,
  ffi.Pointer<ffi.Uint64> lpTotalNumberOfFreeBytes,
);
typedef _GetDiskFreeSpaceExWDart = int Function(
  ffi.Pointer<pkg_ffi.Utf16> lpDirectoryName,
  ffi.Pointer<ffi.Uint64> lpFreeBytesAvailableToCaller,
  ffi.Pointer<ffi.Uint64> lpTotalNumberOfBytes,
  ffi.Pointer<ffi.Uint64> lpTotalNumberOfFreeBytes,
);

int _windowsFreeBytes(String path) {
  final kernel32 = ffi.DynamicLibrary.open('kernel32.dll');
  final fn = kernel32
      .lookupFunction<_GetDiskFreeSpaceExWNative, _GetDiskFreeSpaceExWDart>(
        'GetDiskFreeSpaceExW',
      );
  final pathPtr = path.toNativeUtf16();
  final availPtr = pkg_ffi.calloc<ffi.Uint64>();
  try {
    final ok = fn(pathPtr, availPtr, ffi.nullptr, ffi.nullptr);
    if (ok == 0) {
      throw FileSystemException('GetDiskFreeSpaceExW failed', path);
    }
    return availPtr.value;
  } finally {
    pkg_ffi.calloc.free(pathPtr);
    pkg_ffi.calloc.free(availPtr);
  }
}

String _join(String base, String relative) {
  final sep = Platform.pathSeparator;
  final normalized = sep == '/' ? relative : relative.replaceAll('/', sep);
  if (base.endsWith('/') || base.endsWith('\\')) return '$base$normalized';
  return '$base$sep$normalized';
}

String? _string(Object? value) => value is String ? value : null;

int? _int(Object? value) => value is int ? value : null;

String _stdout(ProcessResult result) => switch (result.stdout) {
  final String text => text,
  final List<int> bytes => utf8.decode(bytes),
  _ => '',
};
