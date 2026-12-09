class Workshop {
  const Workshop({required this.id, required this.name, this.publicLocality, this.coolingAlertC});

  final String id;
  final String name;
  final String? publicLocality;

  /// Cooling-water alert threshold in °C, set by the workshop; null = no alert.
  final double? coolingAlertC;

  factory Workshop.fromJson(Map<String, dynamic> j) => Workshop(
        id: j['id'] as String,
        name: j['name'] as String,
        publicLocality: j['public_locality'] as String?,
        coolingAlertC: (j['cooling_alert_c'] as num?)?.toDouble(),
      );
}

/// The signed-in producer and her workshop(s) (`GET /me`, `POST /access`).
class Me {
  const Me({required this.producerId, required this.displayName, required this.workshops});

  final String producerId;
  final String displayName;
  final List<Workshop> workshops;

  Workshop? get workshop => workshops.isEmpty ? null : workshops.first;

  factory Me.fromJson(Map<String, dynamic> j) {
    final p = j['producer'] as Map<String, dynamic>;
    return Me(
      producerId: p['id'] as String,
      displayName: p['display_name'] as String,
      workshops: (j['workshops'] as List).map((w) => Workshop.fromJson(w as Map<String, dynamic>)).toList(),
    );
  }
}
