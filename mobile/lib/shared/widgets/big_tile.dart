import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import 'hear.dart';

/// Large navigation tile: pictogram on a tinted rounded square, one or two words.
class BigTile extends StatelessWidget {
  const BigTile({
    super.key,
    required this.icon,
    required this.label,
    required this.onTap,
    this.highlighted = false,
    this.badge,
    this.voiceKey,
  });

  /// Held, the tile reads this message aloud.
  final String? voiceKey;

  final Widget icon;
  final String label;
  final VoidCallback onTap;

  /// Something is happening here (e.g. the souk is open): tinted tile.
  final bool highlighted;
  final String? badge;

  @override
  Widget build(BuildContext context) {
    final tile = Pressable(
      onTap: onTap,
      child: Container(
        decoration: BoxDecoration(
          color: highlighted ? QatraColors.greenLight : QatraColors.card,
          borderRadius: BorderRadius.circular(QatraSizes.radius),
          boxShadow: QatraShadows.soft,
        ),
        padding: const EdgeInsets.all(12),
        // Scale down instead of overflowing on small phones or large system fonts.
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Badge(
                isLabelVisible: badge != null,
                offset: const Offset(6, -6),
                label: Text(badge ?? '', style: const TextStyle(fontSize: 14, fontWeight: QatraType.strong)),
                backgroundColor: QatraColors.error,
                child: Container(
                  width: 60,
                  height: 60,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: highlighted ? QatraColors.card : QatraColors.greenLight,
                    borderRadius: BorderRadius.circular(18),
                  ),
                  child: IconTheme(data: const IconThemeData(color: QatraColors.green, size: 40), child: icon),
                ),
              ),
              const SizedBox(height: 10),
              Text(label,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                      fontSize: QatraType.body - 1, height: 1.3, fontWeight: QatraType.strong, color: QatraColors.text)),
            ],
          ),
        ),
      ),
    );
    return voiceKey == null ? tile : Hear(voiceKey: voiceKey!, child: tile);
  }
}
