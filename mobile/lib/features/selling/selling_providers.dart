import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/batch.dart';
import '../../models/product_type.dart';
import '../../models/selling.dart';
import '../../repositories/selling_repository.dart';
import '../../services/providers.dart';
import '../batches/batches_providers.dart';
import '../dashboard/dashboard_providers.dart';

final batchBottlesProvider = FutureProvider.autoDispose.family<BatchBottles, String>(
  (ref, batchId) => ref.watch(sellingRepositoryProvider).bottles(batchId),
);

final soukProvider = FutureProvider.autoDispose<SoukOverview>((ref) => ref.watch(sellingRepositoryProvider).souk());

final earningsProvider = FutureProvider.autoDispose<Earnings>((ref) => ref.watch(sellingRepositoryProvider).earnings());

final ordersProvider = FutureProvider.autoDispose<List<Order>>((ref) => ref.watch(sellingRepositoryProvider).orders());

final publicBottleProvider = FutureProvider.autoDispose.family<PublicBottle, String>(
  (ref, token) => ref.watch(sellingRepositoryProvider).publicBottle(token),
);

/// Write actions of the selling loop; each refreshes the views it changes.
class SellingActions {
  SellingActions(this._ref);
  final Ref _ref;

  SellingRepository get _r => _ref.read(sellingRepositoryProvider);

  void _refreshBatch(String batchId) => _ref
    ..invalidate(batchDetailProvider(batchId))
    ..invalidate(batchBottlesProvider(batchId))
    ..invalidate(batchHistoryProvider)
    ..invalidate(dashboardProvider)
    ..invalidate(soukProvider);

  Future<void> decide(String batchId, SaleDecision d) async {
    await _r.decide(batchId, d);
    _refreshBatch(batchId);
  }

  Future<void> bottle(String batchId, {required int count, required int volumeMl}) async {
    await _r.bottle(batchId, count: count, volumeMl: volumeMl);
    _refreshBatch(batchId);
  }

  Future<void> openSouk(String market) async {
    await _r.openSouk(market);
    _ref
      ..invalidate(soukProvider)
      ..invalidate(dashboardProvider);
  }

  Future<void> take(String dayId, List<({ProductType product, int volumeMl, int count})> lines) async {
    await _r.take(dayId, lines);
    _ref.invalidate(soukProvider);
  }

  Future<SoukCloseResult> closeSouk(String dayId, List<SoukCloseLine> lines) async {
    final r = await _r.closeSouk(dayId, lines);
    _ref
      ..invalidate(soukProvider)
      ..invalidate(earningsProvider)
      ..invalidate(dashboardProvider);
    return r;
  }

  Future<void> setOrderStatus(String id, OrderStatus s) async {
    await _r.setOrderStatus(id, s);
    _ref
      ..invalidate(ordersProvider)
      ..invalidate(dashboardProvider);
  }
}

final sellingActionsProvider = Provider((ref) => SellingActions(ref));
