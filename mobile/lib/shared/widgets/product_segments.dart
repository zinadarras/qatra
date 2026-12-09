import 'package:flutter/material.dart';

import '../../l10n/l10n.dart';
import '../../models/product_type.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/product_style.dart';
import 'product_badge.dart';

/// Product choice as pictograms (no text to read): a native segmented control
/// whose white thumb slides to the chosen product. With [includeAll], the
/// first segment is "All" and selects null.
class ProductSegments extends StatelessWidget {
  const ProductSegments({super.key, required this.selected, required this.onSelect, this.includeAll = false});
  final ProductType? selected;
  final ValueChanged<ProductType?> onSelect;
  final bool includeAll;

  @override
  Widget build(BuildContext context) {
    final options = <ProductType?>[if (includeAll) null, ...ProductType.values];
    final index = options.indexOf(selected).clamp(0, options.length - 1);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
      child: Container(
        height: 72,
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: QatraColors.raised, borderRadius: BorderRadius.circular(22)),
        child: LayoutBuilder(builder: (context, box) {
          final w = box.maxWidth / options.length;
          final rtl = Directionality.of(context) == TextDirection.rtl;
          return Stack(children: [
            AnimatedPositioned(
              duration: QatraMotion.reduced(context) ? Duration.zero : QatraMotion.normal,
              curve: QatraMotion.ease,
              top: 0,
              bottom: 0,
              width: w,
              left: rtl ? null : w * index,
              right: rtl ? w * index : null,
              child: Container(
                decoration: BoxDecoration(
                  color: QatraColors.card,
                  borderRadius: BorderRadius.circular(18),
                  boxShadow: QatraShadows.soft,
                ),
              ),
            ),
            Row(children: [
              for (final p in options)
                Expanded(
                  child: Semantics(
                    selected: p == selected,
                    child: Pressable(
                      scale: 0.92,
                      label: p == null ? null : productName(context, p),
                      onTap: () => onSelect(p),
                      child: Center(
                        child: p == null
                            ? FittedBox(
                                fit: BoxFit.scaleDown,
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 8),
                                  child: Text(context.l10n.all,
                                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                                ),
                              )
                            : ProductBadge(p, size: 52),
                      ),
                    ),
                  ),
                ),
            ]),
          ]);
        }),
      ),
    );
  }
}
