import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/network/api_exception.dart';
import '../models/workshop.dart';
import 'providers.dart';

sealed class SessionState {
  const SessionState();
}

class SessionLoading extends SessionState {
  const SessionLoading();
}

class SignedOut extends SessionState {
  const SignedOut();
}

class SignedIn extends SessionState {
  const SignedIn(this.me);
  final Me me;
}

/// Owns the session token. Screens only see [SessionState].
class SessionController extends Notifier<SessionState> {
  String? _token;
  String? get token => _token;

  @override
  SessionState build() => const SessionLoading();

  /// Restore a saved session at startup.
  Future<void> restore() async {
    _token = await ref.read(sessionStorageProvider).read();
    if (_token == null) {
      state = const SignedOut();
      return;
    }
    try {
      state = SignedIn(await ref.read(accessRepositoryProvider).me());
    } on ApiException catch (e) {
      if (e.isUnauthenticated) {
        await _forget();
      } else {
        // Offline at startup: stay signed out of the UI but keep the token for the next try.
        state = const SignedOut();
      }
    }
  }

  /// Enter the workshop with the 8-digit code (typed or read from the QR card).
  /// Throws [ApiException] so the access screen can show / speak the reason.
  Future<void> enter(String code) async {
    final result = await ref.read(accessRepositoryProvider).enter(code);
    _token = result.sessionToken;
    await ref.read(sessionStorageProvider).write(result.sessionToken);
    state = SignedIn(result.me);
  }

  Future<void> logout() async {
    try {
      await ref.read(accessRepositoryProvider).logout();
    } on ApiException {
      // Leaving locally matters more than telling the server.
    }
    await _forget();
  }

  /// Called by the API client on any 401.
  void expire() {
    if (state is SignedIn) _forget();
  }

  Future<void> _forget() async {
    _token = null;
    await ref.read(sessionStorageProvider).clear();
    state = const SignedOut();
  }
}

final sessionControllerProvider = NotifierProvider<SessionController, SessionState>(SessionController.new);
