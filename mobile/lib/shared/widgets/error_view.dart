import 'package:flutter/material.dart';

import '../../core/network/api_exception.dart';
import '../../l10n/l10n.dart';
import 'panels.dart';
import 'speaker_button.dart';
import '../../theme/app_theme.dart';
import '../../shared/widgets/hear.dart';

/// Error shown with a pictogram, a short phrase, the speaker and a retry button.
class ErrorView extends StatelessWidget {
  const ErrorView({super.key, required this.error, required this.onRetry});
  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final key = error is ApiException ? (error as ApiException).voiceKey : 'err_generic';
    final offline = key == 'err_no_connection';
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(32),
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          SoftCircle(
            size: 132,
            color: QatraColors.raised,
            child: Icon(offline ? Icons.wifi_off_rounded : Icons.cloud_off_rounded,
                size: 60, color: QatraColors.textSecondary),
          ),
          const SizedBox(height: 20),
          Text(messageForVoiceKey(context.l10n, key),
              textAlign: TextAlign.center, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600)),
          const SizedBox(height: 16),
          SpeakerButton(voiceKey: key),
          const SizedBox(height: 24),
          Hear.text('retry', child: FilledButton.icon(
            onPressed: onRetry,
            icon: const Icon(Icons.refresh_rounded, size: 32),
            label: Text(context.l10n.retry),
          )),
        ]),
      ),
    );
  }
}
