import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/core/network/api_exception.dart';
import 'package:qatra/features/batches/new_batch_controller.dart';
import 'package:qatra/models/product_type.dart';
import 'package:qatra/services/providers.dart';

import '../support/fakes.dart';

void main() {
  late FakeBatchesRepository repo;
  late ProviderContainer c;
  late ProviderSubscription<NewBatchState> sub;

  setUp(() {
    repo = FakeBatchesRepository();
    c = ProviderContainer(overrides: [
      batchesRepositoryProvider.overrideWithValue(repo),
      dashboardRepositoryProvider.overrideWithValue(FakeDashboardRepository()),
      alertsRepositoryProvider.overrideWithValue(FakeAlertsRepository()),
      devicesRepositoryProvider.overrideWithValue(FakeDevicesRepository()),
    ]);
    sub = c.listen(newBatchControllerProvider, (_, __) {}); // keep the autoDispose provider alive
  });
  tearDown(() => c.dispose());

  NewBatchController ctrl() => c.read(newBatchControllerProvider.notifier);
  NewBatchState state() => sub.read();

  test('walks product → date → flowers → water → confirm → saved', () async {
    ctrl().chooseProduct(ProductType.zhar);
    expect(state().step, NewBatchStep.date);
    ctrl().next();
    expect(state().step, NewBatchStep.flowers);

    ctrl().next(); // 0 kg: cannot continue
    expect(state().step, NewBatchStep.flowers);
    ctrl().setFlowers(10000);
    ctrl().next();
    ctrl().setWater(11260);
    ctrl().next();
    expect(state().step, NewBatchStep.confirm);

    await ctrl().submit();
    expect(state().step, NewBatchStep.saved);
    expect(state().saved!.ratio, 1.126); // shown as returned by the server
    expect(repo.created.single.flowersGrams, 10000);
    expect(repo.created.single.floralWaterGrams, 11260);
  });

  test('the date never goes into the future', () {
    final today = state().date;
    ctrl().shiftDate(1);
    expect(state().date, today);
    ctrl().shiftDate(-3);
    expect(today.difference(state().date).inDays, 3);
  });

  test('picking a day keeps the calendar date and refuses the future', () {
    final today = state().date;
    ctrl().chooseDate(today.add(const Duration(days: 2)));
    expect(state().date, today);
    ctrl().chooseDate(DateTime(today.year, today.month, today.day - 20, 15, 30));
    expect(state().date, DateTime(today.year, today.month, today.day - 20));
  });

  test('"weigh later" saves an open batch without floral water', () async {
    ctrl()
      ..chooseProduct(ProductType.ward)
      ..next()
      ..setFlowers(4000)
      ..next()
      ..weighWaterLater();
    expect(state().step, NewBatchStep.confirm);
    await ctrl().submit();
    expect(repo.created.single.floralWaterGrams, isNull);
    expect(repo.created.single.toJson().containsKey('floral_water_kg'), isFalse);
  });

  test('a failed save keeps the same client_ref so a retry cannot duplicate', () async {
    ctrl()
      ..chooseProduct(ProductType.atarchia)
      ..next()
      ..setFlowers(3000)
      ..next()
      ..setWater(2000)
      ..next();
    repo.failNextCreate = const ApiException.network();
    await ctrl().submit();
    expect(state().step, NewBatchStep.confirm);
    expect(state().errorVoiceKey, 'err_no_connection');

    await ctrl().submit();
    expect(state().step, NewBatchStep.saved);
    expect(repo.created, hasLength(2));
    expect(repo.created[0].clientRef, repo.created[1].clientRef);
  });

  test('back goes one step back, and leaves from the first step', () {
    ctrl().chooseProduct(ProductType.zhar);
    expect(ctrl().back(), isTrue);
    expect(state().step, NewBatchStep.product);
    expect(ctrl().back(), isFalse);
  });
}
