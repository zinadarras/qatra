import 'package:dio/dio.dart';

import '../config/app_config.dart';
import 'api_exception.dart';

/// Thin HTTP layer: base URL, bearer token, error mapping. No business logic.
class ApiClient {
  ApiClient({required this.tokenProvider, required this.onUnauthenticated, Dio? dio})
      : _dio = dio ??
            Dio(BaseOptions(
              baseUrl: AppConfig.apiBaseUrl,
              connectTimeout: const Duration(seconds: 10),
              receiveTimeout: const Duration(seconds: 20),
              contentType: 'application/json',
            )) {
    _dio.interceptors.add(InterceptorsWrapper(onRequest: (options, handler) {
      final token = tokenProvider();
      if (token != null) options.headers['Authorization'] = 'Bearer $token';
      handler.next(options);
    }));
  }

  final Dio _dio;
  final String? Function() tokenProvider;
  final void Function() onUnauthenticated;

  Future<Map<String, dynamic>> get(String path, {Map<String, dynamic>? query}) =>
      _send(() => _dio.get<Map<String, dynamic>>(path, queryParameters: query));

  Future<Map<String, dynamic>> post(String path, [Object? body]) =>
      _send(() => _dio.post<Map<String, dynamic>>(path, data: body));

  Future<Map<String, dynamic>> patch(String path, [Object? body]) =>
      _send(() => _dio.patch<Map<String, dynamic>>(path, data: body));

  /// GET whose answer is a JSON list.
  Future<List<Object?>> getList(String path) async {
    try {
      return (await _dio.get<List<Object?>>(path)).data ?? const [];
    } on DioException catch (e) {
      final ex = _map(e);
      if (ex.isUnauthenticated) onUnauthenticated();
      throw ex;
    }
  }

  /// POST whose answer is not a JSON object (e.g. a list); returns it undecoded.
  Future<Object?> postAny(String path, [Object? body]) async {
    try {
      return (await _dio.post<Object?>(path, data: body)).data;
    } on DioException catch (e) {
      final ex = _map(e);
      if (ex.isUnauthenticated) onUnauthenticated();
      throw ex;
    }
  }

  Future<Map<String, dynamic>> _send(Future<Response<Map<String, dynamic>>> Function() call) async {
    try {
      final res = await call();
      return res.data ?? const {};
    } on DioException catch (e) {
      final ex = _map(e);
      if (ex.isUnauthenticated) onUnauthenticated();
      throw ex;
    }
  }

  ApiException _map(DioException e) {
    final res = e.response;
    if (res == null) return const ApiException.network();
    final data = res.data;
    if (data is Map && data['error'] is Map) {
      final err = data['error'] as Map;
      return ApiException(
        status: res.statusCode,
        code: '${err['code'] ?? 'UNKNOWN'}',
        voiceKey: '${err['voice_key'] ?? 'err_generic'}',
        message: err['message'] as String?,
      );
    }
    return ApiException(status: res.statusCode, code: 'HTTP_${res.statusCode}', voiceKey: 'err_generic');
  }
}
