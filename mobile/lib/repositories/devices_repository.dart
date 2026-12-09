import '../core/network/api_client.dart';
import '../models/box.dart';

/// Her still boxes and their scale (`/devices`).
class DevicesRepository {
  const DevicesRepository(this._api);
  final ApiClient _api;

  Future<List<StillBox>> boxes() async {
    final j = await _api.get('/devices');
    return (j['items'] as List).map((b) => StillBox.fromJson(b as Map<String, dynamic>)).toList();
  }

  /// Asks the box to zero its scale. The answer arrives in [tares].
  Future<Tare> tare(String boxId) async => Tare.fromJson(await _api.post('/devices/$boxId/tare'));

  /// Every tare of this box, newest first.
  Future<List<Tare>> tares(String boxId) async {
    final j = await _api.get('/devices/$boxId/tares');
    return (j['items'] as List).map((t) => Tare.fromJson(t as Map<String, dynamic>)).toList();
  }
}
