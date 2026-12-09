import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/core/voice/voice_service.dart';
import 'package:qatra/models/market.dart';
import 'package:qatra/models/product_type.dart';
import 'package:qatra/repositories/market_repository.dart';
import 'package:qatra/routing/app_router.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';

import '../support/fakes.dart';

class FakeMarketRepository implements MarketRepository {
  final asked = <ProductType>[];
  final reports = <Map<String, Object>>[];

  @override
  Future<WhereToSell> whereToSell(ProductType product) async {
    asked.add(product);
    return WhereToSell.fromJson({
      'product_type': product.code,
      'today': '2026-12-05',
      'souk_prices': product == ProductType.zhar
          ? [
              {'market_name': 'Souk Nabeul', 'price_per_litre_millimes': 26000, 'observations': 3, 'last_seen_on': '2026-12-01'},
              {'market_name': 'Souk Grombalia', 'price_per_litre_millimes': 22000, 'observations': 1, 'last_seen_on': '2026-11-20'},
            ]
          : <Object>[],
      'public_prices': [
        {
          'channel': 'online_shop', 'median_per_litre_millimes': 51200, 'min_per_litre_millimes': 51200,
          'max_per_litre_millimes': 68000, 'observations': 2, 'from_year': 2025, 'to_year': 2026, 'sources': ['seniatna.tn'],
        },
      ],
      'trends': {'strong_months': [4, 5], 'top_regions': ['Nabeul'], 'period': ['2021-12-01', '2026-10-01'], 'source': 'Google Trends (Tunisia)'},
      'advice': {
        'kind': 'keep_some',
        'reason': 'peak_soon',
        'days': 30,
        'event': {'name_ar': 'رمضان', 'name_fr': 'Ramadan', 'name_en': 'Ramadan', 'kind': 'peak', 'starts_on': '2027-02-07', 'to_confirm': true},
      },
      'calendar': [
        {'name_ar': 'رمضان', 'name_fr': 'Ramadan', 'name_en': 'Ramadan', 'kind': 'peak', 'date': '2027-02-07', 'ends_on': '2027-03-08', 'to_confirm': true, 'recurring': false},
        {'name_ar': 'سوق', 'name_fr': 'Souk', 'name_en': 'Monday souk', 'kind': 'souk', 'weekday': 1, 'date': '2026-12-07', 'to_confirm': false, 'recurring': true},
        {'name_ar': 'سوق قربة', 'name_fr': 'Souk de Korba', 'name_en': 'Korba souk', 'kind': 'souk', 'weekday': 6, 'date': '2026-12-12', 'to_confirm': true, 'recurring': true, 'cited_by': 2},
      ],
      'survey_channel_prices': product == ProductType.zhar
          ? [
              {'channel': 'intermediaire', 'median_per_litre_millimes': 23000, 'sales': 3},
              {'channel': 'maison', 'median_per_litre_millimes': 30000, 'sales': 4}, // no outlet for it: not shown
            ]
          : <Object>[],
    });
  }

  @override
  Future<PriceSuggestion> priceSuggestion(ProductType product, {String? batchId}) async => PriceSuggestion.fromJson({
        'product_type': product.code,
        'batch_id': batchId,
        'reference': product == ProductType.zhar ? {'median_per_litre_millimes': 20000, 'observations': 4, 'window_days': 7} : null,
        'concentrated': null,
        'peak': {'name_ar': 'رمضان', 'name_fr': 'Ramadan', 'name_en': 'Ramadan'},
        'cost_per_litre_millimes': null,
        'per_litre': null,
        'per_bottle': product == ProductType.zhar
            ? [
                {'volume_ml': 250, 'low': 5400, 'mid': 6000, 'high': 6600},
                {'volume_ml': 500, 'low': 10800, 'mid': 12000, 'high': 13200},
                {'volume_ml': 1000, 'low': 21600, 'mid': 24000, 'high': 26400},
              ]
            : <Object>[],
      });

  @override
  Future<int> reportPrice({required ProductType product, required String market, required int volumeMl, required double priceTnd}) async {
    reports.add({'product': product, 'market': market, 'volume': volumeMl, 'price': priceTnd});
    return 24000;
  }
}

Future<FakeMarketRepository> pumpWhereToSell(WidgetTester tester) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);
  final market = FakeMarketRepository();
  final container = ProviderContainer(overrides: [
    preferencesStoreProvider.overrideWithValue(MemoryPreferencesStore('en')),
    sessionStorageProvider.overrideWithValue(MemorySessionStorage()..token = 'tok'),
    accessRepositoryProvider.overrideWithValue(FakeAccessRepository()),
    batchesRepositoryProvider.overrideWithValue(FakeBatchesRepository()),
    dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
    alertsRepositoryProvider.overrideWithValue(FakeAlertsRepository()),
    devicesRepositoryProvider.overrideWithValue(FakeDevicesRepository()),
    sellingRepositoryProvider.overrideWithValue(FakeSellingRepository()),
    marketRepositoryProvider.overrideWithValue(market),
    voiceServiceProvider.overrideWithValue(const PendingVoiceService()),
  ]);
  addTearDown(container.dispose);
  await container.read(localeControllerProvider.notifier).restore();
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  container.read(routerProvider).go('/where-to-sell');
  await tester.pumpAndSettle();
  return market;
}

void main() {
  testWidgets('shows the advice, the best souk first, published prices, trends and the calendar', (tester) async {
    final market = await pumpWhereToSell(tester);
    expect(market.asked, [ProductType.zhar]);
    expect(find.text('Keep some for the season'), findsOneWidget);
    expect(find.text('Ramadan in 30 days'), findsOneWidget);
    expect(find.textContaining('Souk Nabeul'), findsOneWidget);
    expect(find.text('26 TND'), findsOneWidget);
    expect(find.textContaining('Best'), findsOneWidget);

    final list = find.byType(Scrollable).last;
    await tester.scrollUntilVisible(find.text('Online shops'), 200, scrollable: list);
    expect(find.text('51.2 TND'), findsOneWidget);
    await tester.scrollUntilVisible(find.textContaining('Busiest months'), 200, scrollable: list);
    expect(find.textContaining('April'), findsOneWidget);
    await tester.scrollUntilVisible(find.textContaining('Monday souk'), 200, scrollable: list);
    expect(find.textContaining('Every Monday'), findsOneWidget);
  });

  testWidgets('suggested price: one price per bottle size, with why; none without recent souk prices', (tester) async {
    final semantics = tester.ensureSemantics();
    await pumpWhereToSell(tester);
    expect(find.text('Suggested price'), findsOneWidget);
    expect(find.text('12 TND'), findsOneWidget); // 500 ml
    expect(find.text('10.8 – 13.2'), findsOneWidget);
    expect(find.text('+20% Ramadan'), findsOneWidget);
    expect(find.text('Production cost not set yet'), findsOneWidget);

    await tester.tap(find.bySemanticsLabel(RegExp('Rose water')).first);
    await tester.pumpAndSettle();
    expect(find.text('No souk prices recorded in the last 7 days: no suggested price.'), findsOneWidget);
    semantics.dispose();
  });

  testWidgets('field survey: a channel shows its survey price, a souk named by producers is in the calendar', (tester) async {
    await pumpWhereToSell(tester);
    final list = find.byType(Scrollable).last;
    await tester.scrollUntilVisible(find.text('Middleman'), 200, scrollable: list);
    expect(find.text('From the field survey:'), findsOneWidget); // only the middleman has one
    expect(find.text('23 TND'), findsOneWidget);
    expect(find.text('per litre · 3 sales'), findsOneWidget);
    expect(find.text('30 TND'), findsNothing);
    await tester.scrollUntilVisible(find.textContaining('Korba souk'), 200, scrollable: list);
    expect(find.textContaining('named by 2 producers'), findsOneWidget);
  });

  testWidgets('"I saw a price": the souk, the bottle size and its price go to the backend', (tester) async {
    final market = await pumpWhereToSell(tester);
    await tester.ensureVisible(find.text('I saw a price at the souk'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('I saw a price at the souk'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).at(0), 'Souk Nabeul');
    await tester.tap(find.text('250 ml'));
    await tester.enterText(find.byType(TextField).at(1), '7,5');
    await tester.pumpAndSettle();
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();

    expect(market.reports.single, {'product': ProductType.zhar, 'market': 'Souk Nabeul', 'volume': 250, 'price': 7.5});
    expect(find.text('Price saved, thank you'), findsOneWidget);
    expect(market.asked.length, 2); // prices refreshed after the report
  });

  testWidgets('choosing another product asks for its prices', (tester) async {
    final semantics = tester.ensureSemantics(); // the product buttons are labelled for screen readers
    final market = await pumpWhereToSell(tester);
    await tester.tap(find.bySemanticsLabel(RegExp('Rose water')).first);
    await tester.pumpAndSettle();
    expect(market.asked.last, ProductType.ward);
    expect(find.text('No prices yet. When you see a price at the souk, add it.'), findsOneWidget);
    semantics.dispose();
  });
}
