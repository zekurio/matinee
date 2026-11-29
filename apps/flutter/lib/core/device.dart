import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../api/matinee_api.dart' show DevicePlatform;
import '../platform/device.g.dart';

/// Whether the current target is a desktop operating system (Linux, macOS,
/// or Windows). Uses [defaultTargetPlatform] so tests can override it.
bool get isDesktopTarget =>
    defaultTargetPlatform == TargetPlatform.linux ||
    defaultTargetPlatform == TargetPlatform.macOS ||
    defaultTargetPlatform == TargetPlatform.windows;

/// Which set of screens the app shows. Decided once, at launch: a TV gets
/// the remote's screens, everything else the touch or desktop screens,
/// which then lay out by width (see [WidthClass]).
enum FormFactor { handset, tv }

/// What the platform says about this device, read once before the first
/// frame.
class Device {
  const Device({
    required this.formFactor,
    required this.name,
    required this.model,
    required this.osVersion,
    required this.appVersion,
    required this.platform,
    this.timeZone = '',
  });

  /// For tests and platforms without the bridge yet: a handset.
  const Device.fallback()
    : formFactor = FormFactor.handset,
      name = 'Matinee',
      model = 'unknown',
      osVersion = '',
      appVersion = '',
      platform = 'android',
      timeZone = '';

  final FormFactor formFactor;

  /// What the server's sessions list calls this device.
  final String name;
  final String model;
  final String osVersion;
  final String appVersion;

  /// The contract's `DevicePlatform`, so the person approving a TV's code
  /// sees a TV.
  final String platform;

  /// The IANA time zone it's set to, like `Europe/Berlin`, or empty where
  /// the platform didn't say: the server then counts days in its own.
  final String timeZone;

  bool get isTv => formFactor == FormFactor.tv;

  /// A computer: a window with a pointer and a keyboard, where the touch
  /// screens' layout gives way to the desktop's.
  bool get isDesktop =>
      platform == DevicePlatform.linux ||
      platform == DevicePlatform.macos ||
      platform == DevicePlatform.windows;

  /// Whether the screen can switch to a video's frame rate while it plays. A
  /// television's can; a computer's window can't, since a desktop compositor
  /// keeps the display's mode.
  bool get canMatchFrameRate => !isDesktop;

  /// Whether the system draws captions its own way, in its settings, which
  /// Settings can follow. Android and iOS have a caption style; a desktop has
  /// none.
  bool get hasSystemCaptionStyle => !isDesktop;

  /// What the app calls itself in the server's sessions list, watching now, and
  /// client stats. The server shows it as it is, so it's a product name, the
  /// same in every language. A tablet is an Android phone's app, and an iPad an
  /// iPhone's.
  String get clientName => switch (platform) {
    DevicePlatform.androidtv => 'Matinee Android TV',
    DevicePlatform.ios => 'Matinee iOS',
    DevicePlatform.tvos => 'Matinee Apple TV',
    DevicePlatform.linux => 'Matinee Linux',
    DevicePlatform.macos => 'Matinee macOS',
    DevicePlatform.windows => 'Matinee Windows',
    _ => 'Matinee Android',
  };

  /// The system it runs, as Settings and About name it: a product name, the
  /// same in every language. [model] is the hardware's, like `iPad16,3`.
  String get systemName => switch (platform) {
    DevicePlatform.ios => model.startsWith('iPad') ? 'iPadOS' : 'iOS',
    DevicePlatform.tvos => 'tvOS',
    DevicePlatform.linux => 'Linux',
    DevicePlatform.macos => 'macOS',
    DevicePlatform.windows => 'Windows',
    _ => 'Android',
  };

  /// How the app names itself to the server.
  String get userAgent => 'Matinee/$appVersion ($platform $osVersion; $model)';

  /// Asks the platform, falling back to [Device.fallback] where the bridge
  /// isn't there.
  static Future<Device> load() async {
    if (defaultTargetPlatform == TargetPlatform.linux) return linuxDevice();
    if (defaultTargetPlatform == TargetPlatform.windows) return windowsDevice();
    try {
      final facts = await DeviceApi().facts();
      return Device(
        formFactor: facts.television ? FormFactor.tv : FormFactor.handset,
        name: facts.name,
        model: facts.model,
        osVersion: facts.osVersion,
        appVersion: facts.appVersion,
        platform: switch (defaultTargetPlatform) {
          // tvOS runs the iOS engine, built for it.
          TargetPlatform.iOS when facts.television => DevicePlatform.tvos,
          TargetPlatform.iOS => DevicePlatform.ios,
          TargetPlatform.macOS => DevicePlatform.macos,
          _ when facts.television => DevicePlatform.androidtv,
          _ => DevicePlatform.android,
        },
        timeZone: facts.timeZone,
      );
    } on MissingPluginException {
      return defaultTargetPlatform == TargetPlatform.macOS
          ? macosDeviceFallback()
          : const Device.fallback();
    } on PlatformException {
      return defaultTargetPlatform == TargetPlatform.macOS
          ? macosDeviceFallback()
          : const Device.fallback();
    }
  }
}

/// A Linux desktop, from what the system says about itself: there's no
/// platform bridge for this, since every fact is a file or a variable away.
/// The runner hands over the app's version in `MATINEE_VERSION`.
Future<Device> linuxDevice({
  Map<String, String>? environment,
  String Function(String path)? readFile,
}) async {
  final env = environment ?? Platform.environment;
  final read = readFile ?? _readOrEmpty;
  final release = parseOsRelease(read('/etc/os-release'));
  final vendor = read('/sys/devices/virtual/dmi/id/sys_vendor').trim();
  final product = read('/sys/devices/virtual/dmi/id/product_name').trim();
  final model = [
    vendor,
    product,
  ].where((part) => part.isNotEmpty && !_placeholder(part)).join(' ');
  return Device(
    formFactor: FormFactor.handset,
    name: Platform.localHostname,
    model: model.isEmpty ? 'PC' : model,
    osVersion: release['PRETTY_NAME'] ?? release['NAME'] ?? 'Linux',
    appVersion: env['MATINEE_VERSION'] ?? '',
    platform: DevicePlatform.linux,
    timeZone: unixTimeZone(env, read),
  );
}

/// A Windows desktop, from the environment and runtime: the runner sets
/// `MATINEE_VERSION` from the root `package.json`.
Device windowsDevice({Map<String, String>? environment}) {
  final env = environment ?? Platform.environment;
  final computer = env['COMPUTERNAME']?.trim();
  return Device(
    formFactor: FormFactor.handset,
    name: computer != null && computer.isNotEmpty
        ? computer
        : Platform.localHostname,
    model: 'PC',
    osVersion: Platform.operatingSystemVersion,
    appVersion: env['MATINEE_VERSION'] ?? '',
    platform: DevicePlatform.windows,
  );
}

/// Fallback macOS device facts when `DeviceApi` is unavailable (for example
/// in headless tests).
Device macosDeviceFallback({Map<String, String>? environment}) {
  final env = environment ?? Platform.environment;
  return Device(
    formFactor: FormFactor.handset,
    name: Platform.localHostname,
    model: 'Mac',
    osVersion: Platform.operatingSystemVersion,
    appVersion: env['MATINEE_VERSION'] ?? '',
    platform: DevicePlatform.macos,
    timeZone: unixTimeZone(env, _readOrEmpty),
  );
}

String _readOrEmpty(String path) {
  try {
    return File(path).readAsStringSync();
  } on FileSystemException {
    return '';
  }
}

/// Firmware fills unset DMI fields with words like these.
bool _placeholder(String value) => const {
  'To Be Filled By O.E.M.',
  'System Product Name',
  'System manufacturer',
  'Default string',
}.contains(value);

/// The `KEY=value` lines of os-release(5), with their quotes taken off.
Map<String, String> parseOsRelease(String text) => {
  for (final line in const LineSplitter().convert(text))
    if (RegExp(r'^([A-Z0-9_]+)=(.*)$').firstMatch(line.trim())
        case final match?)
      match.group(1)!: match
          .group(2)!
          .replaceAll(RegExp(r'''^["']|["']$'''), ''),
};

/// The IANA zone on Unix systems: `TZ` when set, else where `/etc/localtime`
/// points, else `/etc/timezone`. Empty when none says, and the server counts
/// in its own.
String unixTimeZone(
  Map<String, String> env,
  String Function(String path) read,
) {
  final tz = env['TZ']?.replaceFirst(RegExp('^:'), '');
  if (tz != null && tz.contains('/') && !tz.startsWith('/')) return tz;
  try {
    final target = Link('/etc/localtime').targetSync();
    final match = RegExp(r'zoneinfo/(.+)$').firstMatch(target);
    if (match != null) return match.group(1)!;
  } on FileSystemException {
    // Not a link, or not there.
  }
  return read('/etc/timezone').trim();
}

/// The device, overridden in `main` with what [Device.load] read.
final deviceProvider = Provider<Device>((ref) => const Device.fallback());
