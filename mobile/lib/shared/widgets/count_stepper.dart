import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../../core/voice/spoken.dart';
import '../../shared/widgets/hear.dart';

/// −/+ input for whole numbers (bottle counts, prices in millimes): no keyboard.
/// "−" stays on the left and "+" on the right in every language.
class CountStepper extends StatelessWidget {
  const CountStepper({
    super.key,
    required this.value,
    required this.onChanged,
    this.min = 0,
    this.max = 999,
    this.step = 1,
    this.format,
    this.unit,
    this.color = QatraColors.green,
    this.size = 64,
    this.spoken,
  });

  /// How the value is read aloud when tapped or held; a plain number by default.
  final List<String> Function(int)? spoken;

  final int value;
  final ValueChanged<int> onChanged;
  final int min;
  final int max;
  final int step;
  final String Function(int)? format;
  final String? unit;
  final Color color;
  final double size;

  void _change(int delta) {
    final next = (value + delta).clamp(min, max);
    if (next != value) onChanged(next);
  }

  Widget _button(IconData icon, int delta, bool enabled, String label) => Semantics(
        button: true,
        label: label,
        child: SizedBox(
          width: size,
          height: size,
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: color,
              padding: EdgeInsets.zero,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(QatraSizes.radius)),
            ),
            onPressed: enabled ? () => _change(delta) : null,
            child: Icon(icon, size: size * 0.55),
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Row(
      textDirection: TextDirection.ltr,
      mainAxisSize: MainAxisSize.min,
      children: [
        _button(Icons.remove_rounded, -step, value > min, 'minus'),
        Hear.value((spoken ?? Spoken.number)(value), child: ConstrainedBox(
          constraints: BoxConstraints(minWidth: size * 1.6),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Text(format?.call(value) ?? '$value',
                  textDirection: TextDirection.ltr,
                  style: TextStyle(fontSize: size * 0.55, fontWeight: FontWeight.w600, color: color)),
              if (unit != null) Text(unit!, textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 17, color: QatraColors.textSecondary)),
            ]),
          ),
        )),
        _button(Icons.add_rounded, step, value < max, 'plus'),
      ],
    );
  }
}
