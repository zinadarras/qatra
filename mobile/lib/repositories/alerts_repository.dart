import '../core/network/api_client.dart';
import '../models/alert.dart';

/// Her alerts (`/alerts`). The backend decides when one is raised.
class AlertsRepository {
  const AlertsRepository(this._api);
  final ApiClient _api;

  Future<List<AppAlert>> list() async {
    final j = await _api.get('/alerts');
    return (j['items'] as List).map((a) => AppAlert.fromJson(a as Map<String, dynamic>)).toList();
  }

  Future<void> markSeen(String id) => _api.postAny('/alerts/$id/seen');
}
