import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/product_type.dart';
import '../../models/shop.dart';
import '../../services/providers.dart';
import '../dashboard/dashboard_providers.dart';
import '../selling/selling_providers.dart';

final myOffersProvider =
    FutureProvider.autoDispose<List<ShopOffer>>((ref) => ref.watch(shopRepositoryProvider).myOffers());

final catalogueProvider =
    FutureProvider.autoDispose<List<PublicOffer>>((ref) => ref.watch(shopRepositoryProvider).catalogue());

final trackingProvider = FutureProvider.autoDispose.family<OrderTracking, String>(
  (ref, code) => ref.watch(shopRepositoryProvider).track(code),
);

/// Her shop changes; each refreshes the views it affects.
class ShopActions {
  ShopActions(this._ref);
  final Ref _ref;

  Future<void> createOffer(
      {required ProductType product, required int volumeMl, required double priceTnd, required String pickup}) async {
    await _ref
        .read(shopRepositoryProvider)
        .createOffer(product: product, volumeMl: volumeMl, priceTnd: priceTnd, pickup: pickup);
    _ref.invalidate(myOffersProvider);
  }

  Future<void> updateOffer(String id, {double? priceTnd, String? pickup, bool? active}) async {
    await _ref.read(shopRepositoryProvider).updateOffer(id, priceTnd: priceTnd, pickup: pickup, active: active);
    _ref.invalidate(myOffersProvider);
  }

  /// A buyer orders from the public shop.
  Future<OrderPlaced> order(
      {required String offerId,
      required int quantity,
      required String name,
      required String phone,
      String? message}) async {
    final placed = await _ref
        .read(shopRepositoryProvider)
        .order(offerId: offerId, quantity: quantity, name: name, phone: phone, message: message);
    _ref
      ..invalidate(catalogueProvider)
      ..invalidate(ordersProvider)
      ..invalidate(dashboardProvider);
    return placed;
  }
}

final shopActionsProvider = Provider((ref) => ShopActions(ref));
