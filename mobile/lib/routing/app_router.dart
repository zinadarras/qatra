import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../features/orchard/orchard_screen.dart';
import '../features/access/access_screen.dart';
import '../features/access/qr_scan_screen.dart';
import '../features/batches/batch_detail_screen.dart';
import '../features/batches/batch_history_screen.dart';
import '../features/batches/new_batch_screen.dart';
import '../features/dashboard/dashboard_screen.dart';
import '../features/market/where_to_sell_screen.dart';
import '../features/shop/my_shop_screen.dart';
import '../features/shop/shop_screen.dart';
import '../features/shop/track_screen.dart';
import '../features/selling/earnings_screen.dart';
import '../features/selling/labels_screen.dart';
import '../features/selling/orders_screen.dart';
import '../features/selling/public_bottle_screen.dart';
import '../features/selling/souk_screen.dart';
import '../features/stock/stock_screen.dart';
import '../features/workshop/box_section.dart';
import '../features/workshop/workshop_screen.dart';
import '../services/session_controller.dart';
import '../theme/app_theme.dart';
import '../theme/pictograms.dart';

/// Routes. Any private route redirects to /access when there is no session.
final routerProvider = Provider<GoRouter>((ref) {
  final session = ValueNotifier<SessionState>(ref.read(sessionControllerProvider));
  ref.listen(sessionControllerProvider, (_, next) => session.value = next);
  ref.onDispose(session.dispose);

  return GoRouter(
    initialLocation: '/',
    refreshListenable: session,
    redirect: (context, state) {
      // A bottle's public page is for buyers: never asks for a code.
      // So are the public shop and order tracking.
      final loc = state.matchedLocation;
      if (loc.startsWith('/p/') || loc == '/shop' || loc == '/track' || loc.startsWith('/track/')) return null;
      final s = session.value;
      final atAccess = state.matchedLocation.startsWith('/access');
      if (s is SessionLoading) return state.matchedLocation == '/splash' ? null : '/splash';
      if (s is SignedOut) return atAccess ? null : '/access';
      // signed in
      if (atAccess || state.matchedLocation == '/splash') return '/';
      return null;
    },
    routes: [
      GoRoute(path: '/splash', builder: (_, __) => const _Splash()),
      GoRoute(path: '/access', builder: (_, __) => const AccessScreen(), routes: [
        GoRoute(path: 'scan', builder: (_, __) => const QrScanScreen()),
      ]),
      GoRoute(path: '/', builder: (_, __) => const DashboardScreen()),
      GoRoute(path: '/batches', builder: (_, __) => const BatchHistoryScreen(), routes: [
        GoRoute(path: 'new', builder: (_, __) => const NewBatchScreen()),
        GoRoute(path: ':id', builder: (_, s) => BatchDetailScreen(batchId: s.pathParameters['id']!), routes: [
          GoRoute(path: 'labels', builder: (_, s) => LabelsScreen(batchId: s.pathParameters['id']!)),
        ]),
      ]),
      GoRoute(path: '/souk', builder: (_, __) => const SoukScreen()),
      GoRoute(path: '/earnings', builder: (_, __) => const EarningsScreen()),
      GoRoute(path: '/where-to-sell', builder: (_, __) => const WhereToSellScreen()),
      GoRoute(path: '/my-shop', builder: (_, __) => const MyShopScreen()),
      GoRoute(path: '/shop', builder: (_, __) => const ShopScreen()),
      GoRoute(path: '/track', builder: (_, __) => const TrackScreen()),
      GoRoute(path: '/track/:code', builder: (_, s) => TrackScreen(code: s.pathParameters['code'])),
      GoRoute(path: '/orders', builder: (_, __) => const OrdersScreen()),
      GoRoute(path: '/p/:token', builder: (_, s) => PublicBottleScreen(token: s.pathParameters['token']!)),
      GoRoute(path: '/stock', builder: (_, __) => const StockScreen()),
      GoRoute(path: '/orchard', builder: (_, __) => const OrchardScreen()),
      GoRoute(path: '/workshop', builder: (_, __) => const WorkshopScreen(), routes: [
        GoRoute(path: 'box/:id/tares', builder: (_, s) => TareHistoryScreen(boxId: s.pathParameters['id']!)),
      ]),
    ],
  );
});

class _Splash extends StatelessWidget {
  const _Splash();

  @override
  Widget build(BuildContext context) =>
      const Scaffold(body: Center(child: PictogramView(Pictogram.drop, size: 96, color: QatraColors.green)));
}
