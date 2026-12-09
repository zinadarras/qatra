import '../core/network/api_client.dart';
import '../models/batch.dart';
import '../models/product_type.dart';
import '../models/selling.dart';

/// Selling loop: decide, bottle, souk, earnings, orders, public bottle page.
class SellingRepository {
  const SellingRepository(this._api);
  final ApiClient _api;

  Future<Batch> decide(String batchId, SaleDecision d) async =>
      Batch.fromJson(await _api.post('/batches/$batchId/decision', {'decision': d.name}));

  Future<void> bottle(String batchId, {required int count, required int volumeMl}) =>
      _api.postAny('/batches/$batchId/bottles', {'count': count, 'volume_ml': volumeMl});

  Future<BatchBottles> bottles(String batchId) async => BatchBottles.fromJson(await _api.get('/batches/$batchId/bottles'));

  Future<SoukOverview> souk() async => SoukOverview.fromJson(await _api.get('/souk'));

  Future<void> openSouk(String marketName) => _api.post('/souk', {'market_name': marketName});

  Future<void> take(String dayId, List<({ProductType product, int volumeMl, int count})> lines) => _api.post('/souk/$dayId/take', {
        'lines': [for (final l in lines) {'product_type': l.product.code, 'volume_ml': l.volumeMl, 'count': l.count}],
      });

  Future<SoukCloseResult> closeSouk(String dayId, List<SoukCloseLine> lines) async =>
      SoukCloseResult.fromJson(await _api.post('/souk/$dayId/close', {'lines': [for (final l in lines) l.toJson()]}));

  Future<Earnings> earnings() async => Earnings.fromJson(await _api.get('/earnings'));

  Future<List<Order>> orders() async =>
      ((await _api.get('/orders'))['items'] as List).map((o) => Order.fromJson(o as Map<String, dynamic>)).toList();

  Future<Order> setOrderStatus(String id, OrderStatus s) async =>
      Order.fromJson(await _api.post('/orders/$id/status', {'status': s.name}));

  Future<PublicBottle> publicBottle(String token) async => PublicBottle.fromJson(await _api.get('/public/bottles/$token'));

  Future<void> preorder(String token, {required int quantity, required String name, required String phone, String? pickup}) =>
      _api.post('/public/bottles/$token/preorders', {
        'quantity': quantity,
        'buyer_name': name,
        'buyer_phone': phone,
        if (pickup != null && pickup.isNotEmpty) 'pickup_market': pickup,
      });
}
