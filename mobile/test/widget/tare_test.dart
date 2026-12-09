import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/core/voice/voice_service.dart';
import 'package:qatra/features/workshop/box_section.dart';
import 'package:qatra/routing/app_router.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';

import '../support/fakes.dart';

Future<FakeDevicesRepository> pumpWorkshop(WidgetTester tester, FakeDevicesRepository devices) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);
  final container = ProviderContainer(overrides: [
    preferencesStoreProvider.overrideWithValue(MemoryPreferencesStore('en')),
    sessionStorageProvider.overrideWithValue(MemorySessionStorage()..token = 'tok'),
    accessRepositoryProvider.overrideWithValue(FakeAccessRepository()),
    batchesRepositoryProvider.overrideWithValue(FakeBatchesRepository()),
    dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
    alertsRepositoryProvider.overrideWithValue(FakeAlertsRepository()),
    devicesRepositoryProvider.overrideWithValue(devices),
    voiceServiceProvider.overrideWithValue(const PendingVoiceService()),
  ]);
  addTearDown(container.dispose);
  await container.read(localeControllerProvider.notifier).restore();
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  container.read(routerProvider).push('/workshop');
  await tester.pumpAndSettle();
  return devices;
}

Future<void> openTare(WidgetTester tester) async {
  await tester.scrollUntilVisible(find.text('Zero the scale'), 200, scrollable: find.byType(Scrollable).first);
  await tester.tap(find.text('Zero the scale'));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('empty the scale → zero it → the box answers → done, and it is in the history', (tester) async {
    final devices = await pumpWorkshop(tester, FakeDevicesRepository());
    await openTare(tester);
    expect(find.text('Take everything off the scale, or leave only the empty bucket.'), findsOneWidget);

    await tester.tap(find.text('Zero it'));
    await tester.pump();
    await tester.pump();
    expect(devices.requests, ['box-1']);
    expect(find.text('Waiting for the box…'), findsOneWidget);

    await tester.pump(TareSheet.poll);
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('The scale is at zero'), findsOneWidget);
    expect(find.text('Container weight: 0.84 kg'), findsOneWidget);

    await tester.tap(find.text('Back').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Zeroing history'));
    await tester.pumpAndSettle();
    expect(find.byType(TareHistoryScreen), findsOneWidget);
    expect(find.text('The scale is at zero'), findsOneWidget);
    expect(find.textContaining('From the phone'), findsOneWidget);
  });

  testWidgets('a refusal says why and offers to try again', (tester) async {
    final devices = await pumpWorkshop(tester, FakeDevicesRepository(answer: 'failed'));
    await openTare(tester);
    await tester.tap(find.text('Zero it'));
    await tester.pump();
    await tester.pump();
    await tester.pump(TareSheet.poll);
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('The box could not zero the scale'), findsOneWidget);
    expect(find.text('The scale was moving'), findsOneWidget);
    devices.answer = 'done';
    await tester.tap(find.text('Try again'));
    await tester.pump();
    await tester.pump();
    await tester.pump(TareSheet.poll);
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.text('The scale is at zero'), findsOneWidget);
    expect(devices.requests, hasLength(2));
  });

  testWidgets('while the box is offline the tare is not sent', (tester) async {
    final devices = await pumpWorkshop(tester, FakeDevicesRepository(online: false));
    expect(find.text('The box is not connected'), findsOneWidget);
    await tester.tap(find.text('Zero the scale'));
    await tester.pumpAndSettle();
    expect(find.text('Zero it'), findsNothing);
    expect(devices.requests, isEmpty);
  });
}
