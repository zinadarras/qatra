import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/selling.dart';
import '../../shared/widgets/count_stepper.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../shared/widgets/speaker_button.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import 'selling_providers.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';
import 'widgets/sell_section.dart' show showApiError;

/// السوق: take bottles in the morning, count what comes back in the evening.
/// sold = taken − returned (calculated by the backend).
class SoukScreen extends ConsumerWidget {
  const SoukScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(soukProvider);
    return QatraScaffold(
      voiceKey: VoiceKeys.souk,
      title: context.l10n.souk,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(soukProvider)),
        data: (s) => s.open == null ? _NoDayOpen(s) : _DayOpen(s),
      ),
    );
  }
}

class _NoDayOpen extends ConsumerStatefulWidget {
  const _NoDayOpen(this.s);
  final SoukOverview s;

  @override
  ConsumerState<_NoDayOpen> createState() => _NoDayOpenState();
}

class _NoDayOpenState extends ConsumerState<_NoDayOpen> {
  final _market = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _market.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    final name = _market.text.trim();
    if (name.length < 2) return;
    setState(() => _busy = true);
    try {
      await ref.read(sellingActionsProvider).openSouk(name);
    } on ApiException catch (e) {
      if (mounted) showApiError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final s = widget.s;
    final knownMarkets = {for (final h in s.history) h.marketName}.toList();
    if (s.available.isEmpty && s.history.isEmpty) {
      return EmptyState(
          pictogram: Pictogram.basket, title: l.nothingToSell, hint: l.nothingToSellHint, voiceKey: VoiceKeys.emptyToSell);
    }
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
      children: staggered([
        if (s.available.isEmpty)
          EmptyState(
              pictogram: Pictogram.basket, title: l.nothingToSell, hint: l.nothingToSellHint, voiceKey: VoiceKeys.emptyToSell)
        else ...[
          SectionHeader(l.forSale),
          GroupedPanel(indent: 54, children: [
            for (final g in s.available) _GroupRow(g, trailing: Text('${g.count}', style: _bigNumber(g))),
          ]),
          SectionHeader(l.whichSouk),
          Surface(
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              if (knownMarkets.isNotEmpty) ...[
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final m in knownMarkets)
                    _Pill(label: m, selected: _market.text == m, onTap: () => setState(() => _market.text = m)),
                ]),
                const SizedBox(height: 12),
              ],
              TextField(
                controller: _market,
                style: const TextStyle(fontSize: 20),
                decoration: const InputDecoration(prefixIcon: Icon(Icons.storefront_outlined)),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 12),
              SizedBox(
                height: 72,
                child: Hear.text('goToSouk', child: FilledButton.icon(
                  onPressed: _busy || _market.text.trim().length < 2 ? null : _open,
                  icon: const PictogramView(Pictogram.basket, size: 36, color: Colors.white),
                  label: Text(l.goToSouk, style: const TextStyle(fontSize: 20)),
                )),
              ),
            ]),
          ),
        ],
        if (s.history.isNotEmpty) ...[
          const SizedBox(height: 28),
          GroupedPanel(indent: 54, children: [
            for (final h in s.history)
              PanelRow(
                leading: const SoftCircle(
                    size: 40,
                    color: QatraColors.raised,
                    child: PictogramView(Pictogram.stall, size: 26, color: QatraColors.textSecondary)),
                title: Text(h.marketName),
                subtitle: Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 10, children: [
                  Hear.value(Spoken.date(h.openedAt.toLocal()), child: Text(formatDate(isoDate(h.openedAt.toLocal())))),
                  Hear.value(Spoken.bottles(h.sold), child: Row(mainAxisSize: MainAxisSize.min, children: [
                    const PictogramView(Pictogram.bottle, size: 16, color: QatraColors.textMuted),
                    Text(' ${h.sold}'),
                  ])),
                ]),
                trailing: Hear.value(Spoken.dinars(h.totalTnd),
                    child: Text('${formatTnd(h.totalTnd)} ${l.tnd}',
                        textDirection: TextDirection.ltr,
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
              ),
          ]),
        ],
      ]),
    );
  }
}

/// A market name to pick: a rounded pill, green when chosen.
class _Pill extends StatelessWidget {
  const _Pill({required this.label, required this.selected, required this.onTap});
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Semantics(
        selected: selected,
        child: Pressable(
          onTap: onTap,
          child: AnimatedContainer(
            duration: QatraMotion.fast,
            constraints: const BoxConstraints(minHeight: 48),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            decoration: BoxDecoration(
              color: selected ? QatraColors.green : QatraColors.page,
              borderRadius: BorderRadius.circular(999),
            ),
            child: Text(label,
                style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w600,
                    color: selected ? Colors.white : QatraColors.text)),
          ),
        ),
      );
}

class _DayOpen extends ConsumerStatefulWidget {
  const _DayOpen(this.s);
  final SoukOverview s;

  @override
  ConsumerState<_DayOpen> createState() => _DayOpenState();
}

class _DayOpenState extends ConsumerState<_DayOpen> {
  final Map<String, int> _toTake = {};
  bool _busy = false;

  String _k(BottleGroup g) => '${g.productType.code}|${g.volumeMl}';

  Future<void> _take() async {
    final lines = [
      for (final g in widget.s.available)
        if ((_toTake[_k(g)] ?? 0) > 0) (product: g.productType, volumeMl: g.volumeMl, count: _toTake[_k(g)]!),
    ];
    if (lines.isEmpty) return;
    setState(() => _busy = true);
    try {
      await ref.read(sellingActionsProvider).take(widget.s.open!.id, lines);
      _toTake.clear();
    } on ApiException catch (e) {
      if (mounted) showApiError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _close() async {
    final day = widget.s.open!;
    final result = await Navigator.of(context).push<SoukCloseResult>(
      MaterialPageRoute(builder: (_) => _CloseDayScreen(day: day)),
    );
    if (result == null || !mounted) return;
    await showDialog<void>(
      context: context,
      builder: (_) => AlertDialog(
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          const PictogramView(Pictogram.coins, size: 72, color: QatraColors.green),
          const SizedBox(height: 8),
          Hear.value(Spoken.bottles(result.sold),
              child: Text('${result.sold} ${context.l10n.sold}', style: const TextStyle(fontSize: 20))),
          const SizedBox(height: 8),
          Hear.value(Spoken.dinars(result.totalTnd),
              child: Text('${formatTnd(result.totalTnd)} ${context.l10n.tnd}',
                  textDirection: TextDirection.ltr,
                  style: const TextStyle(fontSize: 44, fontWeight: FontWeight.w600, color: QatraColors.green))),
        ]),
        actions: [
          FilledButton(
              onPressed: () => Navigator.of(context).pop(),
              child:
                  Icon(Icons.check_rounded, size: 32, semanticLabel: MaterialLocalizations.of(context).okButtonLabel)),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final s = widget.s;
    final day = s.open!;
    final anyToTake = _toTake.values.any((v) => v > 0);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
      children: staggered([
        // Today's souk, open: the green card says where she is.
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(24),
            gradient: const LinearGradient(
              begin: AlignmentDirectional.topStart,
              end: AlignmentDirectional.bottomEnd,
              colors: [Color(0xFF2A7148), QatraColors.green, QatraColors.greenDeep],
              stops: [0, 0.45, 1],
            ),
            boxShadow: QatraShadows.lifted,
          ),
          child: Row(children: [
            Container(
              width: 64,
              height: 64,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: Colors.white.withOpacity(0.14), shape: BoxShape.circle),
              child: const PictogramView(Pictogram.basket, size: 40, color: Colors.white),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Text(day.marketName,
                  style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600, color: Colors.white)),
            ),
          ]),
        ),
        if (day.taken.isNotEmpty) ...[
          SectionHeader(l.taken),
          GroupedPanel(indent: 54, children: [
            for (final g in day.taken) _GroupRow(g, trailing: Text('${g.count}', style: _bigNumber(g))),
          ]),
        ],
        if (s.available.isNotEmpty) ...[
          SectionHeader(l.takeBottles, trailing: const SpeakerButton(voiceKey: VoiceKeys.souk)),
          GroupedPanel(indent: 54, children: [
            for (final g in s.available)
              _GroupRow(g,
                  trailing: CountStepper(
                    value: _toTake[_k(g)] ?? 0,
                    max: g.count,
                    size: 48,
                    spoken: Spoken.bottles,
                    onChanged: (v) => setState(() => _toTake[_k(g)] = v),
                  )),
          ]),
          const SizedBox(height: 12),
          SizedBox(
            height: 64,
            child: Hear.text('take', child: FilledButton.icon(
              onPressed: _busy || !anyToTake ? null : _take,
              icon: const Icon(Icons.shopping_basket_rounded, size: 30),
              label: Text(l.take, style: const TextStyle(fontSize: 20)),
            )),
          ),
        ],
        const SizedBox(height: 28),
        SizedBox(
          height: 72,
          child: Hear.text('endDay', child: OutlinedButton.icon(
            onPressed: _busy ? null : _close,
            icon: const Icon(Icons.nightlight_outlined, size: 30),
            label: Text(l.endDay, style: const TextStyle(fontSize: 20)),
          )),
        ),
      ]),
    );
  }
}

/// Evening: for each product and size taken, how many came back and the price of one bottle.
class _CloseDayScreen extends ConsumerStatefulWidget {
  const _CloseDayScreen({required this.day});
  final OpenSoukDay day;

  @override
  ConsumerState<_CloseDayScreen> createState() => _CloseDayScreenState();
}

class _CloseDayScreenState extends ConsumerState<_CloseDayScreen> {
  late final List<int> _returned = List.filled(widget.day.taken.length, 0);
  late final List<int> _priceMillimes = List.filled(widget.day.taken.length, 0); // no default price is invented
  bool _busy = false;

  bool get _valid =>
      widget.day.taken.isEmpty ||
      List.generate(widget.day.taken.length, (i) {
        final allBack = _returned[i] == widget.day.taken[i].count;
        return allBack || _priceMillimes[i] > 0;
      }).every((ok) => ok);

  Future<void> _submit() async {
    setState(() => _busy = true);
    try {
      final lines = [
        for (var i = 0; i < widget.day.taken.length; i++)
          SoukCloseLine(
            productType: widget.day.taken[i].productType,
            volumeMl: widget.day.taken[i].volumeMl,
            returned: _returned[i],
            // all bottles back: nothing sold, the price is not used
            priceMillimes: _priceMillimes[i] > 0 ? _priceMillimes[i] : 1,
          ),
      ];
      final r = await ref.read(sellingActionsProvider).closeSouk(widget.day.id, lines);
      if (mounted) Navigator.of(context).pop(r);
    } on ApiException catch (e) {
      if (mounted) showApiError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return QatraScaffold(
      voiceKey: VoiceKeys.soukClose,
      title: l.endDay,
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 32), children: [
        for (var i = 0; i < widget.day.taken.length; i++) ...[
          Entrance(
            index: i,
            child: Surface(
              child: Column(children: [
                _GroupRow(widget.day.taken[i],
                    trailing: Text('${widget.day.taken[i].count}', style: _bigNumber(widget.day.taken[i]))),
                const Divider(height: 24),
                Text(l.returned, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                CountStepper(
                  value: _returned[i],
                  max: widget.day.taken[i].count,
                  size: 56,
                  spoken: Spoken.bottles,
                  onChanged: (v) => setState(() => _returned[i] = v),
                ),
                const SizedBox(height: 12),
                Text(l.pricePerBottle, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                CountStepper(
                  value: _priceMillimes[i],
                  max: 1000000,
                  step: 500,
                  size: 56,
                  unit: l.tnd,
                  format: formatTndMillimes,
                  spoken: Spoken.money,
                  onChanged: (v) => setState(() => _priceMillimes[i] = v),
                ),
              ]),
            ),
          ),
          const SizedBox(height: 12),
        ],
      ]),
      bottom: Padding(
        padding: const EdgeInsets.all(16),
        child: SizedBox(
          height: 72,
          child: Hear.text('endDay', child: FilledButton.icon(
            onPressed: _busy || !_valid ? null : _submit,
            icon: const Icon(Icons.check_rounded, size: 36),
            label: Text(l.endDay, style: const TextStyle(fontSize: 20)),
          )),
        ),
      ),
    );
  }
}

TextStyle _bigNumber(BottleGroup _) =>
    const TextStyle(fontSize: 32, fontWeight: FontWeight.w600, fontFeatures: [FontFeature.tabularFigures()]);

class _GroupRow extends StatelessWidget {
  const _GroupRow(this.g, {required this.trailing});
  final BottleGroup g;
  final Widget trailing;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(children: [
        ProductBadge(g.productType, size: 40),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(productName(context, g.productType),
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
            Text('${g.volumeMl} ${context.l10n.ml}', textDirection: TextDirection.ltr, style: QatraType.captionStyle),
          ]),
        ),
        trailing,
      ]),
    );
  }
}
