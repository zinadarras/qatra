import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/stock.dart';
import '../../services/providers.dart';
import '../../shared/widgets/big_number.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import '../../core/voice/spoken.dart';
import '../../shared/widgets/hear.dart';

final stockProvider = FutureProvider.autoDispose<StockOverview>(
  (ref) => ref.watch(dashboardRepositoryProvider).stock(),
);

/// Stock foundation (Phase 1): read-only. Bottles will be generated from
/// batches in a later phase; until then this shows the empty state.
class StockScreen extends ConsumerWidget {
  const StockScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(stockProvider);
    final l = context.l10n;
    return QatraScaffold(
      voiceKey: VoiceKeys.stock,
      title: l.stock,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(stockProvider)),
        data: (s) => s.isEmpty
            ? EmptyState(
                pictogram: Pictogram.bottle, title: l.noBottles, hint: l.noBottlesHint, voiceKey: VoiceKeys.emptyBottles)
            : ListView(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
                children: staggered([
                  HeroFigure(
                    label: l.bottlesInStock,
                    value: s.bottlesInStock.toDouble(),
                    format: (v) => '${v.round()}',
                    spoken: Spoken.bottles(s.bottlesInStock),
                    leading: const PictogramView(Pictogram.bottle, size: 40, color: Colors.white),
                  ),
                  const SizedBox(height: 16),
                  GroupedPanel(children: [
                    for (final p in s.byProduct.where((p) => p.bottlesInStock > 0))
                      PanelRow(
                        leading: ProductBadge(p.productType, size: 44),
                        title: Text(productName(context, p.productType)),
                        trailing: Hear.value(Spoken.bottles(p.bottlesInStock),
                            child: BigNumber(value: '${p.bottlesInStock}', size: 26)),
                      ),
                  ]),
                  if (s.bottles.isNotEmpty) ...[
                    SectionHeader(l.bottlesInStock),
                    GroupedPanel(indent: 54, children: [
                      for (final b in s.bottles)
                        PanelRow(
                          leading: ProductBadge(b.productType, size: 40),
                          title: Text(b.bottleCode, textDirection: TextDirection.ltr),
                          subtitle: Text('${b.volumeMl} ml · ${b.batchCode}', textDirection: TextDirection.ltr),
                          onTap: () => context.push('/batches/${b.batchId}'), // bottle → its batch
                        ),
                    ]),
                  ],
                ]),
              ),
      ),
    );
  }
}
