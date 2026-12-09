import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/core/voice/voice_service.dart';
import 'package:qatra/models/product_type.dart';
import 'package:qatra/models/selling.dart';
import 'package:qatra/routing/app_router.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';

import '../support/fakes.dart';

Future<(ProviderContainer, FakeSellingRepository)> pumpAt(WidgetTester tester, String location,
    {bool signedIn = false, FakeSellingRepository? selling}) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);
  final sell = selling ?? FakeSellingRepository();
  final storage = MemorySessionStorage()..token = signedIn ? 'tok' : null;
  final container = ProviderContainer(overrides: [
    preferencesStoreProvider.overrideWithValue(MemoryPreferencesStore('en')),
    sessionStorageProvider.overrideWithValue(storage),
    accessRepositoryProvider.overrideWithValue(FakeAccessRepository()),
    batchesRepositoryProvider.overrideWithValue(FakeBatchesRepository()),
    dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
    alertsRepositoryProvider.overrideWithValue(FakeAlertsRepository()),
    devicesRepositoryProvider.overrideWithValue(FakeDevicesRepository()),
    sellingRepositoryProvider.overrideWithValue(sell),
    voiceServiceProvider.overrideWithValue(const PendingVoiceService()),
  ]);
  addTearDown(container.dispose);
  await container.read(localeControllerProvider.notifier).restore();
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  container.read(routerProvider).go(location);
  await tester.pumpAndSettle();
  return (container, sell);
}

void main() {
  testWidgets('a buyer opens a bottle page without any code and pre-orders', (tester) async {
    final (_, sell) = await pumpAt(tester, '/p/good-token');
    expect(find.text('Enter your code'), findsNothing); // not redirected to the access screen
    expect(find.text('QT-3T36WY'), findsOneWidget);
    expect(find.text('Weighed at the still'), findsOneWidget);
    expect(find.text('Dar Chaabane'), findsOneWidget);

    await tester.scrollUntilVisible(find.text('Send'), 200, scrollable: find.byType(Scrollable).first);
    final fields = find.byType(TextField); // name, phone, pickup place
    await tester.enterText(fields.at(0), 'Salma');
    await tester.enterText(fields.at(1), '+216 98 123 456');
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Send'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();

    expect(sell.preorders.single, {'token': 'good-token', 'quantity': 1, 'name': 'Salma', 'phone': '+216 98 123 456', 'pickup': ''});
    expect(find.text('Your order was sent to the producer'), findsOneWidget);
  });

  testWidgets('an unknown bottle shows a clear message', (tester) async {
    await pumpAt(tester, '/p/other-token');
    expect(find.text('Unknown bottle'), findsOneWidget);
  });

  testWidgets('end of a souk day: returns and price go to the backend, which computes the total', (tester) async {
    final sell = FakeSellingRepository()
      ..soukOverview = const SoukOverview(
        open: OpenSoukDay(id: 'd1', marketName: 'Souk Nabeul', taken: [
          BottleGroup(productType: ProductType.zhar, volumeMl: 500, count: 3),
        ]),
        available: [],
        history: [],
      );
    await pumpAt(tester, '/souk', signedIn: true, selling: sell);
    expect(find.text('Souk Nabeul'), findsOneWidget);

    await tester.tap(find.text('End the day'));
    await tester.pumpAndSettle();
    final end = find.ancestor(of: find.text('End the day').last, matching: find.byWidgetPredicate((w) => w is FilledButton));
    expect(tester.widget<FilledButton>(end).onPressed, isNull); // no price yet: nothing invented

    final plus = find.bySemanticsLabel('plus');
    await tester.tap(plus.at(0)); // 1 bottle came back
    await tester.pump();
    await tester.tap(plus.at(1)); // price 0.5
    await tester.pump();
    await tester.tap(plus.at(1)); // price 1
    await tester.pumpAndSettle();
    await tester.tap(end);
    await tester.pumpAndSettle();

    final line = sell.closed.single.single;
    expect((line.productType, line.volumeMl, line.returned, line.priceMillimes), (ProductType.zhar, 500, 1, 1000));
    expect(find.text('2 TND'), findsOneWidget); // total calculated by the backend (fake)
  });
}
