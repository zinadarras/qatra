import 'product_type.dart';

enum BatchStatus { open, complete, cancelled }

enum BatchOrigin { manual, device }

/// The producer's choice for a complete batch.
enum SaleDecision { undecided, sell, keep }

/// A distillation batch as returned by the backend. The ratio is calculated
/// by the backend only; the app never computes it.
class Batch {
  const Batch({
    required this.id,
    required this.batchCode,
    required this.productType,
    required this.distilledOn,
    required this.status,
    required this.origin,
    this.flowersKg,
    this.floralWaterKg,
    this.ratio,
    this.measurements = const [],
    this.saleDecision = SaleDecision.undecided,
    this.bottlesCount = 0,
    this.coolingAlertC,
    this.tooHot = false,
    this.ratioCheck = RatioCheck.none,
  });

  final String id;
  final String batchCode;
  final ProductType? productType;
  final String distilledOn; // YYYY-MM-DD
  final BatchStatus status;
  final BatchOrigin origin;
  final double? flowersKg;
  final double? floralWaterKg;
  final double? ratio; // indicative, never a certificate
  final List<Measurement> measurements;
  final SaleDecision saleDecision;
  final int bottlesCount;

  /// The workshop's cooling-water alert (°C), when one is set (batch detail only).
  final double? coolingAlertC;

  /// A cooling-water reading reached that alert; decided by the backend.
  final bool tooHot;

  /// The "to check" flag on the ratio (§2.6), decided by the backend; shown to her only.
  final RatioCheck ratioCheck;

  factory Batch.fromJson(Map<String, dynamic> j) => Batch(
        id: j['id'] as String,
        batchCode: j['batch_code'] as String,
        productType: ProductType.tryFromCode(j['product_type'] as String?),
        distilledOn: j['distilled_on'] as String,
        status: BatchStatus.values.byName(j['status'] as String),
        origin: BatchOrigin.values.byName(j['origin'] as String),
        flowersKg: (j['flowers_kg'] as num?)?.toDouble(),
        floralWaterKg: (j['floral_water_kg'] as num?)?.toDouble(),
        ratio: (j['ratio'] as num?)?.toDouble(),
        measurements: (j['measurements'] as List? ?? const [])
            .map((m) => Measurement.fromJson(m as Map<String, dynamic>))
            .toList(),
        saleDecision: SaleDecision.values.asNameMap()[j['sale_decision']] ?? SaleDecision.undecided,
        bottlesCount: (j['bottles_count'] as num?)?.toInt() ?? 0,
        coolingAlertC: ((j['cooling'] as Map<String, dynamic>?)?['alert_c'] as num?)?.toDouble(),
        tooHot: (j['cooling'] as Map<String, dynamic>?)?['too_hot'] == true,
        ratioCheck: RatioCheck.fromJson(j['ratio_check'] as Map<String, dynamic>?),
      );
}

/// "To check" (§2.6): the ratio leaves the product's range, or lies more than
/// 2.5 SD from her own usual (5+ batches). Indicative, never a certificate.
class RatioCheck {
  const RatioCheck({required this.flagged, this.reason, this.high = false, this.rangeMin, this.rangeMax, this.usualMean, this.usualBatches = 0});

  static const none = RatioCheck(flagged: false);

  final bool flagged;

  /// above_range | below_range | above_usual | below_usual
  final String? reason;

  /// Higher than expected: added water is possible.
  final bool high;
  final double? rangeMin;
  final double? rangeMax;

  /// Her usual ratio for this product (mean of her other complete batches).
  final double? usualMean;
  final int usualBatches;

  bool get byRange => reason == 'above_range' || reason == 'below_range';

  factory RatioCheck.fromJson(Map<String, dynamic>? j) {
    if (j == null) return none;
    final range = j['range'] as Map<String, dynamic>? ?? const {};
    final usual = j['usual'] as Map<String, dynamic>? ?? const {};
    return RatioCheck(
      flagged: j['flagged'] == true,
      reason: j['reason'] as String?,
      high: j['high'] == true,
      rangeMin: (range['min'] as num?)?.toDouble(),
      rangeMax: (range['max'] as num?)?.toDouble(),
      usualMean: (usual['mean'] as num?)?.toDouble(),
      usualBatches: (usual['batches'] as num?)?.toInt() ?? 0,
    );
  }
}

class Measurement {
  const Measurement({
    required this.id,
    required this.kind,
    required this.value,
    required this.unit,
    required this.source,
    required this.isCurrent,
    required this.createdAt,
    this.measuredAt,
  });

  final String id;
  final String kind; // flower_weight | floral_water_weight | cooling_water_temp
  final double value;
  final String unit;
  final String source; // manual | device_mqtt | device_ble | collection_point
  final bool isCurrent;
  final DateTime createdAt;

  /// When the box took the reading (its own clock); null if it had none.
  final DateTime? measuredAt;

  /// Best known time of the reading.
  DateTime get at => measuredAt ?? createdAt;

  bool get isManual => source == 'manual';

  factory Measurement.fromJson(Map<String, dynamic> j) => Measurement(
        id: j['id'] as String,
        kind: j['kind'] as String,
        value: (j['value'] as num).toDouble(),
        unit: j['unit'] as String,
        source: j['source'] as String,
        isCurrent: j['is_current'] as bool,
        createdAt: DateTime.parse(j['created_at'] as String),
        measuredAt: j['measured_at'] == null ? null : DateTime.parse(j['measured_at'] as String),
      );
}

class BatchPage {
  const BatchPage({required this.items, this.nextCursor});
  final List<Batch> items;
  final String? nextCursor;

  factory BatchPage.fromJson(Map<String, dynamic> j) => BatchPage(
        items: (j['items'] as List).map((b) => Batch.fromJson(b as Map<String, dynamic>)).toList(),
        nextCursor: j['next_cursor'] as String?,
      );
}

/// What the producer entered in the new-batch flow. Weights in whole grams
/// (no floating-point drift from −/+ steps); converted to kg only when sent.
class NewBatchDraft {
  const NewBatchDraft({
    required this.clientRef,
    required this.productType,
    required this.distilledOn,
    required this.flowersGrams,
    this.floralWaterGrams,
  });

  final String clientRef;
  final ProductType productType;
  final String distilledOn;
  final int flowersGrams;
  final int? floralWaterGrams;

  Map<String, dynamic> toJson() => {
        'client_ref': clientRef,
        'product_type': productType.code,
        'distilled_on': distilledOn,
        'flowers_kg': flowersGrams / 1000,
        if (floralWaterGrams != null) 'floral_water_kg': floralWaterGrams! / 1000,
      };
}
