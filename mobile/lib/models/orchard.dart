/// One orchard sensor and its latest readings (`GET /orchard`). Whether the
/// trees need water is decided by the backend (§2.6), never here.
class OrchardSensor {
  const OrchardSensor({
    required this.id,
    this.label,
    this.lastSeenAt,
    this.threshold,
    this.needsWater,
    this.soilRaw,
    this.soilAt,
    this.airTempC,
    this.airHumidityPct,
    this.airAt,
    this.lastRecommendedAt,
  });

  final String id;
  final String? label;
  final DateTime? lastSeenAt;

  /// Raw soil value above which the soil is too dry; null until set at installation.
  final int? threshold;

  /// From the backend; null when it cannot tell (no threshold, no soil reading).
  final bool? needsWater;

  /// Raw soil value (rises as the soil dries); only drawn, never shown as a number.
  final int? soilRaw;
  final DateTime? soilAt;
  final double? airTempC;
  final double? airHumidityPct;
  final DateTime? airAt;
  final DateTime? lastRecommendedAt;

  OrchardState get state => threshold == null
      ? OrchardState.notSet
      : soilRaw == null
          ? OrchardState.noReading
          : needsWater == true
              ? OrchardState.dry
              : OrchardState.ok;

  /// When the sensor last measured anything.
  DateTime? get lastReadingAt => [soilAt, airAt].whereType<DateTime>().fold<DateTime?>(
      null, (latest, t) => latest == null || t.isAfter(latest) ? t : latest);

  factory OrchardSensor.fromJson(Map<String, dynamic> j) {
    final soil = j['soil'] as Map<String, dynamic>?;
    final air = j['air'] as Map<String, dynamic>?;
    DateTime? at(Object? v) => v == null ? null : DateTime.parse(v as String);
    return OrchardSensor(
      id: j['id'] as String,
      label: j['label'] as String?,
      lastSeenAt: at(j['last_seen_at']),
      threshold: (j['moisture_threshold'] as num?)?.toInt(),
      needsWater: j['needs_water'] as bool?,
      soilRaw: (soil?['raw'] as num?)?.toInt(),
      soilAt: at(soil?['at']),
      airTempC: (air?['temp_c'] as num?)?.toDouble(),
      airHumidityPct: (air?['humidity_pct'] as num?)?.toDouble(),
      airAt: at(air?['at']),
      lastRecommendedAt: at(j['last_recommended_at']),
    );
  }
}

enum OrchardState { notSet, noReading, ok, dry }

class SensorReading {
  const SensorReading({required this.at, this.soilRaw, this.airTempC, this.airHumidityPct});
  final DateTime at;
  final int? soilRaw;
  final double? airTempC;
  final double? airHumidityPct;

  factory SensorReading.fromJson(Map<String, dynamic> j) => SensorReading(
        at: DateTime.parse(j['at'] as String),
        soilRaw: (j['soil_moisture_raw'] as num?)?.toInt(),
        airTempC: (j['air_temp_c'] as num?)?.toDouble(),
        airHumidityPct: (j['air_humidity_pct'] as num?)?.toDouble(),
      );
}
