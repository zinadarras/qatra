import '../core/network/api_client.dart';
import '../models/product_type.dart';
import '../models/shop.dart';

/// Online shop: her offers (session) and the public catalogue, orders and tracking.
class ShopRepository {
  const ShopRepository(this._api);
  final ApiClient _api;

  Future<List<ShopOffer>> myOffers() async =>
      [for (final o in await _api.getList('/shop/offers')) ShopOffer.fromJson(o as Map<String, dynamic>)];

  Future<ShopOffer> createOffer({required ProductType product, required int volumeMl, required double priceTnd, required String pickup}) async =>
      ShopOffer.fromJson(await _api.post('/shop/offers', {
        'product_type': product.code,
        'volume_ml': volumeMl,
        'price_tnd': priceTnd,
        'pickup': pickup,
      }));

  Future<ShopOffer> updateOffer(String id, {double? priceTnd, String? pickup, bool? active}) async =>
      ShopOffer.fromJson(await _api.patch('/shop/offers/$id', {
        if (priceTnd != null) 'price_tnd': priceTnd,
        if (pickup != null) 'pickup': pickup,
        if (active != null) 'active': active,
      }));

  Future<List<PublicOffer>> catalogue() async =>
      [for (final o in await _api.getList('/public/shop')) PublicOffer.fromJson(o as Map<String, dynamic>)];

  Future<OrderPlaced> order({required String offerId, required int quantity, required String name, required String phone, String? message}) async =>
      OrderPlaced.fromJson(await _api.post('/public/shop/orders', {
        'offer_id': offerId,
        'quantity': quantity,
        'buyer_name': name,
        'buyer_phone': phone,
        if (message != null && message.isNotEmpty) 'message': message,
      }));

  Future<OrderTracking> track(String code) async =>
      OrderTracking.fromJson(await _api.get('/public/orders/${Uri.encodeComponent(code.trim())}'));
}
