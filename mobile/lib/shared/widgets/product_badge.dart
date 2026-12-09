import 'package:flutter/material.dart';

import '../../models/product_type.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';

/// Round product pictogram on its tint.
class ProductBadge extends StatelessWidget {
  const ProductBadge(this.product, {super.key, this.size = 56, this.heroTag});
  final ProductType? product;
  final double size;

  /// Same tag on a list row and its detail screen: the badge flies between them.
  final Object? heroTag;

  @override
  Widget build(BuildContext context) {
    final s = ProductStyle.of(product);
    final badge = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        gradient: LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color.alphaBlend(Colors.white.withOpacity(0.55), s.tint), s.tint],
        ),
      ),
      child: PictogramView(s.pictogram, size: size * 0.66, color: s.color),
    );
    return heroTag == null ? badge : Hero(tag: heroTag!, child: badge);
  }
}
