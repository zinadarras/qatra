import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../../theme/pictograms.dart';
import '../../theme/motion.dart';
import 'panels.dart';
import 'speaker_button.dart';

/// Large, calm empty state: a drawn pictogram, a few words, optional action.
class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.pictogram,
    required this.title,
    required this.voiceKey,
    this.hint,
    this.action,
  });

  final Pictogram pictogram;
  final String title;
  final String voiceKey;
  final String? hint;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Entrance(
              child: SoftCircle(
                size: 132,
                color: QatraColors.raised,
                child: PictogramView(pictogram, size: 76, color: QatraColors.textSecondary),
              ),
            ),
            const SizedBox(height: 20),
            Text(title, textAlign: TextAlign.center, style: QatraType.headlineStyle),
            if (hint != null) ...[
              const SizedBox(height: 8),
              Text(hint!,
                  textAlign: TextAlign.center, style: QatraType.captionStyle.copyWith(fontSize: QatraType.body)),
            ],
            const SizedBox(height: 20),
            SpeakerButton(voiceKey: voiceKey),
            if (action != null) ...[const SizedBox(height: 24), action!],
          ],
        ),
      ),
    );
  }
}
