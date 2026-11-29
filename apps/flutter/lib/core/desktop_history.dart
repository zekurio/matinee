import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Where the desktop bar's Back and Forward lead, as a browser's history
/// does: the pages visited before this one, and the ones a Back left ahead.
/// A new page drops whatever was ahead, as a browser does, and a Back or a
/// Forward moves between the two lists on its own: recording the page it
/// lands on is what moves it.
@immutable
class HistoryState {
  const HistoryState({required this.back, required this.forward});

  /// The pages before this one, oldest first.
  final List<String> back;

  /// The pages a Back left ahead, nearest first.
  final List<String> forward;

  bool get canGoBack => back.isNotEmpty;
  bool get canGoForward => forward.isNotEmpty;
}

class HistorySteps extends Notifier<HistoryState> {
  /// The page showing, null until the first one is recorded.
  String? _current;

  /// Set by [fresh] for a page the app went to on purpose, so [record] takes
  /// it as a new page even when it is the one a Back left ahead.
  var _fresh = false;

  @override
  HistoryState build() => const HistoryState(back: [], forward: []);

  /// Says the next page is one the person picked, not a Back or a Forward:
  /// a rail's destination, a search, or the account's menu. A page they
  /// picked starts a new history even when it was also the page ahead.
  void fresh() => _fresh = true;

  /// Takes [location] as the page showing in place of the last one, as
  /// Settings changing section replaces its entry: the pages behind and
  /// ahead stay as they were.
  void replace(String location) {
    if (_current == null) {
      record(location);
      return;
    }
    _current = location;
  }

  /// Takes [location] as the page showing. Repeating the one already there
  /// changes nothing, so a page that builds again doesn't move the history.
  void record(String location) {
    final current = _current;
    if (location == current) return;
    _current = location;
    final back = [...state.back];
    final forward = [...state.forward];
    final fresh = _fresh;
    _fresh = false;
    if (!fresh && forward.isNotEmpty && forward.last == location) {
      // A Forward: the page it left is behind now, and this one was ahead.
      forward.removeLast();
      if (current != null) back.add(current);
    } else if (!fresh && back.isNotEmpty && back.last == location) {
      // A Back: the reverse, as a browser's back step does.
      back.removeLast();
      if (current != null) forward.add(current);
    } else {
      if (current != null) back.add(current);
      forward.clear();
    }
    state = HistoryState(back: back, forward: forward);
  }

  /// Where Back leads, or null when it leads nowhere. [record] moves the
  /// lists once the router lands there.
  String? back() => state.back.isEmpty ? null : state.back.last;

  /// Where Forward leads, or null when it leads nowhere.
  String? forward() => state.forward.isEmpty ? null : state.forward.last;
}

/// The desktop bar's history. One for the app, since the rail and the bar
/// sit above pages that come and go.
final historyStepsProvider = NotifierProvider<HistorySteps, HistoryState>(
  HistorySteps.new,
);
