import 'product_type.dart';

/// Something the backend wants her to know now (`GET /alerts`):
///  - [AlertKind.coolingTooHot]: the cooling water of a batch reached her alert;
///  - [AlertKind.orchardDry]: an orchard sensor recommends watering (§2.6).
class AppAlert {
  const AppAlert({
    required this.id,
    this.kind = AlertKind.coolingTooHot,
    this.batchId,
    this.batchCode,
    this.productType,
    this.valueC,
    this.thresholdC,
    this.sensorId,
    this.sensorLabel,
    required this.createdAt,
    required this.seen,
  });

  final String id;
  final AlertKind kind;
  final String? batchId;
  final String? batchCode;
  final ProductType? productType;

  /// The reading that reached the alert, °C (cooling).
  final double? valueC;

  /// Her alert at that moment, °C (cooling).
  final double? thresholdC;

  /// The orchard sensor that recommends watering.
  final String? sensorId;
  final String? sensorLabel;
  final DateTime createdAt;
  final bool seen;

  bool get isWatering => kind == AlertKind.orchardDry;

  factory AppAlert.fromJson(Map<String, dynamic> j) => AppAlert(
        id: j['id'] as String,
        kind: j['kind'] == 'orchard_dry' ? AlertKind.orchardDry : AlertKind.coolingTooHot,
        batchId: j['batch_id'] as String?,
        batchCode: j['batch_code'] as String?,
        productType: ProductType.tryFromCode(j['product_type'] as String?),
        valueC: (j['value_c'] as num?)?.toDouble(),
        thresholdC: (j['threshold_c'] as num?)?.toDouble(),
        sensorId: j['orchard_sensor_id'] as String?,
        sensorLabel: j['sensor_label'] as String?,
        createdAt: DateTime.parse(j['created_at'] as String),
        seen: j['seen'] as bool,
      );
}

enum AlertKind { coolingTooHot, orchardDry }
