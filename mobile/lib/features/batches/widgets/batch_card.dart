import 'package:flutter/material.dart';

import '../../../core/util/format.dart';
import '../../../l10n/l10n.dart';
import '../../../models/batch.dart';
import '../../../shared/widgets/product_badge.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/motion.dart';
import '../../../theme/pictograms.dart';
import '../../../theme/product_style.dart';
import '../../../core/voice/spoken.dart';
import '../../../shared/widgets/hear.dart';

/// One batch in a list: pictogram, date, flowers → water, ratio.
class BatchCard extends StatelessWidget {
  const BatchCard({super.key, required this.batch, required this.onTap});
  final Batch batch;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final style = ProductStyle.of(batch.productType);
    return Surface(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
      child: Row(children: [
        ProductBadge(batch.productType, size: 56, heroTag: 'batch-${batch.id}'),
        const SizedBox(width: 14),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 6, children: [
              Hear.all(Spoken.isoDate(batch.distilledOn),
                  child: Text(formatDate(batch.distilledOn),
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
              _StatusDot(batch.status),
            ]),
            const SizedBox(height: 2),
            Directionality(
              textDirection: TextDirection.ltr,
              child: Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 4, children: [
                PictogramView(style.pictogram, size: 18, color: QatraColors.textMuted),
                Hear.all(batch.flowersKg == null ? const [] : Spoken.kilos(batch.flowersKg!),
                    child: Text(batch.flowersKg == null ? '—' : '${formatKg(batch.flowersKg!)} ${l.kg}',
                        style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary))),
                const Icon(Icons.arrow_forward_rounded, size: 16, color: QatraColors.textMuted),
                const PictogramView(Pictogram.drop, size: 18, color: QatraColors.textMuted),
                Hear.all(batch.floralWaterKg == null ? const [] : Spoken.kilos(batch.floralWaterKg!),
                    child: Text(batch.floralWaterKg == null ? '—' : '${formatKg(batch.floralWaterKg!)} ${l.kg}',
                        style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary))),
              ]),
            ),
            Text(batch.batchCode,
                textDirection: TextDirection.ltr,
                softWrap: false,
                overflow: TextOverflow.fade,
                style: const TextStyle(fontSize: 13, color: QatraColors.textMuted)),
          ]),
        ),
        const SizedBox(width: 8),
        Column(mainAxisSize: MainAxisSize.min, children: [
          // A ratio above her product's maximum: a small amber drop on the bottle.
          Stack(clipBehavior: Clip.none, children: [
            BottleGauge(level: batch.ratio ?? 0, color: style.color, height: 30),
            if (batch.ratioCheck.flagged)
              PositionedDirectional(
                top: -4,
                end: -14,
                child: Icon(batch.ratioCheck.high ? Icons.water_drop_rounded : Icons.error_outline_rounded,
                    size: 16, color: QatraColors.warning),
              ),
          ]),
          const SizedBox(height: 2),
          Directionality(
            textDirection: TextDirection.ltr,
            child: Hear.all(
                batch.ratio == null
                    ? const []
                    : [...Spoken.ratio(batch.ratio!), if (batch.ratioCheck.flagged) batch.ratioCheck.high ? 'label_ratio_high' : 'label_ratio_low'],
                child: Text(batch.ratio == null ? '—' : formatRatio(batch.ratio!),
                    style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w600,
                        color: batch.ratioCheck.flagged ? QatraColors.warning : null))),
          ),
        ]),
        const SizedBox(width: 6),
        const Icon(Icons.arrow_forward_ios_rounded, size: 16, color: QatraColors.textMuted),
      ]),
    );
  }
}

class _StatusDot extends StatelessWidget {
  const _StatusDot(this.status);
  final BatchStatus status;

  @override
  Widget build(BuildContext context) {
    final (icon, color) = switch (status) {
      BatchStatus.complete => (Icons.check_circle_rounded, QatraColors.green),
      BatchStatus.open => (Icons.hourglass_top_rounded, QatraColors.warning),
      BatchStatus.cancelled => (Icons.cancel_rounded, QatraColors.textMuted),
    };
    return Icon(icon, size: 20, color: color);
  }
}
