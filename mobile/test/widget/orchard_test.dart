import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/core/voice/voice_service.dart';
import 'package:qatra/models/orchard.dart';
import 'package:qatra/routing/app_router.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';

import '../support/fakes.dart';

final now = DateTime.now();

OrchardSensor sensor({int? threshold = 2500, bool? needsWater, int? soil = 2300, double? temp = 21.4, double? hum = 61}) =>
    OrchardSensor(
      id: 'sensor-1',
      label: 'Olive trees',
      threshold: threshold,
      needsWater: needsWater,
      soilRaw: soil,
      soilAt: soil == null ? null : now.subtract(const Duration(minutes: 20)),
      airTempC: temp,
      airHumidityPct: hum,
      airAt: temp == null && hum == null ? null : now.subtract(const Duration(minutes: 20)),
    );

final history = [
  for (var i = 0; i < 12; i++) SensorReading(at: now.subtract(Duration(hours: 12 - i)), soilRaw: 1800 + i * 60),
];

Future<void> openOrchard(WidgetTester tester, List<OrchardSensor> sensors) async {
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
    orchardRepositoryProvider.overrideWithValue(FakeOrchardRepository(sensors, history)),
    voiceServiceProvider.overrideWithValue(const PendingVoiceService()),
  ]);
  addTearDown(container.dispose);
  await container.read(localeControllerProvider.notifier).restore();
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  container.read(routerProvider).push('/orchard');
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('no sensor yet: the orchard says so, calmly', (tester) async {
    await openOrchard(tester, []);
    expect(find.text('No sensor in the orchard'), findsOneWidget); // empty state
  });

  testWidgets('dry soil (decided by the backend): "the trees need water", the air, and the curve', (tester) async {
    await openOrchard(tester, [sensor(needsWater: true, soil: 2700)]);
    expect(find.text('The trees need water'), findsOneWidget);
    expect(find.text('Water the trees.'), findsOneWidget);
    expect(find.text('Olive trees'), findsOneWidget);
    expect(find.text('21°C'), findsOneWidget);
    expect(find.text('61%'), findsOneWidget);
    expect(find.text('Soil moisture'), findsOneWidget);
    expect(find.textContaining('2700'), findsNothing); // the raw value is never shown
  });

  testWidgets('moist soil, and a sensor not set up yet', (tester) async {
    await openOrchard(tester, [sensor(needsWater: false)]);
    expect(find.text('The soil is moist'), findsOneWidget);
    expect(find.text('The trees need water'), findsNothing);
  });

  testWidgets('no threshold yet: says the sensor is not set up, never guesses', (tester) async {
    await openOrchard(tester, [sensor(threshold: null, needsWater: null, soil: 3900)]);
    expect(find.text('The sensor is not set up yet'), findsOneWidget);
    expect(find.text('The trees need water'), findsNothing);
  });
}
