import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/box.dart';
import '../../models/workshop.dart';
import '../../services/providers.dart';

/// Her workshop with its settings, fresh from the backend.
final workshopSettingsProvider =
    FutureProvider.autoDispose<Workshop>((ref) => ref.watch(workshopRepositoryProvider).current());

/// Her still boxes, each with its last tare.
final myBoxesProvider = FutureProvider.autoDispose<List<StillBox>>((ref) => ref.watch(devicesRepositoryProvider).boxes());

/// Every tare of one box, newest first.
final tareHistoryProvider =
    FutureProvider.autoDispose.family<List<Tare>, String>((ref, boxId) => ref.watch(devicesRepositoryProvider).tares(boxId));
