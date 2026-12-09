import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/spoken.dart';
import '../../l10n/l10n.dart';
import '../../models/box.dart';
import '../../services/providers.dart';
import '../../shared/widgets/hear.dart';
import '../../shared/widgets/panels.dart';
import '../../theme/app_theme.dart';
import '../batches/date_choice.dart' show dayInWords;
import '../selling/widgets/sell_section.dart' show showApiError;
import 'workshop_providers.dart';

/// Her still box(es) on the Workshop screen: connected or not, zero the scale
/// from the phone, and the history of every zeroing. Hidden without a box.
class BoxSection extends ConsumerWidget {
  const BoxSection({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final boxes = ref.watch(myBoxesProvider).valueOrNull ?? const <StillBox>[];
    if (boxes.isEmpty) return const SizedBox.shrink();
    final l = context.l10n;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      SectionHeader(l.stillBox),
      for (final (i, b) in boxes.indexed) ...[
        if (i > 0) const SizedBox(height: 12),
        _BoxPanel(box: b, number: boxes.length > 1 ? i + 1 : null),
      ],
    ]);
  }
}

class _BoxPanel extends ConsumerWidget {
  const _BoxPanel({required this.box, this.number});
  final StillBox box;
  final int? number;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final last = box.lastTare;
    return GroupedPanel(children: [
      Hear.all(
        [box.online ? 'label_box_online' : 'label_box_offline'],
        child: PanelRow(
          leading: SoftCircle(
            size: 44,
            color: box.online ? QatraColors.greenLight : QatraColors.raised,
            child: Icon(Icons.scale_rounded, size: 26, color: box.online ? QatraColors.green : QatraColors.textMuted),
          ),
          title: Text(box.label ?? (number == null ? l.stillBox : '${l.stillBox} $number')),
          subtitle: Row(children: [
            Container(
              width: 10,
              height: 10,
              decoration: BoxDecoration(
                  shape: BoxShape.circle, color: box.online ? QatraColors.green : QatraColors.textMuted),
            ),
            const SizedBox(width: 6),
            Flexible(child: Text(box.online ? l.boxOnline : l.boxOffline)),
          ]),
        ),
      ),
      // Offline: the box cannot hear the phone, so the tare is not offered; tapping says why.
      Hear.all(
        box.online ? const ['label_tare_scale'] : const ['label_tare_scale', 'label_box_offline'],
        child: Opacity(
          opacity: box.online ? 1 : 0.5,
          child: PanelRow(
            leading: SoftCircle(
              size: 44,
              color: box.online ? QatraColors.greenLight : QatraColors.raised,
              child: Text('0',
                  textScaler: TextScaler.noScaling, // a symbol inside a fixed circle
                  style: TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w700,
                      color: box.online ? QatraColors.green : QatraColors.textMuted)),
            ),
            title: Text(l.tareScale),
            onTap: box.online
                ? () => _tare(context, ref)
                : () => ref.read(voiceServiceProvider).speakAll(const ['label_box_offline']),
          ),
        ),
      ),
      Hear.all(
        ['label_tare_history', if (last != null) ...TareRow.spokenFor(last) else 'label_no_tares'],
        child: PanelRow(
          leading: const SoftCircle(
            size: 44,
            color: QatraColors.raised,
            child: Icon(Icons.history_rounded, size: 26, color: QatraColors.textSecondary),
          ),
          title: Text(l.tareHistory),
          subtitle: Text(last == null ? l.noTaresYet : '${TareRow.when(context, last)} · ${TareRow.outcome(context, last)}'),
          onTap: () => context.push('/workshop/box/${box.id}/tares'),
        ),
      ),
    ]);
  }

  Future<void> _tare(BuildContext context, WidgetRef ref) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => TareSheet(boxId: box.id),
    );
    ref.invalidate(myBoxesProvider);
    ref.invalidate(tareHistoryProvider(box.id));
  }
}

enum _Phase { ready, sending, waiting, done, failed, noAnswer }

/// Step by step: empty the scale → zero it → wait for the box → the result.
class TareSheet extends ConsumerStatefulWidget {
  const TareSheet({super.key, required this.boxId});
  final String boxId;

  /// How often the sheet asks whether the box answered.
  static const poll = Duration(milliseconds: 1500);

  @override
  ConsumerState<TareSheet> createState() => _TareSheetState();
}

class _TareSheetState extends ConsumerState<TareSheet> {
  _Phase _phase = _Phase.ready;
  Tare? _result;
  Timer? _timer;

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() => _phase = _Phase.sending);
    try {
      final t = await ref.read(devicesRepositoryProvider).tare(widget.boxId);
      if (!mounted) return;
      setState(() => _phase = _Phase.waiting);
      _timer = Timer.periodic(TareSheet.poll, (_) => _check(t.id));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _phase = _Phase.ready);
      showApiError(context, e);
    }
  }

  Future<void> _check(String id) async {
    try {
      final history = await ref.read(devicesRepositoryProvider).tares(widget.boxId);
      final t = history.where((x) => x.id == id).firstOrNull;
      if (!mounted || t == null || t.waiting) return;
      _timer?.cancel();
      final phase = switch (t.status) { 'done' => _Phase.done, 'failed' => _Phase.failed, _ => _Phase.noAnswer };
      setState(() {
        _result = t;
        _phase = phase;
      });
      ref.read(voiceServiceProvider).speakAll(TareRow.spokenOutcome(t));
    } on ApiException {
      // keep waiting; the next tick tries again
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final (Widget visual, String title, List<String> spoken, String? detail) = switch (_phase) {
      _Phase.ready || _Phase.sending => (
          const _Badge(color: QatraColors.green, light: QatraColors.greenLight, child: Text('0', textScaler: TextScaler.noScaling, style: TextStyle(fontSize: 44, fontWeight: FontWeight.w700, color: QatraColors.green))),
          l.tareScale,
          const ['label_tare_hint'],
          l.tareHint,
        ),
      _Phase.waiting => (
          const SizedBox(width: 96, height: 96, child: Padding(padding: EdgeInsets.all(18), child: CircularProgressIndicator(strokeWidth: 5))),
          l.tareWaiting,
          const ['label_tare_waiting'],
          null,
        ),
      _Phase.done => (
          const _Badge(color: QatraColors.green, light: QatraColors.greenLight, child: Icon(Icons.check_rounded, size: 56, color: QatraColors.green)),
          l.tareDone,
          TareRow.spokenOutcome(_result!),
          (_result!.removedG ?? 0) <= 0 ? null : '${l.tareContainer}: ${formatKg(_result!.removedG! / 1000)} ${l.kg}',
        ),
      _Phase.failed => (
          const _Badge(color: QatraColors.error, light: Color(0xFFFBE9E7), child: Icon(Icons.close_rounded, size: 56, color: QatraColors.error)),
          l.tareFailed,
          TareRow.spokenOutcome(_result!),
          TareRow.reasonText(context, _result!.reason),
        ),
      _Phase.noAnswer => (
          const _Badge(color: QatraColors.warning, light: QatraColors.warningLight, child: Icon(Icons.question_mark_rounded, size: 52, color: QatraColors.warning)),
          l.tareNoAnswer,
          const ['label_tare_no_answer'],
          null,
        ),
    };
    final again = _phase == _Phase.failed || _phase == _Phase.noAnswer;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Hear.value(
            spoken,
            child: Column(children: [
              AnimatedSwitcher(duration: const Duration(milliseconds: 250), child: KeyedSubtree(key: ValueKey(_phase), child: visual)),
              const SizedBox(height: 16),
              Text(title, textAlign: TextAlign.center, style: QatraType.headlineStyle),
              if (detail != null) ...[
                const SizedBox(height: 8),
                Text(detail, textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, color: QatraColors.textSecondary)),
              ],
            ]),
          ),
          const SizedBox(height: 24),
          if (_phase == _Phase.ready || _phase == _Phase.sending || again)
            SizedBox(
              height: 64,
              child: Hear.value(
                [again ? 'label_try_again' : 'label_tare_now'],
                child: FilledButton(
                  onPressed: _phase == _Phase.sending ? null : _send,
                  child: Text(again ? l.tryAgain : l.tareNow),
                ),
              ),
            ),
          if (_phase == _Phase.done)
            SizedBox(
              height: 64,
              child: Hear.text('back', child: FilledButton(onPressed: () => Navigator.of(context).pop(), child: Text(l.back))),
            ),
        ]),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({required this.color, required this.light, required this.child});
  final Color color;
  final Color light;
  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
        width: 96,
        height: 96,
        alignment: Alignment.center,
        decoration: BoxDecoration(shape: BoxShape.circle, color: light, border: Border.all(color: color.withOpacity(0.25), width: 2)),
        child: child,
      );
}

/// Every tare of one box, newest first. Nothing here can be deleted.
class TareHistoryScreen extends ConsumerWidget {
  const TareHistoryScreen({super.key, required this.boxId});
  final String boxId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final async = ref.watch(tareHistoryProvider(boxId));
    return Scaffold(
      appBar: AppBar(title: Hear.value(const ['label_tare_history'], child: Text(l.tareHistory))),
      body: async.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(
          child: TextButton(onPressed: () => ref.invalidate(tareHistoryProvider(boxId)), child: Text(l.tryAgain)),
        ),
        data: (tares) => RefreshIndicator(
          onRefresh: () => ref.refresh(tareHistoryProvider(boxId).future),
          child: tares.isEmpty
              ? ListView(children: [
                  const SizedBox(height: 80),
                  Hear.value(const ['label_no_tares'],
                      child: Text(l.noTaresYet, textAlign: TextAlign.center, style: QatraType.titleStyle)),
                ])
              : ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 40), children: [
                  GroupedPanel(children: [for (final t in tares) TareRow(tare: t)]),
                ]),
        ),
      ),
    );
  }
}

/// One line of the history: what happened, when, and how.
class TareRow extends StatelessWidget {
  const TareRow({super.key, required this.tare});
  final Tare tare;

  static String when(BuildContext context, Tare t) {
    final d = t.requestedAt;
    return '${dayInWords(context, d)} \u2066${d.hour.toString().padLeft(2, '0')}:${d.minute.toString().padLeft(2, '0')}\u2069';
  }

  static String outcome(BuildContext context, Tare t) {
    final l = context.l10n;
    return switch (t.status) {
      'done' => l.tareDone,
      'failed' => l.tareFailed,
      'no_answer' => l.tareNoAnswer,
      _ => l.tareWaiting,
    };
  }

  static String? reasonText(BuildContext context, String? reason) {
    final l = context.l10n;
    return switch (reason) {
      'unstable' => l.tareUnstable,
      'busy' => l.tareBusy,
      'sensor_error' => l.tareSensorError,
      'overload' => l.tareOverload,
      _ => null,
    };
  }

  static String? _reasonKey(String? reason) => switch (reason) {
        'unstable' => 'label_tare_unstable',
        'busy' => 'label_tare_busy',
        'sensor_error' => 'label_tare_sensor_error',
        'overload' => 'label_tare_overload',
        _ => null,
      };

  static List<String> spokenOutcome(Tare t) => [
        switch (t.status) {
          'done' => 'label_tare_done',
          'failed' => 'label_tare_failed',
          'no_answer' => 'label_tare_no_answer',
          _ => 'label_tare_waiting',
        },
        if (_reasonKey(t.reason) case final k?) k,
        if (t.status == 'done' && t.removedG != null && t.removedG! > 0) ...['label_tare_container', ...Spoken.weight(t.removedG!)],
      ];

  static List<String> spokenFor(Tare t) =>
      [...Spoken.date(t.requestedAt), t.fromBox ? 'label_tare_from_box' : 'label_tare_from_phone', ...spokenOutcome(t)];

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final (IconData icon, Color color) = switch (tare.status) {
      'done' => (Icons.check_circle_rounded, QatraColors.green),
      'failed' => (Icons.cancel_rounded, QatraColors.error),
      'no_answer' => (Icons.help_rounded, QatraColors.warning),
      _ => (Icons.schedule_rounded, QatraColors.textMuted),
    };
    final details = [
      tare.fromBox ? l.tareFromBox : l.tareFromPhone,
      if (tare.status == 'done' && (tare.removedG ?? 0) > 0) '${l.tareContainer} \u2066${formatKg(tare.removedG! / 1000)}\u2069 ${l.kg}',
      if (reasonText(context, tare.reason) case final r?) r,
    ];
    return Hear.all(
      spokenFor(tare),
      child: PanelRow(
        leading: Icon(icon, size: 34, color: color),
        title: Text(outcome(context, tare)),
        subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(when(context, tare)),
          Text(details.join(' · ')),
        ]),
      ),
    );
  }
}
