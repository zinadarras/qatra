// Runs the app's real ApiClient + repositories against a running backend.
//   flutter test test/e2e --dart-define=QATRA_E2E=true
// Needs the dev database seeded (`npm run db:seed` in backend/).
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/core/network/api_client.dart';
import 'package:qatra/core/network/api_exception.dart';
import 'package:qatra/core/util/format.dart';
import 'package:qatra/core/util/uuid.dart';
import 'package:qatra/models/batch.dart';
import 'package:qatra/models/product_type.dart';
import 'package:qatra/repositories/access_repository.dart';
import 'package:qatra/repositories/batches_repository.dart';
import 'package:qatra/repositories/dashboard_repository.dart';

const enabled = bool.fromEnvironment('QATRA_E2E');

void main() {
  String? token;
  final api = ApiClient(tokenProvider: () => token, onUnauthenticated: () {});
  final access = AccessRepository(api);
  final batches = BatchesRepository(api);
  final dashboard = DashboardRepository(api);

  test('wrong code is refused with a voice key', () async {
    await expectLater(
      access.enter('99999999'),
      throwsA(isA<ApiException>().having((e) => e.voiceKey, 'voiceKey', 'err_wrong_code')),
    );
  }, skip: !enabled);

  test('enter → create batch → ratio from server → history → detail → dashboard', () async {
    final r = await access.enter('87654321'); // Mounira (dev seed)
    token = r.sessionToken;
    expect(r.me.workshop?.name, 'Dar Mounira');

    final before = await dashboard.dashboard();
    final draft = NewBatchDraft(
      clientRef: uuidV4(),
      productType: ProductType.atarchia,
      distilledOn: isoDate(DateTime.now()),
      flowersGrams: 3000,
      floralWaterGrams: 2000,
    );
    final created = await batches.create(draft);
    expect(created.ratio, 0.6667); // computed by the backend
    expect(created.status, BatchStatus.complete);

    final retried = await batches.create(draft); // same client_ref
    expect(retried.id, created.id);

    final page = await batches.list(productType: ProductType.atarchia);
    expect(page.items.map((b) => b.id), contains(created.id));

    final detail = await batches.get(created.id);
    expect(detail.measurements.where((m) => m.isCurrent), hasLength(2));

    final fixed = await batches.addWeight(created.id, kind: 'flower_weight', grams: 2500);
    expect(fixed.ratio, 0.8);

    final after = await dashboard.dashboard();
    expect(after.totalBatches, before.totalBatches + 1);
    expect((await dashboard.stock()).isEmpty, isTrue);

    await access.logout();
    await expectLater(access.me(), throwsA(isA<ApiException>().having((e) => e.status, 'status', 401)));
  }, skip: !enabled);
}
