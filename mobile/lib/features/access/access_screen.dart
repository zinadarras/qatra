import 'dart:math' as math;

import 'package:flutter/cupertino.dart';
import 'package:flutter/gestures.dart' show kLongPressTimeout;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../shared/widgets/speaker_button.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import 'access_controller.dart';
import '../../shared/widgets/hear.dart';

/// Enter the workshop: 8-digit keypad, or scan the personal QR card.
class AccessScreen extends ConsumerWidget {
  const AccessScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(accessControllerProvider);
    final ctrl = ref.read(accessControllerProvider.notifier);
    final l = context.l10n;

    final error = state.errorVoiceKey;

    return QatraScaffold(
      voiceKey: VoiceKeys.access,
      showBack: false,
      // Fills the screen like a phone's own passcode page: welcome at the top,
      // keypad at the bottom under the thumb. Scrolls only on very short screens.
      body: CustomScrollView(slivers: [
        SliverFillRemaining(
          hasScrollBody: false,
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
                child: Column(children: [
                  const Spacer(),
                  const SoftCircle(size: 88, child: PictogramView(Pictogram.drop, size: 54, color: QatraColors.green)),
                  const SizedBox(height: 8),
                  Text(l.appTitle,
                      style: const TextStyle(
                          fontSize: 36, height: 1.2, fontWeight: FontWeight.w600, color: QatraColors.green)),
                  Text(l.enterCode,
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 19, color: QatraColors.textSecondary)),
                  const SizedBox(height: 22),
                  _CodeDots(filled: state.digits.length, error: error != null),
                  // Fixed-height status line: the keypad never jumps when a message comes or goes.
                  ConstrainedBox(
                    constraints: const BoxConstraints(minHeight: 72),
                    child: Center(
                      child: AnimatedSwitcher(
                        duration: QatraMotion.reduced(context) ? Duration.zero : QatraMotion.fast,
                        child: state.submitting
                            ? const CupertinoActivityIndicator(key: ValueKey('busy'), radius: 14)
                            : error != null
                                ? _ErrorLine(key: ValueKey(error), voiceKey: error)
                                : const SizedBox(key: ValueKey('idle')),
                      ),
                    ),
                  ),
                  const Spacer(),
                  _Keypad(
                    enabled: !state.submitting,
                    onDigit: ctrl.press,
                    onErase: ctrl.erase,
                    onScan: () async {
                      final code = await context.push<String>('/access/scan');
                      if (code != null) await ctrl.submit(code);
                    },
                  ),
                  const SizedBox(height: 8),
                  // Buyers have no code: their way in is the shop (order, pay on pickup, track).
                  Hear(
                    voiceKey: 'screen_shop',
                    child: TextButton.icon(
                      onPressed: () => context.push('/shop'),
                      icon: const Icon(Icons.storefront_rounded, size: 26),
                      label: Text(l.shop, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600)),
                      style: TextButton.styleFrom(minimumSize: const Size(44, 48), foregroundColor: QatraColors.green),
                    ),
                  ),
                ]),
              ),
            ),
          ),
        ),
      ]),
    );
  }
}

class _ErrorLine extends StatelessWidget {
  const _ErrorLine({super.key, required this.voiceKey});
  final String voiceKey;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Flexible(
          child: Text(messageForVoiceKey(context.l10n, voiceKey),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 19, color: QatraColors.error, fontWeight: FontWeight.w600)),
        ),
        const SizedBox(width: 8),
        SpeakerButton(voiceKey: voiceKey),
      ]);
}

/// The code typed so far as dots that fill in; a wrong code shakes them,
/// like a phone's own passcode screen.
class _CodeDots extends StatefulWidget {
  const _CodeDots({required this.filled, required this.error});
  final int filled;
  final bool error;

  @override
  State<_CodeDots> createState() => _CodeDotsState();
}

class _CodeDotsState extends State<_CodeDots> with SingleTickerProviderStateMixin {
  late final _shake = AnimationController(vsync: this, duration: const Duration(milliseconds: 480));

  @override
  void didUpdateWidget(_CodeDots old) {
    super.didUpdateWidget(old);
    if (widget.error && !old.error) {
      HapticFeedback.heavyImpact();
      if (!QatraMotion.reduced(context)) _shake.forward(from: 0);
    }
  }

  @override
  void dispose() {
    _shake.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final edge = widget.error ? QatraColors.error : QatraColors.green;
    return AnimatedBuilder(
      animation: _shake,
      builder: (_, child) {
        // A damped wobble: three swings, smaller each time.
        final t = _shake.value;
        final dx = math.sin(t * math.pi * 6) * 14 * (1 - t);
        return Transform.translate(offset: Offset(dx, 0), child: child);
      },
      child: Row(
        mainAxisAlignment: MainAxisAlignment.center,
        textDirection: TextDirection.ltr,
        children: List.generate(AccessState.codeLength, (i) {
          final on = i < widget.filled;
          // Every dot keeps a fixed slot; only its fill changes, so nothing shifts.
          return Padding(
            padding: EdgeInsets.only(left: i == 4 ? 14 : 5, right: 5),
            child: SizedBox.square(
              dimension: 20,
              child: Stack(fit: StackFit.expand, children: [
                DecoratedBox(
                  decoration: BoxDecoration(shape: BoxShape.circle, border: Border.all(color: edge, width: 2)),
                ),
                AnimatedScale(
                  scale: on ? 1 : 0,
                  duration: QatraMotion.fast,
                  curve: on ? Curves.easeOutBack : Curves.easeIn,
                  child: DecoratedBox(decoration: BoxDecoration(shape: BoxShape.circle, color: edge)),
                ),
              ]),
            ),
          );
        }),
      ),
    );
  }
}

class _Keypad extends StatelessWidget {
  const _Keypad({required this.enabled, required this.onDigit, required this.onErase, required this.onScan});
  final bool enabled;
  final ValueChanged<int> onDigit;
  final VoidCallback onErase;
  final VoidCallback onScan;

  @override
  Widget build(BuildContext context) {
    Widget digit(int d) => _Key(
          enabled: enabled,
          onPress: () => onDigit(d),
          child: Text('$d', style: const TextStyle(fontSize: 34, fontWeight: FontWeight.w500, height: 1.1)),
        );
    Widget row(List<Widget> keys) => Row(children: [
          for (final k in keys) Expanded(child: Padding(padding: const EdgeInsets.all(6), child: k)),
        ]);

    // Phone-style layout, always left-to-right.
    return Directionality(
      textDirection: TextDirection.ltr,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        row([digit(1), digit(2), digit(3)]),
        row([digit(4), digit(5), digit(6)]),
        row([digit(7), digit(8), digit(9)]),
        row([
          Hear.text('scanCard', child: _Key(
            enabled: enabled,
            onPress: onScan,
            filled: true,
            pressOnRelease: true, // opens another screen: only on a real tap
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              const Icon(Icons.qr_code_scanner_rounded, size: 32, color: Colors.white),
              Text(context.l10n.scanCard,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: Colors.white, fontSize: 14, height: 1.3)),
            ]),
          )),
          digit(0),
          _Key(
            enabled: enabled,
            onPress: onErase,
            quiet: true,
            label: MaterialLocalizations.of(context).deleteButtonTooltip,
            child: const Icon(Icons.backspace_outlined, size: 30, color: QatraColors.textSecondary),
          ),
        ]),
      ]),
    );
  }
}

/// One keypad key. It reacts the instant the finger lands, like a phone
/// keypad: no waiting for the finger to lift, no flicker, fast typing works.
class _Key extends StatefulWidget {
  const _Key({
    required this.child,
    required this.onPress,
    required this.enabled,
    this.filled = false,
    this.quiet = false,
    this.pressOnRelease = false,
    this.label,
  });
  final Widget child;
  final VoidCallback onPress;
  final bool enabled;
  final bool filled;
  final bool quiet;
  final bool pressOnRelease;
  final String? label;

  @override
  State<_Key> createState() => _KeyState();
}

class _KeyState extends State<_Key> {
  bool _down = false;
  DateTime _downAt = DateTime(0);

  void _fire() {
    HapticFeedback.selectionClick();
    widget.onPress();
  }

  @override
  Widget build(BuildContext context) {
    final bg = widget.filled
        ? (_down ? QatraColors.greenDeep : QatraColors.green)
        : widget.quiet
            ? (_down ? QatraColors.raised : Colors.transparent)
            : (_down ? QatraColors.raised : QatraColors.card);
    final reduced = QatraMotion.reduced(context);
    return Semantics(
      button: true,
      enabled: widget.enabled,
      label: widget.label,
      onTap: widget.enabled ? widget.onPress : null,
      child: Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: (_) {
          if (!widget.enabled) return;
          setState(() => _down = true);
          _downAt = DateTime.now();
          if (!widget.pressOnRelease) _fire();
        },
        onPointerUp: (_) {
          if (!_down) return;
          setState(() => _down = false);
          // A long hold is "read it to me" (see Hear), not a tap.
          final quick = DateTime.now().difference(_downAt) < kLongPressTimeout;
          if (widget.pressOnRelease && widget.enabled && quick) _fire();
        },
        onPointerCancel: (_) => setState(() => _down = false),
        child: AnimatedScale(
          scale: _down && !reduced ? 0.94 : 1,
          duration: _down ? const Duration(milliseconds: 70) : const Duration(milliseconds: 220),
          curve: Curves.easeOut,
          child: AnimatedContainer(
            duration: _down ? const Duration(milliseconds: 70) : const Duration(milliseconds: 220),
            constraints: const BoxConstraints(minHeight: 72),
            padding: const EdgeInsets.symmetric(vertical: 4),
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: bg,
              borderRadius: BorderRadius.circular(QatraSizes.radius),
              boxShadow: widget.quiet || _down
                  ? const []
                  : widget.filled
                      ? QatraShadows.lifted
                      : QatraShadows.soft,
            ),
            child: widget.child,
          ),
        ),
      ),
    );
  }
}
