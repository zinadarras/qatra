import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'features/alerts/alert_watcher.dart';
import 'l10n/l10n.dart';
import 'routing/app_router.dart';
import 'services/locale_controller.dart';
import 'theme/app_theme.dart';

class QatraApp extends ConsumerWidget {
  const QatraApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return MaterialApp.router(
      title: 'QATRA',
      debugShowCheckedModeBanner: false,
      theme: buildQatraTheme(),
      // Chosen in the app (Arabic by default); direction follows: RTL for Arabic, LTR otherwise.
      locale: ref.watch(localeControllerProvider).locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: const [
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      routerConfig: ref.watch(routerProvider),
      // Alerts open over any screen.
      builder: (_, child) => AlertWatcher(child: child ?? const SizedBox.shrink()),
      scrollBehavior: const _NativeScroll(),
    );
  }
}

/// iOS-style rubber-band scrolling on every list, with no Android glow.
class _NativeScroll extends MaterialScrollBehavior {
  const _NativeScroll();

  @override
  ScrollPhysics getScrollPhysics(BuildContext context) =>
      const BouncingScrollPhysics(parent: AlwaysScrollableScrollPhysics());

  @override
  Widget buildOverscrollIndicator(BuildContext context, Widget child, ScrollableDetails details) => child;
}
