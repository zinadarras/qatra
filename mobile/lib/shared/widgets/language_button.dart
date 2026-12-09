import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../l10n/l10n.dart';
import '../../services/locale_controller.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';

/// Language switch shown on every screen (via [QatraScaffold]).
/// Opens three large choices, each written in its own language.
class LanguageButton extends ConsumerWidget {
  const LanguageButton({super.key, this.size = 52});
  final double size;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Pressable(
      label: context.l10n.language,
      scale: 0.9,
      onTap: () => _choose(context, ref),
      child: SizedBox.square(
        dimension: size < 44 ? 44 : size,
        child: const Icon(Icons.translate_rounded, color: QatraColors.textSecondary, size: 24),
      ),
    );
  }

  Future<void> _choose(BuildContext context, WidgetRef ref) async {
    final current = ref.read(localeControllerProvider);
    final picked = await showModalBottomSheet<AppLanguage>(
      context: context,
      showDragHandle: true,
      builder: (sheetContext) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.translate_rounded, size: 48, color: QatraColors.green),
            const SizedBox(height: 12),
            for (final lang in AppLanguage.values) ...[
              _LanguageChoice(
                language: lang,
                selected: lang == current,
                onTap: () => Navigator.of(sheetContext).pop(lang),
              ),
              const SizedBox(height: 10),
            ],
          ]),
        ),
      ),
    );
    if (picked != null && picked != current) {
      await ref.read(localeControllerProvider.notifier).choose(picked);
    }
  }
}

class _LanguageChoice extends StatelessWidget {
  const _LanguageChoice({required this.language, required this.selected, required this.onTap});
  final AppLanguage language;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final rtl = language == AppLanguage.arabic;
    return Pressable(
      onTap: onTap,
      child: AnimatedContainer(
          duration: QatraMotion.fast,
          height: 72,
          padding: const EdgeInsets.symmetric(horizontal: 20),
          decoration: BoxDecoration(
            color: selected ? QatraColors.greenLight : QatraColors.page,
            borderRadius: BorderRadius.circular(QatraSizes.radius),
          ),
          child: Row(children: [
            Expanded(
              child: Text(
                language.nativeName,
                textDirection: rtl ? TextDirection.rtl : TextDirection.ltr,
                style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600),
              ),
            ),
            if (selected) const Icon(Icons.check_circle_rounded, color: QatraColors.green, size: 32),
          ]),
      ),
    );
  }
}
