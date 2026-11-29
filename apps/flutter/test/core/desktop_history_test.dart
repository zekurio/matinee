import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:matinee/core/desktop_history.dart';

void main() {
  late ProviderContainer container;
  late HistorySteps history;

  setUp(() {
    container = ProviderContainer();
    addTearDown(container.dispose);
    history = container.read(historyStepsProvider.notifier);
  });

  HistoryState state() => container.read(historyStepsProvider);

  test('a first page has nowhere to go', () {
    history.record('/');
    expect(state().canGoBack, isFalse);
    expect(state().canGoForward, isFalse);
  });

  test('repeating the page showing moves nothing', () {
    history
      ..record('/')
      ..record('/media')
      ..record('/media');
    expect(state().back, ['/']);
    expect(state().canGoForward, isFalse);
  });

  test('Back and Forward walk the pages, as a browser does', () {
    history
      ..record('/')
      ..record('/media')
      ..record('/title/1');

    expect(history.back(), '/media');
    history.record('/media');
    expect(history.back(), '/');
    expect(state().forward, ['/title/1']);

    expect(history.forward(), '/title/1');
    history.record('/title/1');
    expect(state().back, ['/', '/media']);
    expect(state().canGoForward, isFalse);
  });

  test('a new page drops what was ahead', () {
    history
      ..record('/')
      ..record('/media')
      ..record('/title/1');
    final back = history.back();
    history.record(back!);
    expect(state().canGoForward, isTrue);

    history.record('/search');
    expect(state().canGoForward, isFalse);
    expect(state().back, ['/', '/media']);
  });

  // Settings changes section in place, so Back still leaves the dialog for
  // the page it opened over.
  test('a page replaced keeps the history around it', () {
    history
      ..record('/')
      ..record('/settings/appearance')
      ..replace('/settings/about')
      ..record('/settings/about');
    expect(state().back, ['/']);
    expect(state().canGoForward, isFalse);
    expect(history.back(), '/');
  });

  test('Back and Forward at the ends lead nowhere', () {
    history.record('/');
    expect(history.back(), isNull);
    expect(history.forward(), isNull);
  });

  // A rail destination is a new page even when it's the one a Back left
  // ahead, as a link to that page is in a browser.
  test('a page picked starts a new history where a Back left one', () {
    history
      ..record('/')
      ..record('/media');
    history.record(history.back()!);
    expect(state().canGoForward, isTrue);

    history
      ..fresh()
      ..record('/media');
    expect(state().back, ['/']);
    expect(state().canGoForward, isFalse);
  });
}
