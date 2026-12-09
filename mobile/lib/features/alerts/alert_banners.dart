import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../l10n/l10n.dart';
import '../../models/alert.dart';
import '../../shared/widgets/hear.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/product_style.dart';
import 'alert_watcher.dart';
import 'alerts_controller.dart';

/// On the home screen: one red banner per alert she has not dismissed.
/// Tapping opens the batch (or her orchard) and marks the alert seen.
class AlertBanners extends ConsumerWidget {
  const AlertBanners({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final alerts = ref.watch(unseenAlertsProvider);
    if (alerts.isEmpty) return const SizedBox.shrink();
    return Column(children: [
      for (final a in alerts.take(3))
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: Hear.all(
            AlertScreen.spokenFor(a),
            child: _AlertBanner(
              alert: a,
              onTap: () {
                ref.read(alertsControllerProvider.notifier).markSeen(a.id);
                context.push(AlertScreen.routeFor(a));
              },
            ),
          ),
        ),
    ]);
  }
}

class _AlertBanner extends StatelessWidget {
  const _AlertBanner({required this.alert, required this.onTap});
  final AppAlert alert;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final color = AlertScreen.colorOf(alert);
    return Pressable(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: color,
          borderRadius: BorderRadius.circular(QatraSizes.radius),
        ),
        child: Row(children: [
          Container(
            width: 48,
            height: 48,
            alignment: Alignment.center,
            decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
            child: Icon(alert.isWatering ? Icons.water_drop_rounded : Icons.thermostat_rounded, size: 30, color: color),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(alert.isWatering ? l.needsWater : l.tooHot,
                  style: const TextStyle(fontSize: 17, height: 1.35, fontWeight: FontWeight.w600, color: Colors.white)),
              if (alert.isWatering)
                Text(alert.sensorLabel ?? l.waterTrees, style: TextStyle(fontSize: 15, color: Colors.white.withOpacity(0.9)))
              else
                Text.rich(
                  TextSpan(children: [
                    TextSpan(text: '${productName(context, alert.productType)} · '),
                    TextSpan(text: '\u2066${alert.valueC!.round()}°C\u2069', style: const TextStyle(fontWeight: FontWeight.w600)),
                  ]),
                  style: TextStyle(fontSize: 15, color: Colors.white.withOpacity(0.9)),
                ),
            ]),
          ),
          const Icon(Icons.arrow_forward_ios_rounded, size: 18, color: Colors.white),
        ]),
      ),
    );
  }
}
