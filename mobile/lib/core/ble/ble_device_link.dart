/// Bluetooth Low Energy link between the producer's phone and the smart still box.
///
/// NOT implemented in Phase 1 (no hardware yet). Defined now so screens and
/// repositories never depend on a concrete BLE package. The phone acts only
/// as a RELAY: it reads the box's stored envelopes (MQTT contract v1) and
/// forwards them unchanged to `POST /device-ingest`; it never edits weights.
abstract class BleDeviceLink {
  Stream<List<BleDeviceInfo>> scan();
  Future<void> connect(String deviceId);
  Future<void> disconnect();

  /// Raw envelope JSON strings held by the box and not yet acknowledged.
  Future<List<String>> readBacklog();

  /// Tell the box which envelopes the server accepted, so it can free storage.
  Future<void> acknowledge(List<String> msgIds);
}

class BleDeviceInfo {
  const BleDeviceInfo({required this.id, required this.name, required this.rssi});
  final String id;
  final String name;
  final int rssi;
}
