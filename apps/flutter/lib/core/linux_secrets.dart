import 'dart:convert';
import 'dart:io';

import 'package:dbus/dbus.dart';
import 'package:path_provider/path_provider.dart';

import 'session_store.dart';

/// Where a Linux desktop keeps the tokens. With a Secret Service on the
/// session bus (GNOME Keyring, KWallet, KeePassXC), there, through
/// flutter_secure_storage. A desktop without one, like a bare tiling
/// window manager, has nowhere encrypted to put them, so they go in a file
/// only this user can read, next to the app's other settings.
Future<SecretStore> openLinuxSecrets() async {
  if (await secretServiceOnBus()) return const PlatformSecretStore();
  final folder = await getApplicationSupportDirectory();
  return FileSecretStore(File('${folder.path}/secrets.json'));
}

/// Whether the session bus has a Secret Service, running or ready to start.
/// Asking the bus starts nothing and opens no prompt.
Future<bool> secretServiceOnBus() async {
  const name = 'org.freedesktop.secrets';
  final DBusClient client;
  try {
    client = DBusClient.session();
  } on Object {
    return false;
  }
  try {
    if (await client.nameHasOwner(name)) return true;
    return (await client.listActivatableNames()).contains(name);
  } on Object {
    return false;
  } finally {
    await client.close();
  }
}

/// [SecretStore] in a JSON file that only its owner may read or write. It's
/// written whole each time, to a temporary file first, so a crash leaves
/// the old one.
final class FileSecretStore implements SecretStore {
  FileSecretStore(this.file);

  final File file;
  Map<String, String>? _entries;

  Map<String, String> _load() {
    if (_entries case final entries?) return entries;
    var entries = <String, String>{};
    try {
      final decoded = jsonDecode(file.readAsStringSync());
      if (decoded is Map) {
        entries = {
          for (final MapEntry(:key, :value) in decoded.entries)
            if (key is String && value is String) key: value,
        };
      }
    } on FileSystemException {
      // Nothing saved yet.
    } on FormatException {
      // A file nobody can read back holds nothing worth keeping.
    }
    return _entries = entries;
  }

  Future<void> _save(Map<String, String> entries) async {
    await file.parent.create(recursive: true);
    final temporary = File('${file.path}.tmp');
    // Created empty and closed to everyone else before the token goes in.
    await temporary.writeAsString('');
    final chmod = await Process.run('chmod', ['600', temporary.path]);
    if (chmod.exitCode != 0) {
      throw FileSystemException('Could not protect the file', temporary.path);
    }
    await temporary.writeAsString(jsonEncode(entries), flush: true);
    await temporary.rename(file.path);
  }

  @override
  Future<String?> read(String key) async => _load()[key];

  @override
  Future<void> write(String key, String value) async {
    final entries = {..._load(), key: value};
    await _save(entries);
    _entries = entries;
  }

  @override
  Future<void> delete(String key) async {
    final entries = {..._load()}..remove(key);
    await _save(entries);
    _entries = entries;
  }
}
