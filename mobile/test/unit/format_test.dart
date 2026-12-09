import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/core/util/format.dart';
import 'package:qatra/core/util/uuid.dart';
import 'package:qatra/models/batch.dart';
import 'package:qatra/models/product_type.dart';

void main() {
  group('access card QR', () {
    test('reads the code from a QATRA card', () {
      expect(accessCodeFromQr('qatra://access?c=12345678'), '12345678');
      expect(accessCodeFromQr(' 00012345 '), '00012345');
    });
    test('rejects anything else', () {
      for (final raw in ['qatra://access?c=1234', 'https://evil.example/?c=12345678', 'qatra://other?c=12345678', 'hello']) {
        expect(accessCodeFromQr(raw), isNull, reason: raw);
      }
    });
  });

  test('display formatting', () {
    expect(formatKg(12.5), '12.5');
    expect(formatKg(10), '10');
    expect(formatKg(0.125), '0.125');
    expect(formatRatio(1.126), '1.126');
    expect(formatDate('2026-04-10'), '10/04/2026');
    expect(isoDate(DateTime(2026, 4, 1)), '2026-04-01');
  });

  test('uuid v4 shape', () {
    final ids = {for (var i = 0; i < 100; i++) uuidV4()};
    expect(ids.length, 100);
    for (final id in ids) {
      expect(id, matches(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')));
    }
  });

  test('draft sends kilograms, never a ratio', () {
    final json = const NewBatchDraft(
      clientRef: 'c',
      productType: ProductType.ward,
      distilledOn: '2026-05-01',
      flowersGrams: 12500,
      floralWaterGrams: 10100,
    ).toJson();
    expect(json, {
      'client_ref': 'c',
      'product_type': 'ward',
      'distilled_on': '2026-05-01',
      'flowers_kg': 12.5,
      'floral_water_kg': 10.1,
    });
  });
}
