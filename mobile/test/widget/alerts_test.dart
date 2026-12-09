import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/core/voice/voice_service.dart';
import 'package:qatra/features/alerts/alert_watcher.dart';
import 'package:qatra/features/batches/batch_detail_screen.dart';
import 'package:qatra/features/alerts/alerts_controller.dart';
import 'package:qatra/features/orchard/orchard_screen.dart';
import 'package:qatra/models/alert.dart';
import 'package:qatra/models/product_type.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';

import '../support/fakes.dart';

AppAlert hot(String id, {bool seen = false}) => AppAlert(
    id: id,
    batchId: 'batch-$id',
    batchCode: '260410-AB12',
    productType: ProductType.zhar,
    valueC: 52,
    thresholdC: 45,
    createdAt: DateTime(2026, 12, 7, 9),
    seen: seen);

AppAlert dry(String id) => AppAlert(
    id: id,
    kind: AlertKind.orchardDry,
    sensorId: 'sensor-1',
    sensorLabel: 'Olive trees',
    createdAt: DateTime(2026, 12, 7, 9),
    seen: false);

Future<(FakeAlertsRepository, ProviderContainer)> pumpApp(WidgetTester tester, List<AppAlert> atStart) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);
  final alerts = FakeAlertsRepository()..items = atStart;
  final container = ProviderContainer(overrides: [
    preferencesStoreProvider.overrideWithValue(MemoryPreferencesStore('en')),
    sessionStorageProvider.overrideWithValue(MemorySessionStorage()..token = 'tok'),
    accessRepositoryProvider.overrideWithValue(FakeAccessRepository()),
    batchesRepositoryProvider.overrideWithValue(FakeBatchesRepository()),
    dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
    alertsRepositoryProvider.overrideWithValue(alerts),
    orchardRepositoryProvider.overrideWithValue(FakeOrchardRepository()),
    voiceServiceProvider.overrideWithValue(const PendingVoiceService()),
  ]);
  addTearDown(container.dispose);
  await container.read(localeControllerProvider.notifier).restore();
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  return (alerts, container);
}

Future<void> nextPoll(WidgetTester tester) async {
  await tester.pump(alertPollInterval);
  await tester.pump();
  await tester.pump(const Duration(milliseconds: 400));
}

void main() {
  testWidgets('alerts waiting at start are on the home screen, not thrown at her', (tester) async {
    await pumpApp(tester, [hot('old'), hot('done', seen: true)]);
    expect(find.byType(AlertScreen), findsNothing);
    expect(find.text('The cooling water got too hot'), findsOneWidget); // one banner: the seen one is not shown
  });

  testWidgets('a NEW alert opens the alert screen over any page; "Got it" marks it seen', (tester) async {
    final (alerts, _) = await pumpApp(tester, []);
    await nextPoll(tester);
    expect(find.byType(AlertScreen), findsNothing);

    alerts.items = [hot('new')];
    await nextPoll(tester);
    expect(find.byType(AlertScreen), findsOneWidget);
    expect(find.text('52°C'), findsOneWidget);

    await tester.tap(find.text('Got it'));
    await tester.pumpAndSettle();
    expect(find.byType(AlertScreen), findsNothing);
    expect(alerts.seen, ['new']);
    expect(find.text('The cooling water got too hot'), findsNothing); // no banner left

    // the same alert, still unseen on the server for a moment, is not shown twice
    await nextPoll(tester);
    expect(find.byType(AlertScreen), findsNothing);
  });

  testWidgets('"Open the batch" goes to that batch', (tester) async {
    final (alerts, _) = await pumpApp(tester, []);
    alerts.items = [hot('new')];
    await nextPoll(tester);
    await tester.tap(find.text('Open the batch'));
    await tester.pumpAndSettle();
    expect(alerts.seen, ['new']);
    final detail = tester.widget<BatchDetailScreen>(find.byType(BatchDetailScreen));
    expect(detail.batchId, 'batch-new');
  });

  testWidgets('a watering recommendation: its own screen, then "See the orchard" opens her orchard', (tester) async {
    final (alerts, _) = await pumpApp(tester, []);
    alerts.items = [dry('w1')];
    await nextPoll(tester);
    expect(find.byType(AlertScreen), findsOneWidget);
    Finder onScreen(Finder f) => find.descendant(of: find.byType(AlertScreen), matching: f);
    expect(onScreen(find.text('The trees need water')), findsOneWidget);
    expect(onScreen(find.text('Water the trees.')), findsOneWidget);
    expect(onScreen(find.text('Olive trees')), findsOneWidget);
    expect(onScreen(find.textContaining('°C')), findsNothing);
    expect(AlertScreen.spokenFor(dry('w1')), ['label_needs_water', 'label_water_trees']);

    await tester.tap(find.text('See the orchard'));
    await tester.pumpAndSettle();
    expect(alerts.seen, ['w1']);
    expect(find.byType(OrchardScreen), findsOneWidget);
  });

  testWidgets('a waiting watering recommendation is a blue banner on the home screen', (tester) async {
    await pumpApp(tester, [dry('w1'), hot('h1')]);
    expect(find.text('The trees need water'), findsOneWidget);
    expect(find.text('Olive trees'), findsOneWidget);
    expect(find.text('The cooling water got too hot'), findsOneWidget);
  });
}
