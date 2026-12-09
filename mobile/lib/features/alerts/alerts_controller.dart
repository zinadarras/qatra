import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/alert.dart';
import '../../services/providers.dart';
import '../../services/session_controller.dart';

/// How often the app asks for new alerts while it is open.
const alertPollInterval = Duration(seconds: 10);

/// Her alerts. No push service: [AlertWatcher] calls [refresh] every
/// [alertPollInterval] while the app is open; this loads them once on sign-in.
/// `null` until the first answer from the backend (and after signing out).
class AlertsController extends Notifier<List<AppAlert>?> {
  @override
  List<AppAlert>? build() {
    ref.listen(sessionControllerProvider, (_, s) {
      if (s is SignedIn) {
        refresh();
      } else {
        state = null;
      }
    });
    if (ref.read(sessionControllerProvider) is SignedIn) Future.microtask(refresh);
    return null;
  }

  Future<void> refresh() async {
    if (ref.read(sessionControllerProvider) is! SignedIn) return;
    try {
      state = await ref.read(alertsRepositoryProvider).list();
    } catch (e) {
      // Offline or the server is down: keep what we have, try again next tick.
      debugPrint('Alerts could not be loaded: $e');
    }
  }

  Future<void> markSeen(String id) async {
    final current = state;
    if (current == null) return;
    state = [
      for (final a in current)
        if (a.id == id)
          AppAlert(
              id: a.id,
              batchId: a.batchId,
              batchCode: a.batchCode,
              productType: a.productType,
              valueC: a.valueC,
              thresholdC: a.thresholdC,
              createdAt: a.createdAt,
              seen: true)
        else
          a,
    ];
    try {
      await ref.read(alertsRepositoryProvider).markSeen(id);
    } catch (e) {
      debugPrint('Alert could not be marked seen: $e');
    }
  }
}

final alertsControllerProvider = NotifierProvider<AlertsController, List<AppAlert>?>(AlertsController.new);

/// Alerts she has not dismissed yet, newest first.
final unseenAlertsProvider = Provider<List<AppAlert>>(
  (ref) => (ref.watch(alertsControllerProvider) ?? const []).where((a) => !a.seen).toList(),
);
