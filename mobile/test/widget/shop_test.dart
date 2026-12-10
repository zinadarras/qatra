import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/app.dart';
import 'package:qatra/features/access/access_screen.dart';
import 'package:qatra/features/shop/shop_screen.dart';
import 'package:qatra/core/network/api_exception.dart';
import 'package:qatra/core/voice/voice_service.dart';
import 'package:qatra/models/product_type.dart';
import 'package:qatra/models/shop.dart';
import 'package:qatra/repositories/shop_repository.dart';
import 'package:qatra/routing/app_router.dart';
import 'package:qatra/services/locale_controller.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/services/session_controller.dart';

import '../support/fakes.dart';

class FakeShopRepository implements ShopRepository {
  final created = <Map<String, Object>>[];
  final orders = <Map<String, Object?>>[];
  var offers = <ShopOffer>[];

  @override
  Future<List<ShopOffer>> myOffers() async => offers;

  @override
  Future<ShopOffer> createOffer({required ProductType product, required int volumeMl, required double priceTnd, required String pickup}) async {
    created.add({'product': product, 'volume': volumeMl, 'price': priceTnd, 'pickup': pickup});
    final o = ShopOffer(
      id: 'o${created.length}', product: product, volumeMl: volumeMl, priceMillimes: (priceTnd * 1000).round(),
      pickup: pickup, active: true, available: 0, readyBottles: 0, waitingOrders: 0,
    );
    offers = [...offers, o];
    return o;
  }

  @override
  Future<ShopOffer> updateOffer(String id, {double? priceTnd, String? pickup, bool? active}) async => offers.first;

  @override
  Future<List<PublicOffer>> catalogue() async => const [
        PublicOffer(offerId: 'offer-1', product: ProductType.ward, volumeMl: 500, priceMillimes: 12500, pickup: 'Souk Nabeul, Thursday', available: 3, locality: 'Dar Chaabane', ratio: 1),
      ];

  @override
  Future<OrderPlaced> order({required String offerId, required int quantity, required String name, required String phone, String? message}) async {
    orders.add({'offer': offerId, 'quantity': quantity, 'name': name, 'phone': phone, 'message': message});
    return OrderPlaced(trackingCode: 'C-7K3MPX2Q', totalMillimes: 12500 * quantity, pickup: 'Souk Nabeul, Thursday');
  }

  @override
  Future<OrderTracking> track(String code) async {
    if (code != 'C-7K3MPX2Q') throw const ApiException(status: 404, code: 'NOT_FOUND', voiceKey: 'err_not_found');
    return OrderTracking.fromJson({
      'tracking_code': code, 'status': 'confirmed', 'product_type': 'ward', 'volume_ml': 500, 'quantity': 2,
      'total_millimes': 25000, 'pickup': 'Souk Nabeul, Thursday', 'locality': 'Dar Chaabane',
      'created_at': '2026-12-06T09:00:00Z', 'updated_at': '2026-12-06T10:00:00Z',
    });
  }
}

Future<FakeShopRepository> pumpAt(WidgetTester tester, String location, {bool signedIn = false}) async {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 2.5;
  addTearDown(tester.view.reset);
  final shop = FakeShopRepository();
  final container = ProviderContainer(overrides: [
    preferencesStoreProvider.overrideWithValue(MemoryPreferencesStore('en')),
    sessionStorageProvider.overrideWithValue(MemorySessionStorage()..token = signedIn ? 'tok' : null),
    accessRepositoryProvider.overrideWithValue(FakeAccessRepository()),
    batchesRepositoryProvider.overrideWithValue(FakeBatchesRepository()),
    dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
    alertsRepositoryProvider.overrideWithValue(FakeAlertsRepository()),
    devicesRepositoryProvider.overrideWithValue(FakeDevicesRepository()),
    sellingRepositoryProvider.overrideWithValue(FakeSellingRepository()),
    shopRepositoryProvider.overrideWithValue(shop),
    voiceServiceProvider.overrideWithValue(const PendingVoiceService()),
  ]);
  addTearDown(container.dispose);
  await container.read(localeControllerProvider.notifier).restore();
  await container.read(sessionControllerProvider.notifier).restore();
  await tester.pumpWidget(UncontrolledProviderScope(container: container, child: const QatraApp()));
  await tester.pumpAndSettle();
  container.read(routerProvider).go(location);
  await tester.pumpAndSettle();
  return shop;
}

void main() {
  testWidgets('a buyer with no code finds the shop from the first screen', (tester) async {
    await pumpAt(tester, '/access');
    expect(find.byType(AccessScreen), findsOneWidget);
    await tester.tap(find.text('Shop'));
    await tester.pumpAndSettle();
    expect(find.byType(ShopScreen), findsOneWidget);
  });

  testWidgets('a buyer orders from the public shop without any code and gets a tracking code', (tester) async {
    final shop = await pumpAt(tester, '/shop');
    expect(find.text('Enter your code'), findsNothing); // public: no login
    expect(find.text('Rose water'), findsOneWidget);
    expect(find.text('12.5 TND'), findsOneWidget);
    expect(find.textContaining('3 left'), findsOneWidget);

    await tester.tap(find.text('Order'));
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('plus').first);
    await tester.pump();
    final fields = find.byType(TextField); // name, phone, note
    await tester.enterText(fields.at(0), 'Salma');
    await tester.enterText(fields.at(1), '+216 98 123 456');
    await tester.enterText(fields.at(2), 'Merci');
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Send'));
    await tester.tap(find.text('Send'));
    await tester.pumpAndSettle();

    expect(shop.orders.single, {'offer': 'offer-1', 'quantity': 2, 'name': 'Salma', 'phone': '+216 98 123 456', 'message': 'Merci'});
    expect(find.text('C-7K3MPX2Q'), findsOneWidget);
    expect(find.textContaining('25 TND'), findsOneWidget);

    await tester.tap(find.descendant(of: find.byType(AlertDialog), matching: find.text('Track an order')));
    await tester.pumpAndSettle();
    expect(find.text('Accepted'), findsOneWidget); // status steps
  });

  testWidgets('tracking: a wrong code says so; the right one shows the steps', (tester) async {
    await pumpAt(tester, '/track');
    await tester.enterText(find.byType(TextField), 'c-wrong');
    await tester.tap(find.text('Track'));
    await tester.pumpAndSettle();
    expect(find.text('Order not found'), findsOneWidget);

    await tester.enterText(find.byType(TextField), 'c-7k3mpx2q');
    await tester.tap(find.text('Track'));
    await tester.pumpAndSettle();
    expect(find.textContaining('× 2'), findsOneWidget);
    expect(find.textContaining('25 TND'), findsOneWidget);
    expect(find.byIcon(Icons.check_circle_rounded), findsNWidgets(2)); // new, accepted
  });

  testWidgets('her shop: a new offer sends product, size, price and pickup', (tester) async {
    final shop = await pumpAt(tester, '/my-shop', signedIn: true);
    expect(find.text('No offers in the shop yet'), findsOneWidget);
    await tester.tap(find.text('Add an offer'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('1000 ml'));
    final fields = find.byType(TextField); // price, pickup
    await tester.enterText(fields.at(0), '30');
    await tester.enterText(fields.at(1), 'Souk Nabeul, Thursday');
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Save'));
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(shop.created.single, {'product': ProductType.zhar, 'volume': 1000, 'price': 30.0, 'pickup': 'Souk Nabeul, Thursday'});
    expect(find.text('0 available'), findsOneWidget);
    expect(find.text('No bottles for this offer. Bottle a batch you decided to sell.'), findsOneWidget);
  });
}
