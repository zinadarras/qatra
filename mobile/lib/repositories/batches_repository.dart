import '../core/network/api_client.dart';
import '../models/batch.dart';
import '../models/product_type.dart';

class BatchesRepository {
  const BatchesRepository(this._api);
  final ApiClient _api;

  Future<Batch> create(NewBatchDraft draft) async => Batch.fromJson(await _api.post('/batches', draft.toJson()));

  Future<BatchPage> list({String? cursor, ProductType? productType, int limit = 20}) async =>
      BatchPage.fromJson(await _api.get('/batches', query: {
        'limit': limit,
        if (cursor != null) 'cursor': cursor,
        if (productType != null) 'product_type': productType.code,
      }));

  Future<Batch> get(String id) async => Batch.fromJson(await _api.get('/batches/$id'));

  /// kind: 'flower_weight' | 'floral_water_weight'
  Future<Batch> addWeight(String batchId, {required String kind, required int grams}) async =>
      Batch.fromJson(await _api.post('/batches/$batchId/measurements', {'kind': kind, 'value_kg': grams / 1000}));
}
