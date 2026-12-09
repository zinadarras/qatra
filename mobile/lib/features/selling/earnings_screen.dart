import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import 'selling_providers.dart';
import '../../core/voice/spoken.dart';
import '../../shared/widgets/hear.dart';

/// فلوسي: totals calculated by the backend from her recorded sales.
class EarningsScreen extends ConsumerWidget {
  const EarningsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final async = ref.watch(earningsProvider);
    return QatraScaffold(
      voiceKey: VoiceKeys.earnings,
      title: l.earnings,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(earningsProvider)),
        data: (e) => e.bottlesSold == 0
            ? EmptyState(pictogram: Pictogram.coins, title: l.noEarnings, voiceKey: VoiceKeys.emptyEarnings)
            : ListView(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
                children: staggered([
                  HeroFigure(
                    label: l.thisMonth,
                    value: e.monthTnd,
                    format: formatTnd,
                    unit: l.tnd,
                    spoken: Spoken.dinars(e.monthTnd),
                    leading: const PictogramView(Pictogram.coins, size: 40, color: Colors.white),
                  ),
                  const SizedBox(height: 12),
                  Surface(
                    padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
                    child: Row(children: [
                      Expanded(child: Text(l.total, style: const TextStyle(fontSize: 17, color: QatraColors.textSecondary))),
                      Hear.value(Spoken.dinars(e.totalTnd),
                          child: CountUp(
                            value: e.totalTnd,
                            format: formatTnd,
                            style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w600),
                          )),
                      const SizedBox(width: 6),
                      Text(l.tnd, style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary)),
                    ]),
                  ),
                  if (e.byProduct.isNotEmpty) ...[
                    SectionHeader(l.products),
                    GroupedPanel(children: [
                      for (final p in e.byProduct)
                        PanelRow(
                          leading: ProductBadge(p.productType, size: 44),
                          title: Text(productName(context, p.productType)),
                          subtitle: Row(children: [
                            const PictogramView(Pictogram.bottle, size: 18, color: QatraColors.textMuted),
                            const SizedBox(width: 4),
                            Hear.value(Spoken.bottles(p.bottles), child: Text('${p.bottles}')),
                          ]),
                          trailing: Hear.value(Spoken.dinars(p.totalTnd),
                              child: Text('${formatTnd(p.totalTnd)} ${l.tnd}',
                                  textDirection: TextDirection.ltr,
                                  style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w600))),
                        ),
                    ]),
                  ],
                ]),
              ),
      ),
    );
  }
}
