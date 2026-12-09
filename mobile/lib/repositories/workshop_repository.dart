import '../core/network/api_client.dart';
import '../models/workshop.dart';

/// Her workshop and its settings (`/workshops/current`).
class WorkshopRepository {
  const WorkshopRepository(this._api);
  final ApiClient _api;

  Future<Workshop> current() async => Workshop.fromJson(await _api.get('/workshops/current'));

  /// [celsius] null removes the alert. The backend sends it on to her still boxes.
  Future<Workshop> setCoolingAlert(double? celsius) async =>
      Workshop.fromJson(await _api.patch('/workshops/current', {'cooling_alert_c': celsius}));
}
