import 'package:flutter/foundation.dart';

/// Build-time configuration. Override with
/// `flutter run --dart-define=API_BASE_URL=http://10.0.2.2:8090/api/v1` (Android emulator).
class AppConfig {
  const AppConfig._();

  static const String _definedApiBaseUrl = String.fromEnvironment('API_BASE_URL');
  static const int _devApiPort = 8090;

  /// The backend address. In a web build without API_BASE_URL, the API is taken
  /// to be on the computer that served the page (same host, port 8090), so the
  /// same build works on any network: Wi-Fi, a laptop hotspot, localhost.
  static String get apiBaseUrl {
    if (_definedApiBaseUrl.isNotEmpty) return _definedApiBaseUrl;
    if (kIsWeb && Uri.base.host.isNotEmpty) {
      return Uri(scheme: Uri.base.scheme, host: Uri.base.host, port: _devApiPort, path: '/api/v1').toString();
    }
    return 'http://localhost:$_devApiPort/api/v1';
  }

  /// Scheme of the personal QR card: `qatra://access?c=12345678`.
  static const String accessCardScheme = 'qatra';
}
