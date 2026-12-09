// Display formatting only (no calculation happens in the app).

/// 12.5 → "12.5", 10 → "10", 0.125 → "0.125"
String formatKg(num value) {
  var s = value.toStringAsFixed(3);
  if (s.contains('.')) s = s.replaceFirst(RegExp(r'0+$'), '').replaceFirst(RegExp(r'\.$'), '');
  return s;
}

/// Ratio as on the QR label of the project document (Fig. 4): 3 decimals.
String formatRatio(num value) => value.toStringAsFixed(3);

/// "2026-04-10" → "10/04/2026"
String formatDate(String isoDate) {
  final p = isoDate.split('-');
  return p.length == 3 ? '${p[2]}/${p[1]}/${p[0]}' : isoDate;
}

/// Local calendar date as YYYY-MM-DD.
String isoDate(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// Parses an access card QR (`qatra://access?c=12345678`) or a bare 8-digit code.
String? accessCodeFromQr(String raw) {
  final trimmed = raw.trim();
  if (RegExp(r'^\d{8}$').hasMatch(trimmed)) return trimmed;
  final uri = Uri.tryParse(trimmed);
  if (uri == null || uri.scheme != 'qatra' || uri.host != 'access') return null;
  final c = uri.queryParameters['c'];
  return c != null && RegExp(r'^\d{8}$').hasMatch(c) ? c : null;
}

/// Millimes → "12.5" (TND, no trailing zeros). Display only.
String formatTndMillimes(int millimes) => formatKg(millimes / 1000);

/// TND amount from the backend → "12.5".
String formatTnd(num tnd) => formatKg(tnd);
