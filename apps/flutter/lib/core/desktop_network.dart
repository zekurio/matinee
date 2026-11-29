import 'dart:convert';
import 'dart:io';

/// The broadcast address of each active IPv4 interface, where the app looks
/// for a server on the LAN.
///
/// `dart:io` knows an interface's addresses but not its netmasks, so on Linux
/// they come from `ip -j addr` when the system has it. Without it (including
/// on Windows), a private IPv4 address is assumed to be on a /24, which is
/// what most home networks are.
Future<List<String>> desktopBroadcastAddresses({
  Future<List<NetworkInterface>> Function()? interfaces,
  Future<Map<String, int>> Function()? prefixes,
}) async {
  final netmasks = await (prefixes ?? defaultPrefixLengths)();
  final List<NetworkInterface> found;
  try {
    found =
        await (interfaces ??
            () => NetworkInterface.list(type: InternetAddressType.IPv4))();
  } on SocketException {
    return const [];
  }
  final addresses = <String>{};
  for (final network in found) {
    for (final address in network.addresses) {
      if (address.type != InternetAddressType.IPv4 || address.isLoopback) {
        continue;
      }
      var prefix = netmasks[address.address];
      if (prefix == null) {
        // A public address could be anywhere; a private one is nearly always
        // a /24, as a home router hands out.
        if (!isPrivateIpv4(address)) continue;
        prefix = 24;
      }
      final broadcast = broadcastAddressOf(address, prefix);
      if (broadcast != null) addresses.add(broadcast.address);
    }
  }
  return addresses.toList();
}

/// Platform-appropriate prefix-length lookup: `ip -j addr` on Linux, empty
/// elsewhere so private IPv4 addresses fall back to /24.
Future<Map<String, int>> defaultPrefixLengths() async {
  if (Platform.isLinux) return ipAddrPrefixLengths();
  return const {};
}

/// The IPv4 prefixes of the addresses `ip -j addr` lists, by address.
/// Empty when `ip` isn't there or says nothing.
Future<Map<String, int>> ipAddrPrefixLengths() async {
  final ProcessResult result;
  try {
    result = await Process.run('ip', ['-j', 'addr']);
  } on Object {
    return const {};
  }
  if (result.exitCode != 0) return const {};
  final decoded = switch (result.stdout) {
    final String text => _decode(text),
    final List<int> bytes => _decode(utf8.decode(bytes)),
    _ => null,
  };
  if (decoded is! List<Object?>) return const {};
  final lengths = <String, int>{};
  for (final link in decoded) {
    if (link is! Map) continue;
    final entries = link['addr_info'];
    if (entries is! List) continue;
    for (final entry in entries) {
      if (entry is! Map) continue;
      if (entry['family'] != 'inet') continue;
      final local = entry['local'];
      final prefix = entry['prefixlen'];
      if (local is String && prefix is int && prefix >= 0 && prefix <= 32) {
        lengths[local] = prefix;
      }
    }
  }
  return lengths;
}

Object? _decode(String text) {
  try {
    return jsonDecode(text);
  } on FormatException {
    return null;
  }
}

/// `address` on a network of [prefixLength] bits, as `192.168.1.255`.
/// Null when the address or prefix isn't IPv4.
InternetAddress? broadcastAddressOf(InternetAddress address, int prefixLength) {
  final value = ipv4ToInt(address);
  if (value == null || prefixLength < 0 || prefixLength > 32) return null;
  final mask = prefixLength == 0 ? 0 : (0xffffffff << (32 - prefixLength));
  final broadcast = value | (~mask & 0xffffffff);
  return InternetAddress(
    [
      (broadcast >> 24) & 0xff,
      (broadcast >> 16) & 0xff,
      (broadcast >> 8) & 0xff,
      broadcast & 0xff,
    ].join('.'),
  );
}

/// The address as a 32-bit number, or null when it isn't IPv4.
int? ipv4ToInt(InternetAddress address) {
  if (address.type != InternetAddressType.IPv4) return null;
  final parts = address.address.split('.');
  if (parts.length != 4) return null;
  var value = 0;
  for (final part in parts) {
    final byte = int.tryParse(part);
    if (byte == null || byte < 0 || byte > 255) return null;
    value = (value << 8) | byte;
  }
  return value;
}

/// The ranges RFC 1918 sets aside for private networks, plus the link-local
/// one a device gives itself when no router answers.
bool isPrivateIpv4(InternetAddress address) {
  final value = ipv4ToInt(address);
  if (value == null) return false;
  final first = value >> 24;
  final second = (value >> 16) & 0xff;
  if (first == 10) return true;
  if (first == 172 && second >= 16 && second <= 31) return true;
  if (first == 192 && second == 168) return true;
  if (first == 169 && second == 254) return true;
  return false;
}
