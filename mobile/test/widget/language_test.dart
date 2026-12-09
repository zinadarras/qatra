import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/features/access/access_screen.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';
import 'package:qatra/shared/widgets/language_button.dart';

import '../support/fakes.dart';

Future<(ProviderContainer, MemoryPreferencesStore)> pumpApp(WidgetTester tester, {String? savedLocale}) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);

  final prefs = MemoryPreferencesStore(savedLocale);
  final container = ProviderContainer(overrides: [
    preferencesStoreProvider.overrideWithValue(prefs),
    sessionStorageProvider.overrideWithValue(MemorySessionStorage()),
    accessRepositoryProvider.overrideWithValue(FakeAccessRepository()),
    batchesRepositoryProvider.overrideWithValue(FakeBatchesRepository()),
    dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
    alertsRepositoryProvider.overrideWithValue(FakeAlertsRepository()),
    devicesRepositoryProvider.overrideWithValue(FakeDevicesRepository()),
  ]);
  addTearDown(container.dispose);
  await container.read(localeControllerProvider.notifier).restore();
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  return (container, prefs);
}

TextDirection directionOfAccess(WidgetTester tester) => Directionality.of(tester.element(find.byType(AccessScreen)));

Future<void> pick(WidgetTester tester, String nativeName) async {
  await tester.tap(find.byType(LanguageButton));
  await tester.pumpAndSettle();
  await tester.tap(find.text(nativeName));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('Arabic, right-to-left, by default', (tester) async {
    await pumpApp(tester);
    expect(find.text('دخّلي الكود متاعك'), findsOneWidget);
    expect(directionOfAccess(tester), TextDirection.rtl);
    expect(find.byType(LanguageButton), findsOneWidget);
  });

  testWidgets('switches to English (left-to-right) and remembers it', (tester) async {
    final (_, prefs) = await pumpApp(tester);
    await pick(tester, 'English');
    expect(find.text('Enter your code'), findsOneWidget);
    expect(directionOfAccess(tester), TextDirection.ltr);
    expect(prefs.locale, 'en');
  });

  testWidgets('switches to French, then back to Arabic', (tester) async {
    final (_, prefs) = await pumpApp(tester);
    await pick(tester, 'Français');
    expect(find.text('Entrez votre code'), findsOneWidget);
    await pick(tester, 'العربية');
    expect(find.text('دخّلي الكود متاعك'), findsOneWidget);
    expect(directionOfAccess(tester), TextDirection.rtl);
    expect(prefs.locale, 'ar');
  });

  testWidgets('starts in the language saved last time', (tester) async {
    await pumpApp(tester, savedLocale: 'fr');
    expect(find.text('Entrez votre code'), findsOneWidget);
    expect(directionOfAccess(tester), TextDirection.ltr);
  });

  testWidgets('an unknown saved value falls back to Arabic', (tester) async {
    await pumpApp(tester, savedLocale: 'de');
    expect(find.text('دخّلي الكود متاعك'), findsOneWidget);
  });
}
