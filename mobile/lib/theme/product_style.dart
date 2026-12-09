import 'package:flutter/material.dart';

import '../l10n/l10n.dart';
import '../models/product_type.dart';
import 'pictograms.dart';

/// Drawn pictogram + colour per floral water: recognisable without reading.
/// The product colour stays inside pictograms and the bottle gauge.
class ProductStyle {
  const ProductStyle(this.pictogram, this.color, this.tint);
  final Pictogram pictogram;
  final Color color;
  final Color tint;

  static ProductStyle of(ProductType? p) => switch (p) {
        ProductType.zhar => const ProductStyle(Pictogram.zhar, Color(0xFFD97A1E), Color(0xFFFBEEDD)),
        ProductType.ward => const ProductStyle(Pictogram.ward, Color(0xFFB8336A), Color(0xFFF8E6EC)),
        ProductType.atarchia => const ProductStyle(Pictogram.atarchia, Color(0xFF4E8A4A), Color(0xFFE7F0E4)),
        null => const ProductStyle(Pictogram.unknownProduct, Color(0xFF746B5F), Color(0xFFEFE9DF)),
      };
}

String productName(BuildContext context, ProductType? p) {
  final l = context.l10n;
  return switch (p) {
    ProductType.zhar => l.productZhar,
    ProductType.ward => l.productWard,
    ProductType.atarchia => l.productAtarchia,
    null => '—',
  };
}
