import 'package:flutter/material.dart';

import '../../../core/util/format.dart';
import '../../../core/voice/spoken.dart';
import '../../../l10n/l10n.dart';
import '../../../models/batch.dart';
import '../../../shared/widgets/hear.dart';
import '../../../theme/app_theme.dart';

/// On her batch, when the ratio is flagged "to check" (§2.6): a calm amber note
/// asking her to check the weights, saying what it was compared with. Higher
/// than expected mentions added water; lower than expected does not. Shown to
/// her only, never to buyers.
class RatioCheckNote extends StatelessWidget {
  const RatioCheckNote({super.key, required this.check});
  final RatioCheck check;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final c = check;
    // What it was compared with: the bound she crossed, or her own usual. One number only.
    final bound = c.high ? c.rangeMax : c.rangeMin;
    final (String compared, List<String> comparedSpoken) = c.byRange && bound != null
        ? (
            '${c.high ? l.ratioMaxLimit : l.ratioMinLimit}: \u2066${formatRatio(bound)}\u2069',
            [c.high ? 'label_ratio_max_limit' : 'label_ratio_min_limit', ...Spoken.ratio(bound)],
          )
        : c.usualMean != null
            ? (
                '${l.ratioUsual}: \u2066${formatRatio(c.usualMean!)}\u2069',
                ['label_ratio_usual', ...Spoken.ratio(c.usualMean!)],
              )
            : ('', const <String>[]);
    return Hear.value(
      [
        c.high ? 'label_ratio_high' : 'label_ratio_low',
        c.high ? 'label_ratio_high_hint' : 'label_ratio_low_hint',
        ...comparedSpoken,
      ],
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 14),
        decoration: BoxDecoration(
          color: QatraColors.warningLight,
          borderRadius: BorderRadius.circular(QatraSizes.radius),
        ),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Icon(c.high ? Icons.water_drop_rounded : Icons.scale_rounded, size: 28, color: QatraColors.warning),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(c.high ? l.ratioHigh : l.ratioLow,
                  style: const TextStyle(fontSize: 17, height: 1.4, fontWeight: FontWeight.w600, color: QatraColors.warning)),
              const SizedBox(height: 2),
              Text(c.high ? l.ratioHighHint : l.ratioLowHint,
                  style: const TextStyle(fontSize: 15, height: 1.5, color: QatraColors.text)),
              if (compared.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(compared, style: const TextStyle(fontSize: 14, color: QatraColors.textSecondary)),
              ],
            ]),
          ),
        ]),
      ),
    );
  }
}
