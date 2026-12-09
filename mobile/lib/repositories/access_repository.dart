import '../core/network/api_client.dart';
import '../models/workshop.dart';

class AccessResult {
  const AccessResult({required this.sessionToken, required this.me});
  final String sessionToken;
  final Me me;
}

class AccessRepository {
  const AccessRepository(this._api);
  final ApiClient _api;

  Future<AccessResult> enter(String code) async {
    final j = await _api.post('/access', {'code': code});
    return AccessResult(sessionToken: j['session_token'] as String, me: Me.fromJson(j));
  }

  Future<Me> me() async => Me.fromJson(await _api.get('/me'));

  Future<void> logout() => _api.post('/access/logout');
}
