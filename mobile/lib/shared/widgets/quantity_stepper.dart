import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../core/util/format.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../core/voice/spoken.dart';
import '../../shared/widgets/hear.dart';

/// −/+ weight input: no keyboard. Value kept in whole grams.
/// The top row moves by [bigStepGrams], the bottom row by [smallStepGrams];
/// each row says how much it moves. Holding a button repeats, faster and faster.
class QuantityStepper extends StatelessWidget {
  const QuantityStepper({
    super.key,
    required this.grams,
    required this.onChanged,
    required this.unit,
    this.maxGrams = 1000000,
    this.bigStepGrams = 1000,
    this.smallStepGrams = 100,
    this.color = QatraColors.green,
  });

  final int grams;
  final ValueChanged<int> onChanged;
  final String unit;
  final int maxGrams;
  final int bigStepGrams;
  final int smallStepGrams;
  final Color color;

  void _change(int delta) {
    final next = (grams + delta).clamp(0, maxGrams);
    if (next != grams) onChanged(next);
  }

  @override
  Widget build(BuildContext context) {
    Widget stepRow(int step, {required bool big}) {
      final amount = '${formatKg(step / 1000)} $unit';
      return Row(
        // "−" on the left and "+" on the right regardless of RTL, like a scale.
        textDirection: TextDirection.ltr,
        children: [
          _StepButton(
            icon: Icons.remove_rounded,
            big: big,
            color: color,
            enabled: grams > 0,
            label: '− $amount',
            onStep: () => _change(-step),
          ),
          Expanded(
            child: Text(amount,
                textAlign: TextAlign.center,
                style: TextStyle(
                    fontSize: big ? 22 : 18,
                    fontWeight: FontWeight.w600,
                    color: big ? QatraColors.text : QatraColors.textSecondary)),
          ),
          _StepButton(
            icon: Icons.add_rounded,
            big: big,
            color: color,
            enabled: grams < maxGrams,
            label: '+ $amount',
            onStep: () => _change(step),
          ),
        ],
      );
    }

    return Column(mainAxisSize: MainAxisSize.min, children: [
      // The reading, like the display of a scale.
      Hear.value(Spoken.weight(grams), child: Semantics(
        liveRegion: true,
        label: '${formatKg(grams / 1000)} $unit',
        excludeSemantics: true,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            color: Color.alphaBlend(color.withOpacity(0.08), QatraColors.card),
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: color.withOpacity(0.25), width: 1.5),
          ),
          child: FittedBox(
            fit: BoxFit.scaleDown,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text(formatKg(grams / 1000),
                    textDirection: TextDirection.ltr,
                    style: TextStyle(
                        fontSize: 72,
                        height: 1.15,
                        fontWeight: FontWeight.w600,
                        color: color,
                        fontFeatures: const [FontFeature.tabularFigures()])),
                const SizedBox(width: 10),
                Text(unit, style: TextStyle(fontSize: 26, fontWeight: FontWeight.w600, color: color)),
              ],
            ),
          ),
        ),
      )),
      const SizedBox(height: 20),
      stepRow(bigStepGrams, big: true),
      const SizedBox(height: 14),
      stepRow(smallStepGrams, big: false),
    ]);
  }
}

class _StepButton extends StatefulWidget {
  const _StepButton({
    required this.icon,
    required this.big,
    required this.color,
    required this.onStep,
    required this.enabled,
    required this.label,
  });

  final IconData icon;
  final bool big;
  final Color color;
  final VoidCallback onStep;
  final bool enabled;

  /// Read by screen readers, e.g. "+ 1 kg".
  final String label;

  @override
  State<_StepButton> createState() => _StepButtonState();
}

class _StepButtonState extends State<_StepButton> {
  Timer? _timer;
  bool _down = false;
  int _repeats = 0;

  void _step() {
    if (!widget.enabled) return _stop();
    HapticFeedback.selectionClick();
    widget.onStep();
  }

  /// One step at once; held, it repeats after a pause, then speeds up.
  void _start() {
    if (!widget.enabled) return;
    setState(() => _down = true);
    _step();
    _repeats = 0;
    _timer = Timer(const Duration(milliseconds: 450), _tick);
  }

  void _tick() {
    if (!_down) return;
    _step();
    _repeats++;
    _timer = Timer(Duration(milliseconds: _repeats < 6 ? 180 : 80), _tick);
  }

  void _stop() {
    _timer?.cancel();
    _timer = null;
    if (_down && mounted) setState(() => _down = false);
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final size = widget.big ? 84.0 : 64.0;
    final c = widget.color;
    final bg = widget.big ? c : Color.alphaBlend(c.withOpacity(0.14), QatraColors.card);
    final fg = widget.big ? Colors.white : c;
    return Semantics(
      button: true,
      enabled: widget.enabled,
      label: widget.label,
      onTap: widget.enabled ? widget.onStep : null,
      excludeSemantics: true,
      child: Listener(
        onPointerDown: (_) => _start(),
        onPointerUp: (_) => _stop(),
        onPointerCancel: (_) => _stop(),
        child: AnimatedOpacity(
          opacity: widget.enabled ? 1 : 0.35,
          duration: QatraMotion.fast,
          child: AnimatedScale(
            scale: _down && !QatraMotion.reduced(context) ? 0.92 : 1,
            duration: Duration(milliseconds: _down ? 70 : 200),
            curve: Curves.easeOut,
            child: Container(
              width: size,
              height: size,
              decoration: BoxDecoration(
                color: bg,
                borderRadius: BorderRadius.circular(widget.big ? 26 : 20),
                boxShadow: widget.big && !_down ? QatraShadows.lifted : const [],
              ),
              child: Icon(widget.icon, color: fg, size: size * 0.55),
            ),
          ),
        ),
      ),
    );
  }
}
