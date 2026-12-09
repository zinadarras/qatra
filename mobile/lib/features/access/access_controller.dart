import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../services/session_controller.dart';

class AccessState {
  const AccessState({this.digits = '', this.submitting = false, this.errorVoiceKey});
  final String digits;
  final bool submitting;
  final String? errorVoiceKey;

  static const codeLength = 8;
  bool get complete => digits.length == codeLength;

  AccessState copyWith({String? digits, bool? submitting, String? errorVoiceKey, bool clearError = false}) =>
      AccessState(
        digits: digits ?? this.digits,
        submitting: submitting ?? this.submitting,
        errorVoiceKey: clearError ? null : (errorVoiceKey ?? this.errorVoiceKey),
      );
}

/// Keypad logic for the 8-digit code. Submits automatically at 8 digits.
class AccessController extends AutoDisposeNotifier<AccessState> {
  @override
  AccessState build() => const AccessState();

  void press(int digit) {
    if (state.submitting || state.complete) return;
    state = state.copyWith(digits: '${state.digits}$digit', clearError: true);
    if (state.complete) submit(state.digits);
  }

  void erase() {
    if (state.submitting || state.digits.isEmpty) return;
    state = state.copyWith(digits: state.digits.substring(0, state.digits.length - 1), clearError: true);
  }

  /// Also used when the code comes from the personal QR card.
  Future<void> submit(String code) async {
    state = state.copyWith(digits: code, submitting: true, clearError: true);
    try {
      await ref.read(sessionControllerProvider.notifier).enter(code);
    } on ApiException catch (e) {
      state = AccessState(errorVoiceKey: e.voiceKey); // clear digits so she can type again
    }
  }
}

final accessControllerProvider = AutoDisposeNotifierProvider<AccessController, AccessState>(AccessController.new);
