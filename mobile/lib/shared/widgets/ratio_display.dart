import 'package:flutter/material.dart';

import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import 'big_number.dart';
import 'speaker_button.dart';
import '../../core/voice/spoken.dart';
import '../../shared/widgets/hear.dart';

/// The batch ratio (kg floral water per kg flowers), as calculated by the
/// backend, shown as a bottle filled to that level. Always shown with the
/// "indicative, not a certificate" notice.
class RatioDisplay extends StatelessWidget {
  const RatioDisplay({super.key, required this.ratio, this.size = 56, this.color = QatraColors.green});
  final double? ratio;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Column(mainAxisSize: MainAxisSize.min, children: [
      Row(mainAxisSize: MainAxisSize.min, children: [
        BottleGauge(level: ratio ?? 0, color: color, height: size * 1.3),
        const SizedBox(width: 12),
        // At very large text sizes the figure shrinks to fit rather than overflowing.
        Flexible(
          child: Hear.value(ratio == null ? const ['ratio_explained'] : Spoken.ratio(ratio!), child: FittedBox(
            fit: BoxFit.scaleDown,
            child: ratio == null
                ? BigNumber(value: '—', size: size)
                : CountUp(
                    value: ratio!,
                    format: formatRatio,
                    style: TextStyle(
                        fontSize: size,
                        height: 1.15,
                        fontWeight: QatraType.strong,
                        color: QatraColors.text,
                        fontFeatures: const [FontFeature.tabularFigures()]),
                  ),
          )),
        ),
        const SizedBox(width: 12),
        // The speaker reads the value too: «ماء لكل كيلو نوّار» on its own says nothing.
        ratio == null
            ? const SpeakerButton(voiceKey: VoiceKeys.ratioExplained, size: 44)
            : SpeakerButton.all(Spoken.ratio(ratio!), size: 44),
      ]),
      const SizedBox(height: 4),
      Hear.value(ratio == null ? const ['ratio_explained'] : Spoken.ratio(ratio!),
          child: Text(l.ratio, textAlign: TextAlign.center, style: QatraType.titleStyle.copyWith(fontSize: QatraType.body))),
      const SizedBox(height: 4),
      Row(mainAxisSize: MainAxisSize.min, children: [
        const Icon(Icons.info_outline_rounded, size: 18, color: QatraColors.textMuted),
        const SizedBox(width: 4),
        // Wraps instead of overflowing when the notice is long (French, English).
        Flexible(child: Text(l.ratioIndicative, style: QatraType.captionStyle.copyWith(fontSize: 14))),
      ]),
    ]);
  }
}
