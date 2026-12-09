import '../core/network/api_client.dart';
import '../models/dashboard.dart';
import '../models/stock.dart';

class DashboardRepository {
  const DashboardRepository(this._api);
  final ApiClient _api;

  Future<Dashboard> dashboard() async => Dashboard.fromJson(await _api.get('/dashboard'));

  Future<StockOverview> stock() async => StockOverview.fromJson(await _api.get('/stock'));
}
