import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../services/providers.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';

/// Press and hold anything wrapped in [Hear] to hear it read aloud: a button,
/// a choice, a status, a number. A short tap still does what the control does.
///
/// The message plays when the finger lifts: iPhones only allow sound that
/// starts inside a touch, and the lift is one. While held, a small speaker
/// appears on the control, so she knows to let go.
class Hear extends ConsumerStatefulWidget {
  Hear({super.key, required String voiceKey, required this.child})
      : voiceKeys = [voiceKey],
        onTapToo = false;

  /// Reads the text of the app with this name (`say_<text key>` in the voice script).
  Hear.text(String textKey, {super.key, required this.child})
      : voiceKeys = ['say_$textKey'],
        onTapToo = false;

  /// Reads several messages as one (e.g. «اليوم» then the date); hold only.
  const Hear.all(this.voiceKeys, {super.key, required this.child}) : onTapToo = false;

  /// Reads a value made of pieces (see Spoken), e.g. a weight or a price.
  /// A value does nothing else when tapped, so a plain tap reads it too.
  const Hear.value(this.voiceKeys, {super.key, required this.child}) : onTapToo = true;

  final List<String> voiceKeys;
  final bool onTapToo;
  final Widget child;

  @override
  ConsumerState<Hear> createState() => _HearState();
}

class _HearState extends ConsumerState<Hear> {
  bool _held = false;

  void _hold() {
    HapticFeedback.mediumImpact();
    setState(() => _held = true);
  }

  void _release() {
    if (!_held) return;
    setState(() => _held = false);
    _say();
  }

  void _say() => ref.read(voiceServiceProvider).speakAll(widget.voiceKeys);

  @override
  Widget build(BuildContext context) {
    if (widget.voiceKeys.isEmpty) return widget.child;
    return GestureDetector(
      behavior: widget.onTapToo ? HitTestBehavior.opaque : null,
      onTap: widget.onTapToo
          ? () {
              HapticFeedback.selectionClick();
              _say();
            }
          : null,
      onLongPressStart: (_) => _hold(),
      onLongPressEnd: (_) => _release(),
      onLongPressCancel: () => setState(() => _held = false),
      child: Stack(clipBehavior: Clip.none, fit: StackFit.passthrough, children: [
        widget.child,
        PositionedDirectional(
          top: -8,
          end: -6,
          child: IgnorePointer(
            child: AnimatedScale(
              scale: _held ? 1 : 0,
              duration: QatraMotion.reduced(context) ? Duration.zero : QatraMotion.fast,
              curve: Curves.easeOutBack,
              child: Container(
                width: 32,
                height: 32,
                decoration: const BoxDecoration(
                    color: QatraColors.green, shape: BoxShape.circle, boxShadow: QatraShadows.lifted),
                child: const Icon(Icons.volume_up_rounded, size: 18, color: Colors.white),
              ),
            ),
          ),
        ),
      ]),
    );
  }
}
