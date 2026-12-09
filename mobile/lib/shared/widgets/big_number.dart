import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';

/// A large number with its unit, readable at a glance.
class BigNumber extends StatelessWidget {
  const BigNumber({super.key, required this.value, this.unit, this.icon, this.size = 44, this.color});
  final String value;
  final String? unit;
  final Widget? icon;
  final double size;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? QatraColors.text;
    return Row(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        if (icon != null) ...[icon!, const SizedBox(width: 8)],
        // Numbers are always left-to-right, even inside the RTL layout.
        Directionality(
          textDirection: TextDirection.ltr,
          child: Text(value,
              style: TextStyle(
                  fontSize: size,
                  fontWeight: QatraType.strong,
                  color: c,
                  height: 1.15,
                  fontFeatures: const [FontFeature.tabularFigures()])),
        ),
        if (unit != null) ...[
          const SizedBox(width: 6),
          Text(unit!, style: TextStyle(fontSize: size * 0.45, color: QatraColors.textSecondary)),
        ],
      ],
    );
  }
}
