import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/voice/spoken.dart';
import '../../l10n/l10n.dart';
import '../../services/providers.dart';
import '../../shared/widgets/count_stepper.dart';
import '../../shared/widgets/hear.dart';
import '../../shared/widgets/panels.dart';
import '../../theme/app_theme.dart';
import '../selling/widgets/sell_section.dart' show showApiError;
import 'workshop_providers.dart';

/// Her workshop's cooling-water alert: off until she sets a temperature.
/// The backend passes it to her still box, which then warns by itself.
class CoolingAlertSetting extends ConsumerWidget {
  const CoolingAlertSetting({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final alert = ref.watch(workshopSettingsProvider).valueOrNull?.coolingAlertC;
    final loaded = ref.watch(workshopSettingsProvider).hasValue;
    return Hear.all(
      alert == null
          ? const ['label_cooling_alert', 'label_no_alert']
          : ['label_cooling_alert', ...Spoken.degrees(alert)],
      child: GroupedPanel(children: [
        PanelRow(
          leading: const SoftCircle(
            size: 44,
            color: QatraColors.warningLight,
            child: Icon(Icons.thermostat_rounded, size: 26, color: QatraColors.warning),
          ),
          title: Text(l.coolingAlert),
          subtitle: Text(alert == null ? l.noAlert : '${_degrees(alert)}°C', textDirection: alert == null ? null : TextDirection.ltr),
          onTap: loaded ? () => _edit(context, ref, alert) : null,
        ),
      ]),
    );
  }

  static String _degrees(double c) => c == c.roundToDouble() ? '${c.round()}' : c.toStringAsFixed(1);

  Future<void> _edit(BuildContext context, WidgetRef ref, double? current) async {
    final result = await showModalBottomSheet<_Choice>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _AlertSheet(current: current),
    );
    if (result == null || !context.mounted) return;
    try {
      await ref.read(workshopRepositoryProvider).setCoolingAlert(result.celsius);
      ref.invalidate(workshopSettingsProvider);
    } on ApiException catch (e) {
      if (context.mounted) showApiError(context, e);
    }
  }
}

class _Choice {
  const _Choice(this.celsius);
  final double? celsius;
}

class _AlertSheet extends StatefulWidget {
  const _AlertSheet({required this.current});
  final double? current;

  @override
  State<_AlertSheet> createState() => _AlertSheetState();
}

class _AlertSheetState extends State<_AlertSheet> {
  // Where the stepper starts when there is no alert yet. Nothing is saved
  // until she presses save: this is not a default threshold.
  static const _startAt = 40;
  late int _value = widget.current?.round() ?? _startAt;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(l.coolingAlert, textAlign: TextAlign.center, style: QatraType.titleStyle),
          const SizedBox(height: 6),
          Hear.value(
            const ['label_cooling_alert_hint'],
            child: Text(l.coolingAlertHint,
                textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, color: QatraColors.textSecondary)),
          ),
          const SizedBox(height: 20),
          Center(
            child: CountStepper(
              value: _value,
              min: 1,
              max: 99,
              size: 64,
              unit: '°C',
              color: QatraColors.warning,
              spoken: Spoken.degrees,
              onChanged: (v) => setState(() => _value = v),
            ),
          ),
          const SizedBox(height: 24),
          SizedBox(
            height: 64,
            child: Hear.text('save',
                child: FilledButton.icon(
                  onPressed: () => Navigator.of(context).pop(_Choice(_value.toDouble())),
                  icon: const Icon(Icons.check_rounded, size: 32),
                  label: Text(l.save),
                )),
          ),
          if (widget.current != null) ...[
            const SizedBox(height: 8),
            Hear.value(
              const ['label_remove_alert'],
              child: TextButton.icon(
                style: TextButton.styleFrom(foregroundColor: QatraColors.error, minimumSize: const Size.fromHeight(56)),
                onPressed: () => Navigator.of(context).pop(const _Choice(null)),
                icon: const Icon(Icons.notifications_off_rounded, size: 26),
                label: Text(l.removeAlert, style: const TextStyle(fontSize: 18)),
              ),
            ),
          ],
        ]),
      ),
    );
  }
}
