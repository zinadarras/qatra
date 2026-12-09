import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/product_type.dart';
import '../../services/session_controller.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import '../../shared/widgets/hear.dart';
import 'box_section.dart';
import 'cooling_alert_setting.dart';

class WorkshopScreen extends ConsumerWidget {
  const WorkshopScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final session = ref.watch(sessionControllerProvider);
    final me = session is SignedIn ? session.me : null;
    final w = me?.workshop;

    return QatraScaffold(
      voiceKey: VoiceKeys.workshop,
      title: l.workshop,
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
        children: staggered([
          PageHeader(
            visual: const SoftCircle(child: PictogramView(Pictogram.house, size: 56, color: QatraColors.green)),
            title: w?.name ?? '—',
            subtitle: w?.publicLocality == null
                ? null
                : Row(mainAxisSize: MainAxisSize.min, children: [
                    const Icon(Icons.place_rounded, size: 18, color: QatraColors.textMuted),
                    const SizedBox(width: 4),
                    Text(w!.publicLocality!),
                  ]),
          ),
          SectionHeader(l.products),
          GroupedPanel(children: [
            for (final p in ProductType.values)
              PanelRow(leading: ProductBadge(p, size: 44), title: Text(productName(context, p))),
          ]),
          SectionHeader(l.coolingWater),
          const CoolingAlertSetting(),
          const BoxSection(),
          const SizedBox(height: 32),
          // Signing out: a quiet red row, as in a phone's own settings.
          Hear.text('logout', child: Surface(
            padding: EdgeInsets.zero,
            onTap: () => ref.read(sessionControllerProvider.notifier).logout(),
            child: SizedBox(
              height: 60,
              child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                const Icon(Icons.logout_rounded, size: 24, color: QatraColors.error),
                const SizedBox(width: 10),
                Text(l.logout,
                    style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: QatraColors.error)),
              ]),
            ),
          )),
        ]),
      ),
    );
  }
}
