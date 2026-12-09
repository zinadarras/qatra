/// Error returned by the backend (`{error: {code, voice_key, message}}`) or by the network.
///
/// [voiceKey] is what the UI uses: it maps to a pictogram, a short text and,
/// later, a Tunisian voice message — producers never need to read the message.
class ApiException implements Exception {
  const ApiException({
    required this.code,
    required this.voiceKey,
    this.status,
    this.message,
  });

  const ApiException.network()
      : code = 'NETWORK',
        voiceKey = 'err_no_connection',
        status = null,
        message = null;

  final String code;
  final String voiceKey;
  final int? status;
  final String? message;

  bool get isUnauthenticated => status == 401;

  @override
  String toString() => 'ApiException($status $code)';
}
