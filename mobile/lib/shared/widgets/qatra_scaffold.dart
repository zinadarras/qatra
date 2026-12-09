import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import 'language_button.dart';
import 'speaker_button.dart';

/// Every producer screen uses this scaffold, so every screen has a speaker
/// button and the language switch. [voiceKey] is required on purpose.
class QatraScaffold extends StatelessWidget {
  const QatraScaffold({
    super.key,
    required this.voiceKey,
    required this.body,
    this.title,
    this.showBack = true,
    this.bottom,
  });

  final String voiceKey;
  final Widget body;
  final String? title;
  final bool showBack;
  final Widget? bottom;

  @override
  Widget build(BuildContext context) {
    final canPop = showBack && Navigator.of(context).canPop();
    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        leadingWidth: 64,
        leading: canPop
            ? IconButton(
                iconSize: 26,
                color: QatraColors.green,
                tooltip: MaterialLocalizations.of(context).backButtonTooltip,
                // iOS chevron; points the reading direction's way back.
                icon: const Icon(Icons.arrow_back_ios_new_rounded),
                onPressed: () => Navigator.of(context).maybePop(),
              )
            : null,
        title: title == null ? null : Text(title!),
        actions: [
          const LanguageButton(size: 44),
          const SizedBox(width: 4),
          Padding(
            padding: const EdgeInsetsDirectional.only(end: 12),
            child: SpeakerButton(voiceKey: voiceKey, size: 44),
          ),
        ],
      ),
      // Loading, error and content cross-fade instead of popping in.
      body: SafeArea(
        child: AnimatedSwitcher(
          duration: QatraMotion.reduced(context) ? Duration.zero : QatraMotion.normal,
          switchInCurve: QatraMotion.ease,
          switchOutCurve: Curves.easeIn,
          transitionBuilder: (child, a) => FadeTransition(
            opacity: a,
            child: SlideTransition(
              position: Tween(begin: const Offset(0, 0.015), end: Offset.zero).animate(a),
              child: child,
            ),
          ),
          child: KeyedSubtree(key: ValueKey(body.runtimeType), child: body),
        ),
      ),
      bottomNavigationBar: bottom == null ? null : SafeArea(child: bottom!),
    );
  }
}
