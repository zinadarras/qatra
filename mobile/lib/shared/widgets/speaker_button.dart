import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/l10n.dart';
import '../../services/providers.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';

/// Speaker button present on every screen (via [QatraScaffold]).
/// Speaks [voiceKey] in the Tunisian voice; when that message has no audio
/// file it gives a visual cue instead of silently doing nothing.
/// Quiet at rest (a tinted circle); solid with rings spreading while it speaks.
class SpeakerButton extends ConsumerStatefulWidget {
  const SpeakerButton({super.key, required this.voiceKey, this.size = 44}) : voiceKeys = null;

  /// Reads several messages as one, e.g. a value followed by its explanation.
  const SpeakerButton.all(List<String> this.voiceKeys, {super.key, this.size = 44}) : voiceKey = '';

  final String voiceKey;
  final List<String>? voiceKeys;
  final double size;

  @override
  ConsumerState<SpeakerButton> createState() => _SpeakerButtonState();
}

class _SpeakerButtonState extends ConsumerState<SpeakerButton> with SingleTickerProviderStateMixin {
  late final _rings = AnimationController(vsync: this, duration: const Duration(milliseconds: 1300));
  bool _active = false;

  @override
  void dispose() {
    _rings.dispose();
    super.dispose();
  }

  Future<void> _speak() async {
    HapticFeedback.lightImpact();
    setState(() => _active = true);
    if (!QatraMotion.reduced(context)) _rings.repeat();
    final played = await ref.read(voiceServiceProvider).speakAll(widget.voiceKeys ?? [widget.voiceKey]);
    if (!mounted) return;
    if (!played) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(
          content: Row(children: [
            const Icon(Icons.volume_off_rounded, color: Colors.white),
            const SizedBox(width: 12),
            Text(context.l10n.voiceSoon),
          ]),
          duration: const Duration(seconds: 2),
        ));
    }
    await Future<void>.delayed(const Duration(milliseconds: 400));
    if (!mounted) return;
    _rings
      ..stop()
      ..reset();
    setState(() => _active = false);
  }

  // Sound waves point forward: mirrored in Arabic (HIG, Right to left › Interface icons).
  static const _speaker = IconData(0xf029a, fontFamily: 'MaterialIcons', matchTextDirection: true);

  @override
  Widget build(BuildContext context) {
    final size = widget.size < 44 ? 44.0 : widget.size; // never below the 44 pt target
    return Pressable(
      onTap: _speak,
      label: 'speaker',
      scale: 0.9,
      child: SizedBox.square(
        dimension: size,
        child: Stack(alignment: Alignment.center, clipBehavior: Clip.none, children: [
          // Rings spreading outward while the voice plays.
          AnimatedBuilder(
            animation: _rings,
            builder: (_, __) => !_active
                ? const SizedBox.shrink()
                : Stack(alignment: Alignment.center, clipBehavior: Clip.none, children: [
                    for (final offset in const [0.0, 0.5])
                      Builder(builder: (_) {
                        final t = (_rings.value + offset) % 1;
                        return Container(
                          width: size * (1 + 0.7 * t),
                          height: size * (1 + 0.7 * t),
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            border: Border.all(color: QatraColors.green.withOpacity(0.45 * (1 - t)), width: 2),
                          ),
                        );
                      }),
                  ]),
          ),
          AnimatedContainer(
            duration: QatraMotion.fast,
            curve: QatraMotion.ease,
            width: size,
            height: size,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: _active ? QatraColors.green : QatraColors.greenLight,
            ),
            child: Icon(_speaker, color: _active ? Colors.white : QatraColors.green, size: size * 0.5),
          ),
        ]),
      ),
    );
  }
}
