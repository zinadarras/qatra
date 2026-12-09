import '../core/network/api_client.dart';
import '../models/market.dart';
import '../models/product_type.dart';

/// "Where to sell": prices, advice and calendar; "I saw the price at the souk".
class MarketRepository {
  const MarketRepository(this._api);
  final ApiClient _api;

  Future<WhereToSell> whereToSell(ProductType product) async =>
      WhereToSell.fromJson(await _api.get('/where-to-sell?product=${product.code}'));

  /// §2.6 suggested price for a product, or for one of her complete batches.
  Future<PriceSuggestion> priceSuggestion(ProductType product, {String? batchId}) async => PriceSuggestion.fromJson(
      await _api.get(batchId == null ? '/price-suggestion?product=${product.code}' : '/price-suggestion?batch=$batchId'));

  /// Price of ONE bottle of [volumeMl] seen at [market]. Returns the price per litre (millimes).
  Future<int> reportPrice({required ProductType product, required String market, required int volumeMl, required double priceTnd}) async {
    final r = await _api.post('/market-prices', {
      'product_type': product.code,
      'market_name': market,
      'volume_ml': volumeMl,
      'price_tnd': priceTnd,
    });
    return r['price_per_litre_millimes'] as int;
  }
}
