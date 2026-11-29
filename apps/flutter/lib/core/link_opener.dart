import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import 'device.dart';
import 'session.dart';

/// Opens [url] in the system browser, for the person to read or act on
/// there. Nothing comes back from it.
typedef LinkOpener = Future<void> Function(Uri url);

/// A Custom Tab in the browser on mobile, over the same bridge as browser
/// sign-in. Desktops open the system's browser directly and return at once.
/// Where a browser can't open, nothing happens.
final linkOpenerProvider = Provider<LinkOpener>((ref) {
  if (isDesktopTarget) {
    return (url) async {
      try {
        await launchUrl(url, mode: LaunchMode.externalApplication);
      } on Object {
        // A link that can't open is no worse than one never tapped.
      }
    };
  }
  final web = ref.watch(webAuthenticatorProvider);
  return (url) async {
    try {
      await web.authenticate((_) => url);
    } on Object {
      // A link that can't open is no worse than one never tapped.
    }
  };
});
