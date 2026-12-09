import '../core/network/api_client.dart';
import '../models/orchard.dart';

/// Her orchard sensors (`/orchard`).
class OrchardRepository {
  const OrchardRepository(this._api);
  final ApiClient _api;

  Future<List<OrchardSensor>> sensors() async {
    final j = await _api.get('/orchard');
    return (j['items'] as List).map((s) => OrchardSensor.fromJson(s as Map<String, dynamic>)).toList();
  }

  /// The last days of readings, oldest first.
  Future<List<SensorReading>> readings(String sensorId) async {
    final j = await _api.get('/orchard/$sensorId/readings');
    return (j['items'] as List).map((r) => SensorReading.fromJson(r as Map<String, dynamic>)).toList();
  }
}
