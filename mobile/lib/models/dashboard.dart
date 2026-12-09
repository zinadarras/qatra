import 'batch.dart';
import 'product_type.dart';
import 'workshop.dart';

class ProductStats {
  const ProductStats({required this.productType, required this.batches, required this.floralWaterKg, this.avgRatio});
  final ProductType productType;
  final int batches;
  final double floralWaterKg;
  final double? avgRatio;

  factory ProductStats.fromJson(Map<String, dynamic> j) => ProductStats(
        productType: ProductType.fromCode(j['product_type'] as String),
        batches: j['batches'] as int,
        floralWaterKg: (j['floral_water_kg'] as num).toDouble(),
        avgRatio: (j['avg_ratio'] as num?)?.toDouble(),
      );
}

class Dashboard {
  const Dashboard({
    required this.workshop,
    required this.recentBatches,
    required this.totalBatches,
    required this.totalFlowersKg,
    required this.totalFloralWaterKg,
    required this.byProduct,
    required this.bottlesInStock,
    this.batchesToDecide = 0,
    this.newOrders = 0,
    this.soukOpen = false,
  });

  final Workshop workshop;
  final List<Batch> recentBatches;
  final int totalBatches;
  final double totalFlowersKg;
  final double totalFloralWaterKg;
  final List<ProductStats> byProduct;
  final int bottlesInStock;
  final int batchesToDecide;
  final int newOrders;
  final bool soukOpen;

  factory Dashboard.fromJson(Map<String, dynamic> j) {
    final totals = j['totals'] as Map<String, dynamic>;
    return Dashboard(
      workshop: Workshop.fromJson(j['workshop'] as Map<String, dynamic>),
      recentBatches: (j['recent_batches'] as List).map((b) => Batch.fromJson(b as Map<String, dynamic>)).toList(),
      totalBatches: totals['batches'] as int,
      totalFlowersKg: (totals['flowers_kg'] as num).toDouble(),
      totalFloralWaterKg: (totals['floral_water_kg'] as num).toDouble(),
      byProduct: (j['by_product'] as List).map((p) => ProductStats.fromJson(p as Map<String, dynamic>)).toList(),
      bottlesInStock: (j['stock'] as Map<String, dynamic>)['bottles_in_stock'] as int,
      batchesToDecide: (j['attention']?['batches_to_decide'] as num?)?.toInt() ?? 0,
      newOrders: (j['attention']?['new_orders'] as num?)?.toInt() ?? 0,
      soukOpen: j['attention']?['souk_open'] as bool? ?? false,
    );
  }
}
