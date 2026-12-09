import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/product_segments.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import 'batches_providers.dart';
import 'widgets/batch_card.dart';

class BatchHistoryScreen extends ConsumerWidget {
  const BatchHistoryScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = ref.watch(batchHistoryProvider);
    final c = ref.read(batchHistoryProvider.notifier);
    final l = context.l10n;

    Widget body;
    if (!s.loadedOnce && s.loading) {
      body = const QatraLoading();
    } else if (s.error != null && s.items.isEmpty) {
      body = ErrorView(error: s.error!, onRetry: c.refresh);
    } else if (s.items.isEmpty) {
      body = EmptyState(
        pictogram: Pictogram.still,
        title: l.noBatches,
        hint: l.noBatchesHint,
        voiceKey: VoiceKeys.emptyBatches,
        action: FilledButton.icon(
          onPressed: () => context.push('/batches/new'),
          icon: const Icon(Icons.add_rounded, size: 32),
          label: Text(l.newBatch),
        ),
      );
    } else {
      body = NotificationListener<ScrollNotification>(
        onNotification: (n) {
          if (n.metrics.pixels > n.metrics.maxScrollExtent - 300) c.loadMore();
          return false;
        },
        child: RefreshIndicator(
          onRefresh: c.refresh,
          child: ListView.separated(
            padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
            itemCount: s.items.length + (s.hasMore ? 1 : 0),
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (context, i) {
              if (i >= s.items.length) {
                return const Padding(padding: EdgeInsets.all(16), child: Center(child: CupertinoActivityIndicator(radius: 14)));
              }
              final b = s.items[i];
              return Entrance(index: i, child: BatchCard(batch: b, onTap: () => context.push('/batches/${b.id}')));
            },
          ),
        ),
      );
    }

    return QatraScaffold(
      voiceKey: VoiceKeys.history,
      title: l.myBatches,
      body: Column(children: [
        ProductSegments(selected: s.filter, onSelect: c.setFilter, includeAll: true),
        Expanded(child: body),
      ]),
    );
  }
}
