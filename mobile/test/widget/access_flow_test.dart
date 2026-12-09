import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/features/access/access_screen.dart';
import 'package:qatra/features/dashboard/dashboard_screen.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';
import 'package:qatra/shared/widgets/speaker_button.dart';

import '../support/fakes.dart';

Future<(ProviderContainer, FakeAccessRepository)> pumpApp(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);

  final access = FakeAccessRepository();
  final container = ProviderContainer(overrides: [
    preferencesStoreProvider.overrideWithValue(MemoryPreferencesStore()),
    sessionStorageProvider.overrideWithValue(MemorySessionStorage()),
    accessRepositoryProvider.overrideWithValue(access),
    batchesRepositoryProvider.overrideWithValue(FakeBatchesRepository()),
    dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
    alertsRepositoryProvider.overrideWithValue(FakeAlertsRepository()),
    devicesRepositoryProvider.overrideWithValue(FakeDevicesRepository()),
  ]);
  addTearDown(container.dispose);
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  return (container, access);
}

Future<void> typeCode(WidgetTester tester, String code) async {
  for (final d in code.split('')) {
    await tester.tap(find.text(d).last);
    await tester.pump();
  }
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('starts on the access screen, right-to-left, with a speaker button', (tester) async {
    await pumpApp(tester);
    expect(find.byType(AccessScreen), findsOneWidget);
    expect(Directionality.of(tester.element(find.byType(AccessScreen))), TextDirection.rtl);
    expect(find.byType(SpeakerButton), findsWidgets);
  });

  testWidgets('a wrong code shows the error and clears the keypad', (tester) async {
    final (_, access) = await pumpApp(tester);
    await typeCode(tester, '11111111');
    expect(access.codes, ['11111111']);
    expect(find.text('الكود موش صحيح'), findsOneWidget);
    expect(find.byType(AccessScreen), findsOneWidget);
  });

  testWidgets('the right code opens her workshop dashboard', (tester) async {
    final (container, access) = await pumpApp(tester);
    await typeCode(tester, '12345678');
    expect(access.codes, ['12345678']);
    expect(container.read(sessionControllerProvider), isA<SignedIn>());
    expect(find.byType(DashboardScreen), findsOneWidget);
    expect(find.text('Dar Fatma'), findsOneWidget);
    expect(find.byType(SpeakerButton), findsWidgets);
  });
}
