import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../shared/widgets/qatra_scaffold.dart';

/// Reads the personal QR card (`qatra://access?c=XXXXXXXX`) and returns the code.
class QrScanScreen extends StatefulWidget {
  const QrScanScreen({super.key});

  @override
  State<QrScanScreen> createState() => _QrScanScreenState();
}

class _QrScanScreenState extends State<QrScanScreen> {
  bool _done = false;

  void _onDetect(BarcodeCapture capture) {
    if (_done) return;
    for (final b in capture.barcodes) {
      final code = b.rawValue == null ? null : accessCodeFromQr(b.rawValue!);
      if (code != null) {
        _done = true;
        context.pop(code);
        return;
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return QatraScaffold(
      voiceKey: VoiceKeys.scan,
      body: Column(children: [
        Expanded(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(24),
              child: MobileScanner(onDetect: _onDetect),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 24),
          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.badge_outlined, size: 40),
            const SizedBox(width: 12),
            Text(context.l10n.scanHint, style: const TextStyle(fontSize: 20)),
          ]),
        ),
      ]),
    );
  }
}
