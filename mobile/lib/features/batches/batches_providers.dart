import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../models/batch.dart';
import '../../models/product_type.dart';
import '../../services/providers.dart';
import '../dashboard/dashboard_providers.dart';

/// One batch with its measurements.
final batchDetailProvider = FutureProvider.autoDispose.family<Batch, String>(
  (ref, id) => ref.watch(batchesRepositoryProvider).get(id),
);

/// Write actions on existing batches; refreshes every view that shows them.
class BatchActions {
  BatchActions(this._ref);
  final Ref _ref;

  Future<Batch> addWeight(String batchId, {required String kind, required int grams}) async {
    final b = await _ref.read(batchesRepositoryProvider).addWeight(batchId, kind: kind, grams: grams);
    _ref
      ..invalidate(batchDetailProvider(batchId))
      ..invalidate(dashboardProvider)
      ..invalidate(batchHistoryProvider);
    return b;
  }
}

final batchActionsProvider = Provider((ref) => BatchActions(ref));

// ---------------------------------------------------------------- history

class BatchHistoryState {
  const BatchHistoryState({
    this.items = const [],
    this.nextCursor,
    this.loading = false,
    this.loadedOnce = false,
    this.error,
    this.filter,
  });

  final List<Batch> items;
  final String? nextCursor;
  final bool loading;
  final bool loadedOnce;
  final ApiException? error;
  final ProductType? filter;

  bool get hasMore => nextCursor != null;
}

class BatchHistoryController extends AutoDisposeNotifier<BatchHistoryState> {
  bool _disposed = false;
  int _generation = 0; // ignore responses to requests superseded by a newer one

  @override
  BatchHistoryState build() {
    _disposed = false;
    ref.onDispose(() => _disposed = true);
    Future.microtask(() {
      if (!_disposed) _load(reset: true);
    });
    return const BatchHistoryState(loading: true);
  }

  Future<void> setFilter(ProductType? p) async {
    state = BatchHistoryState(filter: p, loading: true);
    await _load(reset: true);
  }

  Future<void> refresh() => _load(reset: true);

  Future<void> loadMore() async {
    if (state.loading || !state.hasMore) return;
    await _load(reset: false);
  }

  Future<void> _load({required bool reset}) async {
    final generation = ++_generation;
    final filter = state.filter;
    final repo = ref.read(batchesRepositoryProvider);
    state = BatchHistoryState(
      items: reset ? const [] : state.items,
      nextCursor: state.nextCursor,
      loading: true,
      loadedOnce: state.loadedOnce,
      filter: filter,
    );
    try {
      final page = await repo.list(cursor: reset ? null : state.nextCursor, productType: filter);
      if (_disposed || generation != _generation) return;
      state = BatchHistoryState(
        items: [...(reset ? const <Batch>[] : state.items), ...page.items],
        nextCursor: page.nextCursor,
        loadedOnce: true,
        filter: filter,
      );
    } on ApiException catch (e) {
      if (_disposed || generation != _generation) return;
      state = BatchHistoryState(
          items: state.items, nextCursor: state.nextCursor, loadedOnce: true, filter: filter, error: e);
    }
  }
}

final batchHistoryProvider =
    AutoDisposeNotifierProvider<BatchHistoryController, BatchHistoryState>(BatchHistoryController.new);
