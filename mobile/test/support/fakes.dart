import 'package:qatra/core/storage/preferences_store.dart';
import 'package:qatra/core/network/api_exception.dart';
import 'package:qatra/core/storage/session_storage.dart';
import 'package:qatra/models/batch.dart';
import 'package:qatra/models/dashboard.dart';
import 'package:qatra/models/product_type.dart';
import 'package:qatra/models/selling.dart';
import 'package:qatra/models/stock.dart';
import 'package:qatra/models/workshop.dart';
import 'package:qatra/models/alert.dart';
import 'package:qatra/models/box.dart';
import 'package:qatra/models/orchard.dart';
import 'package:qatra/repositories/access_repository.dart';
import 'package:qatra/repositories/alerts_repository.dart';
import 'package:qatra/repositories/devices_repository.dart';
import 'package:qatra/repositories/orchard_repository.dart';
import 'package:qatra/repositories/batches_repository.dart';
import 'package:qatra/repositories/dashboard_repository.dart';
import 'package:qatra/repositories/selling_repository.dart';

const fatma = Me(
  producerId: 'p-a',
  displayName: 'Fatma',
  workshops: [Workshop(id: 'w-a', name: 'Dar Fatma', publicLocality: 'Dar Chaabane')],
);

class MemorySessionStorage implements SessionStorage {
  String? token;
  @override
  Future<String?> read() async => token;
  @override
  Future<void> write(String t) async => token = t;
  @override
  Future<void> clear() async => token = null;
}

class FakeAccessRepository implements AccessRepository {
  final codes = <String>[];
  String validCode = '12345678';

  @override
  Future<AccessResult> enter(String code) async {
    codes.add(code);
    if (code != validCode) {
      throw const ApiException(status: 401, code: 'ACCESS_DENIED', voiceKey: 'err_wrong_code');
    }
    return const AccessResult(sessionToken: 'tok', me: fatma);
  }

  @override
  Future<Me> me() async => fatma;

  @override
  Future<void> logout() async {}
}

class FakeBatchesRepository implements BatchesRepository {
  final created = <NewBatchDraft>[];
  ApiException? failNextCreate;

  @override
  Future<Batch> create(NewBatchDraft draft) async {
    created.add(draft);
    final fail = failNextCreate;
    if (fail != null) {
      failNextCreate = null;
      throw fail;
    }
    return Batch(
      id: 'b-${created.length}',
      batchCode: '260410-ABCD',
      productType: draft.productType,
      distilledOn: draft.distilledOn,
      status: draft.floralWaterGrams == null ? BatchStatus.open : BatchStatus.complete,
      origin: BatchOrigin.manual,
      flowersKg: draft.flowersGrams / 1000,
      floralWaterKg: draft.floralWaterGrams == null ? null : draft.floralWaterGrams! / 1000,
      ratio: draft.floralWaterGrams == null ? null : 1.126, // "server" value
    );
  }

  @override
  Future<BatchPage> list({String? cursor, ProductType? productType, int limit = 20}) async =>
      const BatchPage(items: []);

  @override
  Future<Batch> get(String id) async => throw UnimplementedError();

  @override
  Future<Batch> addWeight(String batchId, {required String kind, required int grams}) async =>
      throw UnimplementedError();
}

class FakeDashboardRepository implements DashboardRepository {
  @override
  Future<Dashboard> dashboard() async => Dashboard(
        workshop: fatma.workshops.first,
        recentBatches: const [],
        totalBatches: 0,
        totalFlowersKg: 0,
        totalFloralWaterKg: 0,
        byProduct: [for (final p in ProductType.values) ProductStats(productType: p, batches: 0, floralWaterKg: 0)],
        bottlesInStock: 0,
      );

  @override
  Future<StockOverview> stock() async => const StockOverview(bottlesInStock: 0, byProduct: [], bottles: []);
}

class MemoryPreferencesStore implements PreferencesStore {
  MemoryPreferencesStore([this.locale]);
  String? locale;
  @override
  Future<String?> readLocale() async => locale;
  @override
  Future<void> writeLocale(String languageCode) async => locale = languageCode;
}

class FakeSellingRepository implements SellingRepository {
  final calls = <String>[];
  SoukOverview soukOverview = const SoukOverview(available: [], history: []);
  final closed = <List<SoukCloseLine>>[];
  final preorders = <Map<String, Object?>>[];
  PublicBottle publicPage = const PublicBottle(
    bottleCode: 'QT-3T36WY',
    productType: ProductType.atarchia,
    volumeMl: 1000,
    distilledOn: '2026-04-10',
    ratio: 1.126,
    measuredByBox: true,
    locality: 'Dar Chaabane',
    canPreorder: true,
  );

  @override
  Future<Batch> decide(String batchId, SaleDecision d) async {
    calls.add('decide $batchId ${d.name}');
    throw UnimplementedError();
  }

  @override
  Future<void> bottle(String batchId, {required int count, required int volumeMl}) async =>
      calls.add('bottle $batchId $count x $volumeMl');

  @override
  Future<BatchBottles> bottles(String batchId) async => const BatchBottles(bottles: [], availableMl: 10200);

  @override
  Future<SoukOverview> souk() async => soukOverview;

  @override
  Future<void> openSouk(String marketName) async => calls.add('open $marketName');

  @override
  Future<void> take(String dayId, List<({ProductType product, int volumeMl, int count})> lines) async =>
      calls.add('take ${lines.map((l) => '${l.product.code}:${l.count}').join(',')}');

  @override
  Future<SoukCloseResult> closeSouk(String dayId, List<SoukCloseLine> lines) async {
    closed.add(lines);
    soukOverview = const SoukOverview(available: [], history: []);
    return const SoukCloseResult(sold: 2, returned: 1, totalTnd: 2);
  }

  @override
  Future<Earnings> earnings() async => const Earnings(monthTnd: 0, totalTnd: 0, bottlesSold: 0, byProduct: []);

  @override
  Future<List<Order>> orders() async => const [];

  @override
  Future<Order> setOrderStatus(String id, OrderStatus s) async => throw UnimplementedError();

  @override
  Future<PublicBottle> publicBottle(String token) async {
    if (token != 'good-token') throw const ApiException(status: 404, code: 'NOT_FOUND', voiceKey: 'err_not_found');
    return publicPage;
  }

  @override
  Future<void> preorder(String token, {required int quantity, required String name, required String phone, String? pickup}) async =>
      preorders.add({'token': token, 'quantity': quantity, 'name': name, 'phone': phone, 'pickup': pickup});
}

/// Alerts as the backend would return them; tests change [items] between polls.
class FakeAlertsRepository implements AlertsRepository {
  List<AppAlert> items = [];
  final seen = <String>[];

  @override
  Future<List<AppAlert>> list() async => items;

  @override
  Future<void> markSeen(String id) async => seen.add(id);
}

/// One online box. The box "answers" a tare after [answerAfterPolls] history reads.
class FakeDevicesRepository implements DevicesRepository {
  FakeDevicesRepository({this.online = true, this.answer = 'done'});
  bool online;
  String answer;
  int answerAfterPolls = 1;
  final requests = <String>[];
  final history = <Tare>[];
  int _polls = 0;

  @override
  Future<List<StillBox>> boxes() async =>
      [StillBox(id: 'box-1', online: online, lastTare: history.isEmpty ? null : history.first)];

  @override
  Future<Tare> tare(String boxId) async {
    requests.add(boxId);
    final t = Tare(id: 't${requests.length}', fromBox: false, status: 'sent', requestedAt: DateTime(2026, 12, 7, 10));
    history.insert(0, t);
    _polls = 0;
    return t;
  }

  @override
  Future<List<Tare>> tares(String boxId) async {
    if (history.isNotEmpty && history.first.waiting && ++_polls >= answerAfterPolls) {
      final t = history.first;
      history[0] = Tare(
          id: t.id,
          fromBox: false,
          status: answer,
          requestedAt: t.requestedAt,
          answeredAt: t.requestedAt,
          removedG: answer == 'done' ? 840 : null,
          reason: answer == 'failed' ? 'unstable' : null);
    }
    return List.of(history);
  }
}

/// Her orchard sensors, as the backend would decide them.
class FakeOrchardRepository implements OrchardRepository {
  FakeOrchardRepository([this.items = const [], this.history = const []]);
  List<OrchardSensor> items;
  List<SensorReading> history;

  @override
  Future<List<OrchardSensor>> sensors() async => items;

  @override
  Future<List<SensorReading>> readings(String sensorId) async => history;
}
