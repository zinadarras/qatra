import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/network/api_exception.dart';
import '../../../core/voice/voice_keys.dart';
import '../../../l10n/l10n.dart';
import '../../../models/batch.dart';
import '../../../shared/widgets/count_stepper.dart';
import '../../../shared/widgets/speaker_button.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/motion.dart';
import '../../../theme/pictograms.dart';
import '../selling_providers.dart';
import '../../../shared/widgets/hear.dart';

/// Shown on a complete batch: sell or keep, bottling, labels.
class SellSection extends ConsumerWidget {
  const SellSection({super.key, required this.batch});
  final Batch batch;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (batch.status != BatchStatus.complete) return const SizedBox.shrink();
    final l = context.l10n;
    final d = batch.saleDecision;

    Widget choice(SaleDecision value, Pictogram pictogram, String label, String textKey) {
      final selected = d == value;
      final fg = selected ? Colors.white : QatraColors.text;
      return Expanded(
        child: Hear.text(textKey, child: Semantics(
          selected: selected,
          child: Pressable(
            // The chosen answer is shown in the accent and is not pressable again.
            onTap: selected ? null : () => _run(context, () => ref.read(sellingActionsProvider).decide(batch.id, value)),
            child: AnimatedContainer(
              duration: QatraMotion.normal,
              curve: QatraMotion.ease,
              constraints: const BoxConstraints(minHeight: 84),
              alignment: Alignment.center,
              padding: const EdgeInsets.symmetric(horizontal: 12),
              decoration: BoxDecoration(
                color: selected ? QatraColors.green : QatraColors.page,
                borderRadius: BorderRadius.circular(QatraSizes.radius - 4),
                boxShadow: selected ? QatraShadows.lifted : null,
              ),
              child: _ChoiceLabel(pictogram: pictogram, label: label, color: fg),
            ),
          ),
        )),
      );
    }

    return Surface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(
              child: Text(l.sellOrKeep, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
            ),
            const SpeakerButton(voiceKey: VoiceKeys.sellOrKeep),
          ]),
          const SizedBox(height: 12),
          Row(children: [
            choice(SaleDecision.sell, Pictogram.coins, l.toSell, 'toSell'),
            const SizedBox(width: 10),
            choice(SaleDecision.keep, Pictogram.house, l.toKeep, 'toKeep'),
          ]),
          const SizedBox(height: 16),
          Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 64),
              child: Hear.text('bottleIt', child: FilledButton.icon(
                onPressed: () => _bottle(context, ref),
                icon: const PictogramView(Pictogram.bottle, size: 32, color: Colors.white),
                label: Text(l.bottleIt, style: const TextStyle(fontSize: 17)),
              )),
            ),
            if (batch.bottlesCount > 0) ...[
              const SizedBox(height: 8),
              ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 64),
                child: OutlinedButton.icon(
                  onPressed: () => context.push('/batches/${batch.id}/labels'),
                  icon: const Icon(Icons.qr_code_2_rounded, size: 30),
                  label: Text('${l.labels} (${batch.bottlesCount})', style: const TextStyle(fontSize: 17)),
                ),
              ),
            ],
          ]),
        ]),
    );
  }

  Future<void> _bottle(BuildContext context, WidgetRef ref) async {
    final BatchBottlesResult? r = await showModalBottomSheet<BatchBottlesResult>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _BottleSheet(batchId: batch.id),
    );
    if (r == null || !context.mounted) return;
    await _run(context, () => ref.read(sellingActionsProvider).bottle(batch.id, count: r.count, volumeMl: r.volumeMl));
  }
}

Future<void> _run(BuildContext context, Future<void> Function() action) async {
  try {
    await action();
  } on ApiException catch (e) {
    if (context.mounted) showApiError(context, e);
  }
}

void showApiError(BuildContext context, ApiException e) {
  ScaffoldMessenger.of(context)
    ..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(
      backgroundColor: QatraColors.error,
      content: Row(children: [
        Expanded(child: Text(messageForVoiceKey(context.l10n, e.voiceKey), style: const TextStyle(fontSize: 17))),
        SpeakerButton(voiceKey: e.voiceKey, size: 36),
      ]),
    ));
}

class _ChoiceLabel extends StatelessWidget {
  const _ChoiceLabel({required this.pictogram, required this.label, required this.color});
  final Pictogram pictogram;
  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Wrap(
          alignment: WrapAlignment.center,
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          runSpacing: 4,
          children: [
            PictogramView(pictogram, size: 36, color: color),
            Text(label, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600, color: color)),
          ],
        ),
      );
}

class BatchBottlesResult {
  const BatchBottlesResult(this.count, this.volumeMl);
  final int count;
  final int volumeMl;
}

/// Bottle sizes offered (must match the backend's CALIBRATION.bottleSizesMl).
const bottleSizesMl = [250, 500, 1000];

class _BottleSheet extends ConsumerStatefulWidget {
  const _BottleSheet({required this.batchId});
  final String batchId;

  @override
  ConsumerState<_BottleSheet> createState() => _BottleSheetState();
}

class _BottleSheetState extends ConsumerState<_BottleSheet> {
  int _volume = 500;
  int _count = 1;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final available = ref.watch(batchBottlesProvider(widget.batchId)).valueOrNull?.availableMl;
    final max = available == null ? 200 : (available ~/ _volume).clamp(0, 200);
    final count = _count.clamp(0, max);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Row(children: [
            Expanded(child: Text(l.bottleSize, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600))),
            const SpeakerButton(voiceKey: VoiceKeys.bottling, size: 40),
          ]),
          const SizedBox(height: 12),
          Wrap(spacing: 8, children: [
            for (final v in bottleSizesMl)
              ChoiceChip(
                label: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
                  child: Text('$v ${l.ml}', textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 20)),
                ),
                selected: _volume == v,
                onSelected: (_) => setState(() => _volume = v),
              ),
          ]),
          const SizedBox(height: 20),
          Text(l.howManyBottles, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
          const SizedBox(height: 8),
          CountStepper(value: count, min: 0, max: max, onChanged: (v) => setState(() => _count = v), size: 72),
          if (available != null) ...[
            const SizedBox(height: 8),
            Text('${l.waterLeft}: $available ${l.ml}',
                textDirection: Directionality.of(context),
                style: const TextStyle(fontSize: 17, color: QatraColors.textSecondary)),
          ],
          const SizedBox(height: 20),
          SizedBox(
            width: double.infinity,
            height: 72,
            child: Hear.text('save', child: FilledButton.icon(
              onPressed: count > 0 ? () => Navigator.of(context).pop(BatchBottlesResult(count, _volume)) : null,
              icon: const Icon(Icons.check_rounded, size: 36),
              label: Text(l.save),
            )),
          ),
        ]),
      ),
    );
  }
}
