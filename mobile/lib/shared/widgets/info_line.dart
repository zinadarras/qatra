import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../../shared/widgets/hear.dart';

/// One line of information led by a line icon: one icon size, one gap, text roles.
class InfoLine extends StatelessWidget {
  const InfoLine(this.icon, this.text, {super.key, this.muted = false, this.color, this.spoken});
  final IconData icon;
  final String text;

  /// Meta line (dates, notes): smaller, muted.
  final bool muted;

  /// Overrides the icon and text colour (warnings, errors).
  final Color? color;

  /// How the line is read aloud when tapped or held (see Spoken).
  final List<String>? spoken;

  @override
  Widget build(BuildContext context) {
    final c = color ?? (muted ? QatraColors.textMuted : QatraColors.textSecondary);
    final line = Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(padding: const EdgeInsets.only(top: 4), child: Icon(icon, size: 20, color: c)),
        const SizedBox(width: 8),
        Expanded(
          child: Text(text,
              style: TextStyle(
                  fontSize: muted ? QatraType.caption : QatraType.body,
                  color: color ?? (muted ? QatraColors.textSecondary : QatraColors.text))),
        ),
      ]),
    );
    return spoken == null ? line : Hear.value(spoken!, child: line);
  }
}
