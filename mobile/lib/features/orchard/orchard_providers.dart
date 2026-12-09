import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/orchard.dart';
import '../../services/providers.dart';

/// Her orchard sensors with their latest readings.
final orchardProvider = FutureProvider.autoDispose<List<OrchardSensor>>((ref) => ref.watch(orchardRepositoryProvider).sensors());

/// One sensor's last days of readings, oldest first.
final sensorReadingsProvider = FutureProvider.autoDispose
    .family<List<SensorReading>, String>((ref, id) => ref.watch(orchardRepositoryProvider).readings(id));
