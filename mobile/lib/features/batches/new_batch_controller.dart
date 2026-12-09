import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/util/uuid.dart';
import '../../models/batch.dart';
import '../../models/product_type.dart';
import '../../services/providers.dart';
import '../dashboard/dashboard_providers.dart';
import 'batches_providers.dart';

enum NewBatchStep { product, date, flowers, water, confirm, saved }

class NewBatchState {
  const NewBatchState({
    required this.clientRef,
    required this.date,
    this.step = NewBatchStep.product,
    this.product,
    this.flowersGrams = 0,
    this.waterGrams = 0,
    this.waterLater = false,
    this.submitting = false,
    this.errorVoiceKey,
    this.saved,
  });

  /// Idempotency key: retrying "save" after a network drop never creates two batches.
  final String clientRef;
  final DateTime date;
  final NewBatchStep step;
  final ProductType? product;
  final int flowersGrams;
  final int waterGrams;
  final bool waterLater;
  final bool submitting;
  final String? errorVoiceKey;
  final Batch? saved;

  bool get isToday => isoDate(date) == isoDate(DateTime.now());

  bool get canContinue => switch (step) {
        NewBatchStep.product => product != null,
        NewBatchStep.date => true,
        NewBatchStep.flowers => flowersGrams > 0,
        NewBatchStep.water => waterGrams > 0,
        _ => false,
      };

  NewBatchState copyWith({
    NewBatchStep? step,
    ProductType? product,
    DateTime? date,
    int? flowersGrams,
    int? waterGrams,
    bool? waterLater,
    bool? submitting,
    String? errorVoiceKey,
    bool clearError = false,
    Batch? saved,
  }) =>
      NewBatchState(
        clientRef: clientRef,
        step: step ?? this.step,
        product: product ?? this.product,
        date: date ?? this.date,
        flowersGrams: flowersGrams ?? this.flowersGrams,
        waterGrams: waterGrams ?? this.waterGrams,
        waterLater: waterLater ?? this.waterLater,
        submitting: submitting ?? this.submitting,
        errorVoiceKey: clearError ? null : (errorVoiceKey ?? this.errorVoiceKey),
        saved: saved ?? this.saved,
      );
}

/// The new-distillation flow, one question per screen. Collects inputs only;
/// validation of record and the ratio are done by the backend.
class NewBatchController extends AutoDisposeNotifier<NewBatchState> {
  @override
  NewBatchState build() {
    final now = DateTime.now();
    return NewBatchState(clientRef: uuidV4(), date: DateTime(now.year, now.month, now.day));
  }

  void chooseProduct(ProductType p) => state = state.copyWith(product: p, step: NewBatchStep.date);

  /// Move the date by [days]; never into the future.
  void shiftDate(int days) {
    final next = state.date.add(Duration(days: days));
    final now = DateTime.now();
    if (next.isAfter(DateTime(now.year, now.month, now.day))) return;
    state = state.copyWith(date: next);
  }

  /// Pick a day directly; never into the future.
  void chooseDate(DateTime day) {
    final d = DateTime(day.year, day.month, day.day);
    final now = DateTime.now();
    if (d.isAfter(DateTime(now.year, now.month, now.day))) return;
    state = state.copyWith(date: d);
  }

  void setFlowers(int grams) => state = state.copyWith(flowersGrams: grams, clearError: true);
  void setWater(int grams) => state = state.copyWith(waterGrams: grams, waterLater: false, clearError: true);

  void next() {
    if (!state.canContinue) return;
    const order = NewBatchStep.values;
    state = state.copyWith(step: order[state.step.index + 1], clearError: true);
  }

  void weighWaterLater() => state = state.copyWith(waterLater: true, step: NewBatchStep.confirm, clearError: true);

  /// Returns false when there is no earlier step (leave the flow).
  bool back() {
    if (state.step == NewBatchStep.product || state.step == NewBatchStep.saved) return false;
    state = state.copyWith(step: NewBatchStep.values[state.step.index - 1], clearError: true);
    return true;
  }

  Future<void> submit() async {
    if (state.submitting || state.product == null) return;
    state = state.copyWith(submitting: true, clearError: true);
    try {
      final batch = await ref.read(batchesRepositoryProvider).create(NewBatchDraft(
            clientRef: state.clientRef,
            productType: state.product!,
            distilledOn: isoDate(state.date),
            flowersGrams: state.flowersGrams,
            floralWaterGrams: state.waterLater ? null : state.waterGrams,
          ));
      ref
        ..invalidate(dashboardProvider)
        ..invalidate(batchHistoryProvider);
      state = state.copyWith(submitting: false, saved: batch, step: NewBatchStep.saved);
    } on ApiException catch (e) {
      state = state.copyWith(submitting: false, errorVoiceKey: e.voiceKey);
    }
  }
}

final newBatchControllerProvider =
    AutoDisposeNotifierProvider<NewBatchController, NewBatchState>(NewBatchController.new);
