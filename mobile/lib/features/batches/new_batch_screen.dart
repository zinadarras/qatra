import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/product_type.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../shared/widgets/quantity_stepper.dart';
import '../../shared/widgets/ratio_display.dart';
import '../../shared/widgets/speaker_button.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import 'date_choice.dart';
import 'new_batch_controller.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';

/// New distillation: product → date → flowers → floral water → confirm → saved.
class NewBatchScreen extends ConsumerWidget {
  const NewBatchScreen({super.key});

  static const _voice = {
    NewBatchStep.product: VoiceKeys.chooseProduct,
    NewBatchStep.date: VoiceKeys.chooseDate,
    NewBatchStep.flowers: VoiceKeys.flowersWeight,
    NewBatchStep.water: VoiceKeys.waterWeight,
    NewBatchStep.confirm: VoiceKeys.confirmBatch,
    NewBatchStep.saved: VoiceKeys.batchSaved,
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(newBatchControllerProvider);
    final c = ref.read(newBatchControllerProvider.notifier);
    final l = context.l10n;
    final color = ProductStyle.of(s.product).color;

    return PopScope(
      canPop: s.step == NewBatchStep.product || s.step == NewBatchStep.saved,
      onPopInvoked: (didPop) {
        if (!didPop) c.back();
      },
      child: QatraScaffold(
        voiceKey: _voice[s.step]!,
        title: l.newBatch,
        body: Column(children: [
          if (s.step != NewBatchStep.saved) _Progress(step: s.step.index, total: 5),
          Expanded(
            // Each step slides in from the reading direction's "next" side.
            child: AnimatedSwitcher(
              duration: QatraMotion.reduced(context) ? Duration.zero : QatraMotion.normal,
              switchInCurve: QatraMotion.ease,
              switchOutCurve: Curves.easeIn,
              transitionBuilder: (child, a) => FadeTransition(
                opacity: a,
                child: SlideTransition(
                  position: Tween(
                    begin: Offset(Directionality.of(context) == TextDirection.rtl ? -0.06 : 0.06, 0),
                    end: Offset.zero,
                  ).animate(a),
                  child: child,
                ),
              ),
              child: KeyedSubtree(
                key: ValueKey(s.step),
                child: switch (s.step) {
                  NewBatchStep.product => _ProductStep(onPick: c.chooseProduct, selected: s.product),
                  NewBatchStep.date => DateChoice(date: s.date, onPick: c.chooseDate),
                  NewBatchStep.flowers => _WeightStep(
                      pictogram: ProductStyle.of(s.product).pictogram,
                      label: l.howMuchFlowers,
                      grams: s.flowersGrams,
                      onChanged: c.setFlowers,
                      color: color,
                    ),
                  NewBatchStep.water => _WeightStep(
                      pictogram: Pictogram.drop,
                      label: l.howMuchWater,
                      grams: s.waterGrams,
                      onChanged: c.setWater,
                      color: color,
                    ),
                  NewBatchStep.confirm => _ConfirmStep(state: s),
                  NewBatchStep.saved => _SavedStep(state: s),
                },
              ),
            ),
          ),
        ]),
        bottom: _BottomBar(state: s, controller: c),
      ),
    );
  }
}

class _Progress extends StatelessWidget {
  const _Progress({required this.step, required this.total});
  final int step;
  final int total;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 8),
      child: Row(
        children: List.generate(
          total,
          (i) => Expanded(
            child: AnimatedContainer(
              duration: QatraMotion.normal,
              curve: QatraMotion.ease,
              height: 6,
              margin: const EdgeInsets.symmetric(horizontal: 3),
              decoration: BoxDecoration(
                color: i <= step ? QatraColors.green : QatraColors.raised,
                borderRadius: BorderRadius.circular(3),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ProductStep extends StatelessWidget {
  const _ProductStep({required this.onPick, required this.selected});
  final ValueChanged<ProductType> onPick;
  final ProductType? selected;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
      children: staggered([
        Center(
            child: Text(context.l10n.chooseProduct, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600))),
        const SizedBox(height: 20),
        for (final p in ProductType.values)
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: _ProductChoice(product: p, selected: p == selected, onTap: () => onPick(p)),
          ),
      ]),
    );
  }
}

class _ProductChoice extends StatelessWidget {
  const _ProductChoice({required this.product, required this.selected, required this.onTap});
  final ProductType product;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      selected: selected,
      child: Pressable(
        onTap: onTap,
        child: AnimatedContainer(
          duration: QatraMotion.fast,
          constraints: const BoxConstraints(minHeight: 112),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
          decoration: BoxDecoration(
            color: selected ? QatraColors.greenLight : QatraColors.card,
            borderRadius: BorderRadius.circular(QatraSizes.radius),
            border: Border.all(color: selected ? QatraColors.green : Colors.transparent, width: 2),
            boxShadow: QatraShadows.soft,
          ),
          child: Row(children: [
            ProductBadge(product, size: 80),
            const SizedBox(width: 20),
            Expanded(
              child: Text(productName(context, product),
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600)),
            ),
            SpeakerButton(voiceKey: 'product_${product.code}'),
          ]),
        ),
      ),
    );
  }
}

class _WeightStep extends StatelessWidget {
  const _WeightStep({
    required this.pictogram,
    required this.label,
    required this.grams,
    required this.onChanged,
    required this.color,
  });

  final Pictogram pictogram;
  final String label;
  final int grams;
  final ValueChanged<int> onChanged;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
      children: staggered([
        Row(children: [
          SoftCircle(
            size: 64,
            color: Color.alphaBlend(color.withOpacity(0.14), QatraColors.card),
            child: PictogramView(pictogram, size: 40, color: color),
          ),
          const SizedBox(width: 14),
          Expanded(child: Text(label, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600))),
        ]),
        const SizedBox(height: 20),
        QuantityStepper(grams: grams, onChanged: onChanged, unit: context.l10n.kg, color: color),
      ]),
    );
  }
}

class _ConfirmStep extends StatelessWidget {
  const _ConfirmStep({required this.state});
  final NewBatchState state;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final s = ProductStyle.of(state.product);
    Widget line(Widget pictogram, String text, List<String> spoken, {bool words = false}) => Hear.value(spoken, child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(children: [
            SizedBox.square(dimension: 48, child: Center(child: pictogram)),
            const SizedBox(width: 16),
            Expanded(
              child: Text(text, style: TextStyle(fontSize: words ? 24 : 28, fontWeight: FontWeight.w600)),
            ),
          ]),
        ));
    return ListView(padding: const EdgeInsets.fromLTRB(20, 16, 20, 24), children: [
      PageHeader(visual: ProductBadge(state.product, size: 92), title: productName(context, state.product)),
      GroupedPanel(indent: 64, children: [
        line(const Icon(Icons.calendar_month_rounded, size: 36, color: QatraColors.textMuted),
            dayInWords(context, state.date), Spoken.date(state.date), words: true),
        line(PictogramView(s.pictogram, size: 40, color: s.color), '${formatKg(state.flowersGrams / 1000)} ${l.kg}',
            Spoken.weight(state.flowersGrams)),
        line(PictogramView(Pictogram.drop, size: 40, color: s.color),
            state.waterLater ? l.later : '${formatKg(state.waterGrams / 1000)} ${l.kg}',
            state.waterLater ? const ['say_later'] : Spoken.weight(state.waterGrams)),
      ]),
      if (state.errorVoiceKey != null) ...[
        const SizedBox(height: 16),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          const Icon(Icons.error_outline_rounded, color: QatraColors.error, size: 32),
          const SizedBox(width: 8),
          Flexible(
            child: Text(messageForVoiceKey(l, state.errorVoiceKey!),
                style: const TextStyle(fontSize: 20, color: QatraColors.error, fontWeight: FontWeight.w600)),
          ),
          const SizedBox(width: 8),
          SpeakerButton(voiceKey: state.errorVoiceKey!),
        ]),
      ],
    ]);
  }
}

class _SavedStep extends StatelessWidget {
  const _SavedStep({required this.state});
  final NewBatchState state;

  @override
  Widget build(BuildContext context) {
    final b = state.saved!;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          const _SuccessMark(),
          const SizedBox(height: 16),
          Text(context.l10n.batchSaved, style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w600)),
          const SizedBox(height: 24),
          // The ratio comes from the backend response, never computed here.
          if (b.ratio != null)
            RatioDisplay(ratio: b.ratio, color: ProductStyle.of(state.product).color)
          else
            const Row(mainAxisSize: MainAxisSize.min, children: [
              Icon(Icons.schedule_rounded, size: 40, color: QatraColors.textMuted),
              SizedBox(width: 8),
              PictogramView(Pictogram.drop, size: 44, color: QatraColors.textMuted),
            ]),
          const SizedBox(height: 12),
          Text(b.batchCode, style: const TextStyle(fontSize: 17, color: QatraColors.textSecondary)),
        ]),
      ),
    );
  }
}

/// Saved: a green check that pops in with a little spring and a success tick.
class _SuccessMark extends StatefulWidget {
  const _SuccessMark();

  @override
  State<_SuccessMark> createState() => _SuccessMarkState();
}

class _SuccessMarkState extends State<_SuccessMark> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 700));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_c.isAnimating || _c.isCompleted) return;
    HapticFeedback.mediumImpact();
    if (QatraMotion.reduced(context)) {
      _c.value = 1;
    } else {
      _c.forward();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final pop = CurvedAnimation(parent: _c, curve: Curves.elasticOut);
    final tick = CurvedAnimation(parent: _c, curve: const Interval(0.25, 0.7, curve: Curves.easeOut));
    return ScaleTransition(
      scale: pop,
      child: Container(
        width: 120,
        height: 120,
        decoration: const BoxDecoration(color: QatraColors.green, shape: BoxShape.circle, boxShadow: QatraShadows.lifted),
        child: FadeTransition(
          opacity: tick,
          child: const Icon(Icons.check_rounded, color: Colors.white, size: 72),
        ),
      ),
    );
  }
}

class _BottomBar extends StatelessWidget {
  const _BottomBar({required this.state, required this.controller});
  final NewBatchState state;
  final NewBatchController controller;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final Widget primary;
    switch (state.step) {
      case NewBatchStep.product:
        return const SizedBox.shrink(); // tapping a product moves on
      case NewBatchStep.saved:
        primary = FilledButton.icon(
          onPressed: () => context.pushReplacement('/batches/${state.saved!.id}'),
          icon: const Icon(Icons.visibility_rounded, size: 32),
          label: Text(l.myBatches),
        );
        return Padding(
          padding: const EdgeInsets.all(16),
          child: Row(children: [
            Expanded(child: primary),
            const SizedBox(width: 12),
            OutlinedButton(
              onPressed: () => context.go('/'),
              child: Icon(Icons.home_rounded,
                  size: 36, semanticLabel: MaterialLocalizations.of(context).backButtonTooltip),
            ),
          ]),
        );
      case NewBatchStep.confirm:
        primary = Hear.text('save', child: FilledButton.icon(
          onPressed: state.submitting ? null : controller.submit,
          icon: state.submitting
              ? const CupertinoActivityIndicator(radius: 14, color: Colors.white)
              : const Icon(Icons.check_rounded, size: 36),
          label: Text(l.save),
        ));
      default:
        primary = Hear.text('next', child: FilledButton.icon(
          onPressed: state.canContinue ? controller.next : null,
          icon: const Icon(Icons.arrow_forward_rounded, size: 32), // mirrored automatically in RTL
          label: Text(l.next),
        ));
    }
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        if (state.step == NewBatchStep.water) ...[
          Hear.text('later', child: TextButton.icon(
            onPressed: controller.weighWaterLater,
            icon: const Icon(Icons.schedule_rounded, size: 28),
            label: Text(l.later, style: const TextStyle(fontSize: 20)),
          )),
          const SizedBox(height: 8),
        ],
        SizedBox(width: double.infinity, height: 72, child: primary),
      ]),
    );
  }
}
