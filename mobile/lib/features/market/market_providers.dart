import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/market.dart';
import '../../models/product_type.dart';
import '../../services/providers.dart';

final whereToSellProvider = FutureProvider.autoDispose.family<WhereToSell, ProductType>(
  (ref, product) => ref.watch(marketRepositoryProvider).whereToSell(product),
);

/// Suggested price (§2.6) for a product, or for one of her batches (+5 % when concentrated).
final priceSuggestionProvider =
    FutureProvider.autoDispose.family<PriceSuggestion, ({ProductType product, String? batchId})>(
  (ref, q) => ref.watch(marketRepositoryProvider).priceSuggestion(q.product, batchId: q.batchId),
);

/// "I saw the price at the souk": sends it, then refreshes that product's prices.
final reportPriceProvider = Provider((ref) =>
    ({required ProductType product, required String market, required int volumeMl, required double priceTnd}) async {
      await ref
          .read(marketRepositoryProvider)
          .reportPrice(product: product, market: market, volumeMl: volumeMl, priceTnd: priceTnd);
      ref.invalidate(whereToSellProvider(product));
      ref.invalidate(priceSuggestionProvider);
    });
