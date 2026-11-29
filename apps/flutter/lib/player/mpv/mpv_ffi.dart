import 'dart:ffi';
import 'dart:io' show Platform;

import 'package:ffi/ffi.dart';

/// mpv's event ids this player reads, as client.h numbers them.
abstract final class MpvEventId {
  static const int none = 0;
  static const int logMessage = 2;
  static const int startFile = 6;
  static const int endFile = 7;
  static const int fileLoaded = 8;
  static const int playbackRestart = 21;
  static const int propertyChange = 22;
}

/// mpv's property formats, as client.h numbers them.
abstract final class MpvFormat {
  static const int string = 1;
  static const int flag = 3;
  static const int int64 = 4;
  static const int double_ = 5;
  static const int node = 6;
}

/// Why mpv ended a file, as client.h numbers it.
abstract final class MpvEndFileReason {
  static const int eof = 0;
  static const int error = 4;
}

/// mpv's `mpv_event`, which `mpv_wait_event` lends until the next call.
final class MpvEvent extends Struct {
  @Int32()
  external int eventId;

  @Int32()
  external int error;

  @Uint64()
  external int replyUserdata;

  external Pointer<Void> data;
}

/// The property change `mpv_event.data` holds for `MPV_EVENT_PROPERTY_CHANGE`.
final class MpvEventProperty extends Struct {
  external Pointer<Utf8> name;

  @Int32()
  external int format;

  external Pointer<Void> data;
}

/// The end `mpv_event.data` holds for `MPV_EVENT_END_FILE`.
final class MpvEventEndFile extends Struct {
  @Int32()
  external int reason;

  @Int32()
  external int error;

  @Int64()
  external int playlistEntryId;

  @Int64()
  external int playlistInsertId;

  @Int32()
  external int playlistInsertNumEntries;
}

/// The message `mpv_event.data` holds for `MPV_EVENT_LOG_MESSAGE`.
final class MpvEventLogMessage extends Struct {
  external Pointer<Utf8> prefix;

  external Pointer<Utf8> level;

  external Pointer<Utf8> text;

  @Int32()
  external int logLevel;
}

/// The libmpv functions the desktop player calls, loaded once.
final class MpvBindings {
  MpvBindings._(DynamicLibrary library)
    : create = library
          .lookup<NativeFunction<Pointer<Void> Function()>>('mpv_create')
          .asFunction(),
      initialize = library
          .lookup<NativeFunction<Int32 Function(Pointer<Void>)>>(
            'mpv_initialize',
          )
          .asFunction(),
      setOptionString = library
          .lookup<
            NativeFunction<
              Int32 Function(Pointer<Void>, Pointer<Utf8>, Pointer<Utf8>)
            >
          >('mpv_set_option_string')
          .asFunction(),
      setPropertyString = library
          .lookup<
            NativeFunction<
              Int32 Function(Pointer<Void>, Pointer<Utf8>, Pointer<Utf8>)
            >
          >('mpv_set_property_string')
          .asFunction(),
      setProperty = library
          .lookup<
            NativeFunction<
              Int32 Function(Pointer<Void>, Pointer<Utf8>, Int32, Pointer<Void>)
            >
          >('mpv_set_property')
          .asFunction(),
      getProperty = library
          .lookup<
            NativeFunction<
              Int32 Function(Pointer<Void>, Pointer<Utf8>, Int32, Pointer<Void>)
            >
          >('mpv_get_property')
          .asFunction(),
      getPropertyString = library
          .lookup<
            NativeFunction<Pointer<Utf8> Function(Pointer<Void>, Pointer<Utf8>)>
          >('mpv_get_property_string')
          .asFunction(),
      command = library
          .lookup<
            NativeFunction<
              Int32 Function(Pointer<Void>, Pointer<Pointer<Utf8>>)
            >
          >('mpv_command')
          .asFunction(),
      observeProperty = library
          .lookup<
            NativeFunction<
              Int32 Function(Pointer<Void>, Uint64, Pointer<Utf8>, Int32)
            >
          >('mpv_observe_property')
          .asFunction(),
      waitEvent = library
          .lookup<
            NativeFunction<Pointer<MpvEvent> Function(Pointer<Void>, Double)>
          >('mpv_wait_event')
          .asFunction(),
      setWakeupCallback = library
          .lookup<
            NativeFunction<
              Void Function(
                Pointer<Void>,
                Pointer<NativeFunction<Void Function(Pointer<Void>)>>,
                Pointer<Void>,
              )
            >
          >('mpv_set_wakeup_callback')
          .asFunction(),
      free = library
          .lookup<NativeFunction<Void Function(Pointer<Void>)>>('mpv_free')
          .asFunction(),
      terminateDestroy = library
          .lookup<NativeFunction<Void Function(Pointer<Void>)>>(
            'mpv_terminate_destroy',
          )
          .asFunction(),
      requestLogMessages = library
          .lookup<NativeFunction<Int32 Function(Pointer<Void>, Pointer<Utf8>)>>(
            'mpv_request_log_messages',
          )
          .asFunction(),
      errorString = library
          .lookup<NativeFunction<Pointer<Utf8> Function(Int32)>>(
            'mpv_error_string',
          )
          .asFunction();

  /// Loads libmpv from the platform's shared library name or the runner's
  /// already-linked copy.
  factory MpvBindings.load() {
    final library = _open();
    return MpvBindings._(library);
  }

  static final MpvBindings instance = MpvBindings.load();

  static DynamicLibrary _open() {
    final candidates = Platform.isWindows
        ? const ['libmpv-2.dll', 'mpv-2.dll', 'libmpv.dll']
        : Platform.isMacOS
        ? const ['libmpv.2.dylib', 'libmpv.dylib']
        : const ['libmpv.so.2', 'libmpv.so'];
    for (final name in candidates) {
      try {
        return DynamicLibrary.open(name);
      } on ArgumentError {
        // Not on the loader's path by that name; try the next spelling.
      }
    }
    return DynamicLibrary.process();
  }

  final Pointer<Void> Function() create;
  final int Function(Pointer<Void>) initialize;
  final int Function(Pointer<Void>, Pointer<Utf8>, Pointer<Utf8>)
  setOptionString;
  final int Function(Pointer<Void>, Pointer<Utf8>, Pointer<Utf8>)
  setPropertyString;
  final int Function(Pointer<Void>, Pointer<Utf8>, int, Pointer<Void>)
  setProperty;
  final int Function(Pointer<Void>, Pointer<Utf8>, int, Pointer<Void>)
  getProperty;
  final Pointer<Utf8> Function(Pointer<Void>, Pointer<Utf8>) getPropertyString;
  final int Function(Pointer<Void>, Pointer<Pointer<Utf8>>) command;
  final int Function(Pointer<Void>, int, Pointer<Utf8>, int) observeProperty;
  final Pointer<MpvEvent> Function(Pointer<Void>, double) waitEvent;
  final void Function(
    Pointer<Void>,
    Pointer<NativeFunction<Void Function(Pointer<Void>)>>,
    Pointer<Void>,
  )
  setWakeupCallback;
  final void Function(Pointer<Void>) free;
  final void Function(Pointer<Void>) terminateDestroy;
  final int Function(Pointer<Void>, Pointer<Utf8>) requestLogMessages;
  final Pointer<Utf8> Function(int) errorString;
}

/// One mpv handle, with the small calls the player makes on it. Everything
/// here runs on the UI isolate and never waits on mpv.
class MpvClient {
  MpvClient(this._bindings) : handle = _bindings.create();

  final MpvBindings _bindings;
  final Pointer<Void> handle;
  bool _destroyed = false;

  int initialize() => _bindings.initialize(handle);

  int setOption(String name, String value) =>
      _withStrings(name, value, _bindings.setOptionString);

  void setPropertyString(String name, String value) {
    _withStrings(name, value, _bindings.setPropertyString);
  }

  /// A flag (yes or no) or a number property, by its value.
  void setPropertyFlag(String name, bool value) {
    final namePointer = name.toNativeUtf8();
    final out = calloc<Int32>();
    try {
      out.value = value ? 1 : 0;
      _bindings.setProperty(
        handle,
        namePointer,
        MpvFormat.flag,
        out.cast<Void>(),
      );
    } finally {
      malloc.free(namePointer);
      calloc.free(out);
    }
  }

  void setPropertyDouble(String name, double value) {
    final namePointer = name.toNativeUtf8();
    final out = calloc<Double>();
    try {
      out.value = value;
      _bindings.setProperty(
        handle,
        namePointer,
        MpvFormat.double_,
        out.cast<Void>(),
      );
    } finally {
      malloc.free(namePointer);
      calloc.free(out);
    }
  }

  bool? getFlag(String name) {
    final namePointer = name.toNativeUtf8();
    final out = calloc<Int32>();
    try {
      final status = _bindings.getProperty(
        handle,
        namePointer,
        MpvFormat.flag,
        out.cast<Void>(),
      );
      return status < 0 ? null : out.value != 0;
    } finally {
      malloc.free(namePointer);
      calloc.free(out);
    }
  }

  int? getInt(String name) {
    final namePointer = name.toNativeUtf8();
    final out = calloc<Int64>();
    try {
      final status = _bindings.getProperty(
        handle,
        namePointer,
        MpvFormat.int64,
        out.cast<Void>(),
      );
      return status < 0 ? null : out.value;
    } finally {
      malloc.free(namePointer);
      calloc.free(out);
    }
  }

  double? getDouble(String name) {
    final namePointer = name.toNativeUtf8();
    final out = calloc<Double>();
    try {
      final status = _bindings.getProperty(
        handle,
        namePointer,
        MpvFormat.double_,
        out.cast<Void>(),
      );
      return status < 0 ? null : out.value;
    } finally {
      malloc.free(namePointer);
      calloc.free(out);
    }
  }

  String? getString(String name) {
    final namePointer = name.toNativeUtf8();
    try {
      final value = _bindings.getPropertyString(handle, namePointer);
      if (value.address == 0) return null;
      try {
        return value.toDartString();
      } finally {
        _bindings.free(value.cast<Void>());
      }
    } finally {
      malloc.free(namePointer);
    }
  }

  /// The next event waiting, or null when mpv has none.
  Pointer<MpvEvent>? nextEvent() {
    final event = _bindings.waitEvent(handle, 0);
    if (event.address == 0 || event.ref.eventId == MpvEventId.none) {
      return null;
    }
    return event;
  }

  int command(List<String> arguments) {
    final pointers = calloc<Pointer<Utf8>>(arguments.length + 1);
    final strings = <Pointer<Utf8>>[];
    try {
      for (var index = 0; index < arguments.length; index++) {
        final string = arguments[index].toNativeUtf8();
        strings.add(string);
        pointers[index] = string;
      }
      pointers[arguments.length] = nullptr;
      return _bindings.command(handle, pointers);
    } finally {
      for (final string in strings) {
        malloc.free(string);
      }
      calloc.free(pointers);
    }
  }

  void observeProperty(String name, int format) {
    final namePointer = name.toNativeUtf8();
    try {
      _bindings.observeProperty(handle, 0, namePointer, format);
    } finally {
      malloc.free(namePointer);
    }
  }

  void requestLogMessages(String level) {
    final levelPointer = level.toNativeUtf8();
    try {
      _bindings.requestLogMessages(handle, levelPointer);
    } finally {
      malloc.free(levelPointer);
    }
  }

  /// mpv calls [callback] on a thread of its own; null turns it off.
  void setWakeupCallback(
    NativeCallable<Void Function(Pointer<Void>)>? callback,
  ) {
    if (_destroyed) return;
    _bindings.setWakeupCallback(
      handle,
      callback?.nativeFunction ?? nullptr,
      nullptr,
    );
  }

  String? errorString(int code) {
    final text = _bindings.errorString(code);
    return text.address == 0 ? null : text.toDartString();
  }

  void destroy() {
    if (_destroyed) return;
    _destroyed = true;
    _bindings.terminateDestroy(handle);
  }

  int _withStrings(
    String name,
    String value,
    int Function(Pointer<Void>, Pointer<Utf8>, Pointer<Utf8>) call,
  ) {
    if (_destroyed) return -1;
    final namePointer = name.toNativeUtf8();
    final valuePointer = value.toNativeUtf8();
    try {
      return call(handle, namePointer, valuePointer);
    } finally {
      malloc.free(namePointer);
      malloc.free(valuePointer);
    }
  }
}
