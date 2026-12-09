import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/batch.dart';
import '../../shared/widgets/big_number.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../shared/widgets/quantity_stepper.dart';
import '../../shared/widgets/ratio_display.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import '../market/widgets/price_suggestion_card.dart';
import '../selling/widgets/sell_section.dart';
import 'batches_providers.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';
import '../../services/providers.dart';
import 'widgets/cooling_curve.dart';
import 'widgets/ratio_check_note.dart';

class BatchDetailScreen extends ConsumerWidget {
  const BatchDetailScreen({super.key, required this.batchId});
  final String batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(batchDetailProvider(batchId));
    return QatraScaffold(
      voiceKey: VoiceKeys.batchDetail,
      title: context.l10n.myBatches,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(batchDetailProvider(batchId))),
        data: (b) => _Detail(batch: b),
      ),
    );
  }
}

class _Detail extends ConsumerWidget {
  const _Detail({required this.batch});
  final Batch batch;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final s = ProductStyle.of(batch.productType);
    // Hand corrections are allowed only on manual batches (backend enforces it too).
    final editable = batch.origin == BatchOrigin.manual && batch.status != BatchStatus.cancelled;

    Widget weightRow(Pictogram pictogram, String label, double? kg, String kind) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 14),
          child: Row(children: [
            PictogramView(pictogram, size: 40, color: s.color),
            const SizedBox(width: 14),
            Expanded(child: Text(label, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
            if (kg != null)
              Hear.value(Spoken.kilos(kg), child: BigNumber(value: formatKg(kg), unit: l.kg, size: 30))
            else if (editable)
              Hear.text('addWater', child: FilledButton.icon(
                onPressed: () => _editWeight(context, ref, kind, 0, s.color),
                icon: const Icon(Icons.add_rounded, size: 28),
                label: Text(l.addWater, style: const TextStyle(fontSize: 17)),
              ))
            else
              const Text('—', style: TextStyle(fontSize: 30, color: QatraColors.textMuted)),
            if (kg != null && editable) ...[
              const SizedBox(width: 4),
              IconButton(
                iconSize: 26,
                color: QatraColors.green,
                tooltip: l.correctWeight,
                icon: const Icon(Icons.edit_rounded),
                onPressed: () => _editWeight(context, ref, kind, (kg * 1000).round(), s.color),
              ),
            ],
          ]),
        );

    final history = batch.measurements.where((m) => m.kind != 'cooling_water_temp').toList();
    final temperatures = batch.measurements.where((m) => m.kind == 'cooling_water_temp').toList();

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 40),
      children: staggered([
        // Header: the product badge arrives from the list it was tapped in.
        Column(children: [
          ProductBadge(batch.productType, size: 92, heroTag: 'batch-${batch.id}'),
          const SizedBox(height: 12),
          Text(productName(context, batch.productType),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 28, height: 1.25, fontWeight: FontWeight.w600)),
          const SizedBox(height: 4),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.calendar_today_rounded, size: 16, color: QatraColors.textMuted),
            const SizedBox(width: 6),
            Hear.value(Spoken.isoDate(batch.distilledOn),
                child: Text(formatDate(batch.distilledOn),
                    style: const TextStyle(fontSize: 16, color: QatraColors.textSecondary))),
          ]),
        ]),
        const SizedBox(height: 24),

        // The ratio, on a wash of the product's colour.
        Container(
          padding: const EdgeInsets.fromLTRB(16, 24, 16, 20),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(24),
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [s.tint, Color.alphaBlend(s.tint.withOpacity(0.35), QatraColors.card)],
            ),
            boxShadow: QatraShadows.soft,
          ),
          child: Center(child: RatioDisplay(ratio: batch.ratio, color: s.color)),
        ),
        const SizedBox(height: 16),

        if (batch.ratioCheck.flagged) ...[
          RatioCheckNote(check: batch.ratioCheck),
          const SizedBox(height: 16),
        ],

        if (temperatures.isNotEmpty) ...[
          CoolingCurve(readings: temperatures, alertC: batch.coolingAlertC, tooHot: batch.tooHot),
          const SizedBox(height: 16),
        ],

        // Weights, one grouped panel.
        Surface(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
          child: Column(children: [
            weightRow(s.pictogram, l.flowers, batch.flowersKg, 'flower_weight'),
            const Divider(height: 1, indent: 54),
            weightRow(Pictogram.drop, l.floralWater, batch.floralWaterKg, 'floral_water_weight'),
          ]),
        ),
        const SizedBox(height: 16),
        SellSection(batch: batch),
        const SizedBox(height: 16),
        if (batch.status == BatchStatus.complete && batch.productType != null) ...[
          PriceSuggestionCard(product: batch.productType!, batchId: batch.id),
          const SizedBox(height: 16),
        ],

        // Details.
        Surface(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          child: Column(children: [
            _InfoRow(icon: Icons.tag_rounded, text: '${l.batchCode}: ${_ltr(batch.batchCode)}'),
            const Divider(height: 1, indent: 34),
            _InfoRow(
              icon: batch.origin == BatchOrigin.device ? null : Icons.back_hand_rounded,
              text: batch.origin == BatchOrigin.device ? l.sourceDevice : l.sourceManual,
            ),
            const Divider(height: 1, indent: 34),
            Hear.text(switch (batch.status) {
              BatchStatus.complete => 'statusComplete',
              BatchStatus.open => 'statusOpen',
              BatchStatus.cancelled => 'statusCancelled',
            }, child: _InfoRow(
              icon: batch.status == BatchStatus.complete ? Icons.check_circle_rounded : Icons.hourglass_top_rounded,
              text: switch (batch.status) {
                BatchStatus.complete => l.statusComplete,
                BatchStatus.open => l.statusOpen,
                BatchStatus.cancelled => l.statusCancelled,
              },
            )),
          ]),
        ),

        if (batch.measurements.any((m) => !m.isCurrent)) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(4, 24, 4, 8),
            child: Text(l.measurements, style: QatraType.titleStyle.copyWith(fontSize: 17)),
          ),
          Surface(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            child: Column(children: [
              for (var i = 0; i < history.length; i++) ...[
                if (i > 0) const Divider(height: 1, indent: 56),
                Opacity(
                  opacity: history[i].isCurrent ? 1 : 0.45,
                  child: ListTile(
                    leading: PictogramView(history[i].kind == 'flower_weight' ? s.pictogram : Pictogram.drop,
                        size: 28, color: QatraColors.textSecondary),
                    onTap: () => ref.read(voiceServiceProvider).speakAll(Spoken.kilos(history[i].value)),
                    title: Directionality(
                      textDirection: TextDirection.ltr,
                      child: Text('${formatKg(history[i].value)} ${l.kg}',
                          textAlign: TextAlign.right,
                          style: TextStyle(
                              fontSize: 17,
                              decoration: history[i].isCurrent ? null : TextDecoration.lineThrough)),
                    ),
                    // The still box's own weighings carry the قطرة mark; hand entries a hand.
                    trailing: history[i].isManual
                        ? const Icon(Icons.back_hand_rounded, size: 20, color: QatraColors.textMuted)
                        : const QatraMark(),
                  ),
                ),
              ],
            ]),
          ),
        ],
      ]),
    );
  }

  Future<void> _editWeight(BuildContext context, WidgetRef ref, String kind, int initialGrams, Color color) async {
    final grams = await showModalBottomSheet<int>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _WeightSheet(
          initialGrams: initialGrams,
          color: color,
          pictogram: kind == 'flower_weight' ? ProductStyle.of(batch.productType).pictogram : Pictogram.drop),
    );
    if (grams == null || grams <= 0) return;
    try {
      await ref.read(batchActionsProvider).addWeight(batch.id, kind: kind, grams: grams);
    } on ApiException catch (e) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(
          backgroundColor: QatraColors.error,
          content: Text(messageForVoiceKey(context.l10n, e.voiceKey), style: const TextStyle(fontSize: 17)),
        ));
      }
    }
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.icon, required this.text});

  /// null: the still box, shown with the قطرة mark.
  final IconData? icon;
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Row(children: [
          if (icon == null) const QatraMark() else Icon(icon, size: 22, color: QatraColors.green),
          const SizedBox(width: 12),
          Flexible(child: Text(text, style: const TextStyle(fontSize: 17, color: QatraColors.text))),
        ]),
      );
}

class _WeightSheet extends StatefulWidget {
  const _WeightSheet({required this.initialGrams, required this.color, required this.pictogram});
  final int initialGrams;
  final Color color;
  final Pictogram pictogram;

  @override
  State<_WeightSheet> createState() => _WeightSheetState();
}

class _WeightSheetState extends State<_WeightSheet> {
  late int _grams = widget.initialGrams;

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          PictogramView(widget.pictogram, size: 64, color: widget.color),
          const SizedBox(height: 8),
          QuantityStepper(
            grams: _grams,
            onChanged: (g) => setState(() => _grams = g),
            unit: context.l10n.kg,
            color: widget.color,
          ),
          const SizedBox(height: 20),
          SizedBox(
            width: double.infinity,
            height: 72,
            child: Hear.text('save', child: FilledButton.icon(
              onPressed: _grams > 0 ? () => Navigator.of(context).pop(_grams) : null,
              icon: const Icon(Icons.check_rounded, size: 36),
              label: Text(context.l10n.save),
            )),
          ),
        ]),
      ),
    );
  }
}

/// Keeps a Latin code (e.g. 261204-K7QM) in its own order inside Arabic text.
// Left-to-right isolate; word joiners keep the code from breaking at its hyphen.
String _ltr(String s) => '\u2066${s.replaceAll('-', '\u2060-\u2060')}\u2069';
