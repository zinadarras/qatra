/// One tare of a still box (`/devices/:id/tares`). History is never deleted.
class Tare {
  const Tare({
    required this.id,
    required this.fromBox,
    required this.status,
    required this.requestedAt,
    this.answeredAt,
    this.removedG,
    this.reason,
  });

  final String id;

  /// Done with the box's own button, not asked from the phone.
  final bool fromBox;

  /// `sent` (waiting), `done`, `failed`, `no_answer`: decided by the backend.
  final String status;
  final DateTime requestedAt;
  final DateTime? answeredAt;

  /// Weight that became the zero (the empty container), grams.
  final int? removedG;

  /// Why the box could not tare: unstable, busy, sensor_error, overload.
  final String? reason;

  bool get waiting => status == 'sent';

  factory Tare.fromJson(Map<String, dynamic> j) => Tare(
        id: j['id'] as String,
        fromBox: j['source'] == 'box',
        status: j['status'] as String,
        requestedAt: DateTime.parse(j['requested_at'] as String).toLocal(),
        answeredAt: j['answered_at'] == null ? null : DateTime.parse(j['answered_at'] as String).toLocal(),
        removedG: j['removed_g'] as int?,
        reason: j['reason'] as String?,
      );
}

/// Her smart still box (`/devices`).
class StillBox {
  const StillBox({required this.id, this.label, required this.online, this.lastTare});

  final String id;
  final String? label;
  final bool online;
  final Tare? lastTare;

  factory StillBox.fromJson(Map<String, dynamic> j) => StillBox(
        id: j['id'] as String,
        label: j['label'] as String?,
        online: j['online'] as bool,
        lastTare: j['last_tare'] == null ? null : Tare.fromJson(j['last_tare'] as Map<String, dynamic>),
      );
}
