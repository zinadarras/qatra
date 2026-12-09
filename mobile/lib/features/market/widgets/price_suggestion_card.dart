import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/util/format.dart';
import '../../../core/voice/spoken.dart';
import '../../../l10n/l10n.dart';
import '../../../models/product_type.dart';
import '../../../shared/widgets/hear.dart';
import '../../../shared/widgets/panels.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/motion.dart';
import '../../../theme/pictograms.dart';
import '../market_providers.dart';

/// السوم المقترح (§2.6): a price per bottle size, computed by the backend from
/// the souk prices of the last 7 days. Indicative: she decides her price.
/// With [batchId], the batch's own +5 % (concentrated) is included.
class PriceSuggestionCard extends ConsumerWidget {
  const PriceSuggestionCard({super.key, required this.product, this.batchId});
  final ProductType product;
  final String? batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(priceSuggestionProvider((product: product, batchId: batchId))).valueOrNull;
    if (s == null) return const SizedBox.shrink(); // loading or unreachable: the rest of the screen still works
    final l = context.l10n;
    final lang = Localizations.localeOf(context).languageCode;
    const bigNumber = TextStyle(fontSize: 26, height: 1.1, fontWeight: FontWeight.w700, fontFeatures: [FontFeature.tabularFigures()]);

    return Surface(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          const SoftCircle(size: 40, child: Icon(Icons.sell_outlined, size: 22, color: QatraColors.green)),
          const SizedBox(width: 12),
          Expanded(
            child: Hear(voiceKey: 'label_suggested_price', child: Text(l.suggestedPrice, style: QatraType.titleStyle)),
          ),
        ]),
        const SizedBox(height: 12),
        if (!s.available)
          Hear(voiceKey: 'label_no_recent_prices', child: Text(l.noRecentPrices, style: const TextStyle(fontSize: 17)))
        else ...[
          for (final b in s.bottles)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Hear.value(
                ['label_suggested_price', ...Spoken.money(b.mid)],
                child: Row(children: [
                  PictogramView(Pictogram.bottle, size: 22 + b.volumeMl / 1000 * 14, color: QatraColors.textSecondary),
                  const SizedBox(width: 10),
                  Text('${b.volumeMl} ${l.ml}', style: const TextStyle(fontSize: 17)),
                  const Spacer(),
                  Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                    Text('${formatTndMillimes(b.mid)} ${l.tnd}', textDirection: TextDirection.ltr, style: bigNumber),
                    Text('${formatTndMillimes(b.low)} – ${formatTndMillimes(b.high)}',
                        textDirection: TextDirection.ltr, style: QatraType.captionStyle),
                  ]),
                ]),
              ),
            ),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            if (s.concentrated == true) _Reason(Icons.water_drop_outlined, l.priceConcentrated),
            if (s.peak != null) _Reason(Icons.trending_up_rounded, l.pricePeak(s.peak!.name(lang))),
            if (s.floorPerLitreMillimes != null)
              _Reason(Icons.shield_outlined, l.priceFloor(formatTndMillimes(s.floorPerLitreMillimes!)))
            else
              _Reason(Icons.info_outline_rounded, l.costNotSet, muted: true),
          ]),
          const SizedBox(height: 10),
          Text(l.suggestedPriceHint, style: QatraType.captionStyle.copyWith(fontSize: 14)),
        ],
      ]),
    );
  }
}

class _Reason extends StatelessWidget {
  const _Reason(this.icon, this.text, {this.muted = false});
  final IconData icon;
  final String text;
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final color = muted ? QatraColors.textSecondary : QatraColors.green;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: muted ? QatraColors.raised : QatraColors.greenLight,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 18, color: color),
        const SizedBox(width: 6),
        Flexible(child: Text(text, style: TextStyle(fontSize: 14, color: color))),
      ]),
    );
  }
}
