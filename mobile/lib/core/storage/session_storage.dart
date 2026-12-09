import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Keeps the opaque session token in the platform's secure storage
/// (Keychain / Android Keystore). The 8-digit code itself is never stored.
///
/// On the web, secure storage needs the browser's WebCrypto API, which only
/// exists on HTTPS pages or localhost. When the app is opened over plain HTTP
/// on the local network (e.g. testing from an iPhone), it falls back to
/// keeping the token in memory: reloading the page then asks for the code again.
class SessionStorage {
  SessionStorage([FlutterSecureStorage? storage]) : _storage = storage ?? const FlutterSecureStorage();

  static const _key = 'qatra_session_token';
  final FlutterSecureStorage _storage;
  String? _memory;
  bool _secureUnavailable = false;

  Future<String?> read() async {
    if (_secureUnavailable) return _memory;
    try {
      return await _storage.read(key: _key);
    } catch (e) {
      _fallBack(e);
      return _memory;
    }
  }

  Future<void> write(String token) async {
    _memory = token;
    if (_secureUnavailable) return;
    try {
      await _storage.write(key: _key, value: token);
    } catch (e) {
      _fallBack(e);
    }
  }

  Future<void> clear() async {
    _memory = null;
    if (_secureUnavailable) return;
    try {
      await _storage.delete(key: _key);
    } catch (e) {
      _fallBack(e);
    }
  }

  void _fallBack(Object error) {
    _secureUnavailable = true;
    debugPrint('Secure storage unavailable ($error); keeping the session in memory only.');
  }
}
