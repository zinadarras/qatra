import 'product_type.dart';

class StockByProduct {
  const StockByProduct({required this.productType, required this.bottlesInStock, required this.volumeMlInStock});
  final ProductType productType;
  final int bottlesInStock;
  final int volumeMlInStock;

  factory StockByProduct.fromJson(Map<String, dynamic> j) => StockByProduct(
        productType: ProductType.fromCode(j['product_type'] as String),
        bottlesInStock: j['bottles_in_stock'] as int,
        volumeMlInStock: j['volume_ml_in_stock'] as int,
      );
}

/// A bottle is always traceable to its batch.
class Bottle {
  const Bottle({
    required this.id,
    required this.bottleCode,
    required this.volumeMl,
    required this.status,
    required this.productType,
    required this.batchId,
    required this.batchCode,
  });

  final String id;
  final String bottleCode;
  final int volumeMl;
  final String status;
  final ProductType productType;
  final String batchId;
  final String batchCode;

  factory Bottle.fromJson(Map<String, dynamic> j) {
    final batch = j['batch'] as Map<String, dynamic>;
    return Bottle(
      id: j['id'] as String,
      bottleCode: j['bottle_code'] as String,
      volumeMl: j['volume_ml'] as int,
      status: j['status'] as String,
      productType: ProductType.fromCode(j['product_type'] as String),
      batchId: batch['id'] as String,
      batchCode: batch['batch_code'] as String,
    );
  }
}

class StockOverview {
  const StockOverview({required this.bottlesInStock, required this.byProduct, required this.bottles});
  final int bottlesInStock;
  final List<StockByProduct> byProduct;
  final List<Bottle> bottles;

  bool get isEmpty => bottles.isEmpty;

  factory StockOverview.fromJson(Map<String, dynamic> j) => StockOverview(
        bottlesInStock: j['bottles_in_stock'] as int,
        byProduct: (j['by_product'] as List).map((p) => StockByProduct.fromJson(p as Map<String, dynamic>)).toList(),
        bottles: (j['bottles'] as List).map((b) => Bottle.fromJson(b as Map<String, dynamic>)).toList(),
      );
}
