import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/voice/spoken.dart';
import '../../l10n/l10n.dart';
import '../../models/alert.dart';
import '../../routing/app_router.dart';
import '../../services/providers.dart';
import '../../shared/widgets/hear.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/product_style.dart';
import 'alerts_controller.dart';

/// Watches her alerts above every screen, asking the backend every
/// [alertPollInterval] while the app is open. A NEW unseen alert opens
/// [AlertScreen] over whatever she is doing, vibrates and speaks it.
/// Alerts already unseen when the app starts are on the home screen instead,
/// so opening the app does not throw old alerts at her.
class AlertWatcher extends ConsumerStatefulWidget {
  const AlertWatcher({super.key, required this.child});
  final Widget child;

  @override
  ConsumerState<AlertWatcher> createState() => _AlertWatcherState();
}

class _AlertWatcherState extends ConsumerState<AlertWatcher> {
  /// Alert ids she has already been told about (or that existed at start).
  Set<String>? _known;
  bool _showing = false;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _poll = Timer.periodic(alertPollInterval, (_) => ref.read(alertsControllerProvider.notifier).refresh());
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<List<AppAlert>?>(alertsControllerProvider, (before, alerts) {
      if (alerts == null) {
        _known = null; // signed out: the next sign-in starts fresh
        return;
      }
      final known = _known;
      if (before == null || known == null) {
        // First answer from the backend: these are not news.
        _known = alerts.map((a) => a.id).toSet();
        return;
      }
      final fresh = alerts.where((a) => !a.seen && !known.contains(a.id)).toList();
      if (fresh.isEmpty || _showing) return;
      known.addAll(fresh.map((a) => a.id));
      _show(fresh.first);
    });
    return widget.child;
  }

  Future<void> _show(AppAlert alert) async {
    final nav = ref.read(routerProvider).routerDelegate.navigatorKey.currentState;
    if (nav == null) return;
    _showing = true;
    HapticFeedback.heavyImpact();
    // May stay silent on an iPhone until she has touched the app once (browser rule).
    ref.read(voiceServiceProvider).speakAll(AlertScreen.spokenFor(alert));
    final open = await nav.push<bool>(PageRouteBuilder(
      opaque: false,
      barrierDismissible: false,
      pageBuilder: (_, __, ___) => AlertScreen(alert: alert),
      transitionsBuilder: (_, a, __, child) => FadeTransition(
        opacity: a,
        child: ScaleTransition(
            scale: Tween(begin: 0.96, end: 1.0).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)),
            child: child),
      ),
    ));
    _showing = false;
    await ref.read(alertsControllerProvider.notifier).markSeen(alert.id);
    if (open == true) ref.read(routerProvider).push(AlertScreen.routeFor(alert));
  }
}

/// Full-screen alert: the cooling water of a batch reached her alert (red),
/// or an orchard sensor recommends watering (water blue).
class AlertScreen extends StatelessWidget {
  const AlertScreen({super.key, required this.alert});
  final AppAlert alert;

  static List<String> spokenFor(AppAlert a) => a.isWatering
      ? const ['label_needs_water', 'label_water_trees']
      : [
          'label_too_hot',
          if (a.productType != null) 'product_${a.productType!.code}',
          if (a.valueC != null) ...Spoken.degrees(a.valueC!),
        ];

  /// Where "open" goes: the batch, or her orchard.
  static String routeFor(AppAlert a) => a.isWatering ? '/orchard' : '/batches/${a.batchId}';

  static Color colorOf(AppAlert a) => a.isWatering ? QatraColors.water : QatraColors.error;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final color = colorOf(alert);
    return Scaffold(
      backgroundColor: color,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, box) => SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 24),
            child: ConstrainedBox(
              constraints: BoxConstraints(minHeight: box.maxHeight - 48),
              child: IntrinsicHeight(
                child: Column(children: [
                  const Spacer(),
                  Hear.value(
                    spokenFor(alert),
                    child: Column(children: [
                      _Pulse(
                        size: box.maxHeight < 700 ? 84 : 110,
                        icon: alert.isWatering ? Icons.water_drop_rounded : Icons.thermostat_rounded,
                        color: color,
                      ),
                      const SizedBox(height: 24),
                      Text(alert.isWatering ? l.needsWater : l.tooHot,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                              fontSize: 30, height: 1.3, fontWeight: FontWeight.w700, color: Colors.white)),
                      const SizedBox(height: 12),
                      if (alert.isWatering) ...[
                        Text(l.waterTrees,
                            textAlign: TextAlign.center,
                            style: const TextStyle(fontSize: 24, height: 1.4, fontWeight: FontWeight.w600, color: Colors.white)),
                        if (alert.sensorLabel != null) ...[
                          const SizedBox(height: 8),
                          Text(alert.sensorLabel!,
                              textAlign: TextAlign.center,
                              style: TextStyle(fontSize: 20, color: Colors.white.withOpacity(0.9))),
                        ],
                      ] else ...[
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text('${_deg(alert.valueC!)}°C',
                            textDirection: TextDirection.ltr,
                            style: const TextStyle(
                                fontSize: 72,
                                height: 1.1,
                                fontWeight: FontWeight.w700,
                                color: Colors.white,
                                fontFeatures: [FontFeature.tabularFigures()])),
                      ),
                      const SizedBox(height: 8),
                      Text(productName(context, alert.productType),
                          style: TextStyle(fontSize: 20, color: Colors.white.withOpacity(0.9))),
                      ],
                    ]),
                  ),
                  if (alert.thresholdC != null) ...[
                    const SizedBox(height: 10),
                    Hear.value(
                      ['label_cooling_alert', ...Spoken.degrees(alert.thresholdC!)],
                      child: Text('${l.coolingAlert}: \u2066${_deg(alert.thresholdC!)}°C\u2069',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 16, color: Colors.white.withOpacity(0.8))),
                    ),
                  ],
                  const Spacer(),
                  SizedBox(height: box.maxHeight < 700 ? 20 : 32),
                  Hear.value(
                    [alert.isWatering ? 'label_see_orchard' : 'label_open_batch'],
                    child: _AlertButton(
                      label: alert.isWatering ? l.seeOrchard : l.openBatch,
                      color: color,
                      filled: true,
                      onTap: () => Navigator.of(context).pop(true),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Hear.value(
                    const ['label_got_it'],
                    child: _AlertButton(
                      label: l.gotIt,
                      color: color,
                      filled: false,
                      onTap: () => Navigator.of(context).pop(false),
                    ),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ),
    );
  }

  static String _deg(double c) => c == c.roundToDouble() ? '${c.round()}' : c.toStringAsFixed(1);
}

class _AlertButton extends StatelessWidget {
  const _AlertButton({required this.label, required this.color, required this.filled, required this.onTap});
  final String label;
  final Color color;
  final bool filled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
        onTap: onTap,
        child: Container(
          height: QatraSizes.minTouch,
          width: double.infinity,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: filled ? Colors.white : Colors.transparent,
            border: filled ? null : Border.all(color: Colors.white.withOpacity(0.7), width: 2),
            borderRadius: BorderRadius.circular(QatraSizes.radiusControl),
          ),
          child: Text(label,
              style: TextStyle(
                  fontSize: 20, fontWeight: FontWeight.w600, color: filled ? color : Colors.white)),
        ),
      );
}

/// A thermometer (or a water drop) in a softly pulsing ring.
class _Pulse extends StatefulWidget {
  const _Pulse({required this.size, required this.icon, required this.color});
  final double size;
  final IconData icon;
  final Color color;

  @override
  State<_Pulse> createState() => _PulseState();
}

class _PulseState extends State<_Pulse> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400))..repeat();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SizedBox(
        width: widget.size * 1.36,
        height: widget.size * 1.36,
        child: AnimatedBuilder(
          animation: _c,
          builder: (_, child) => Stack(alignment: Alignment.center, children: [
            Container(
              width: widget.size * (1 + 0.36 * _c.value),
              height: widget.size * (1 + 0.36 * _c.value),
              decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withOpacity(0.18 * (1 - _c.value))),
            ),
            child!,
          ]),
          child: Container(
            width: widget.size,
            height: widget.size,
            decoration: const BoxDecoration(shape: BoxShape.circle, color: Colors.white),
            child: Icon(widget.icon, size: widget.size * 0.58, color: widget.color),
          ),
        ),
      );
}
