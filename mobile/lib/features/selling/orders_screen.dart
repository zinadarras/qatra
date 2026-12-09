import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/selling.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/info_line.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import 'selling_providers.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';
import 'widgets/sell_section.dart' show showApiError;

/// طلبيات: pre-orders sent by buyers from the page of one of her bottles.
class OrdersScreen extends ConsumerWidget {
  const OrdersScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final async = ref.watch(ordersProvider);
    return QatraScaffold(
      voiceKey: VoiceKeys.orders,
      title: l.orders,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(ordersProvider)),
        data: (orders) => orders.isEmpty
            ? EmptyState(pictogram: Pictogram.parcel, title: l.noOrders, voiceKey: VoiceKeys.emptyOrders)
            : RefreshIndicator(
                onRefresh: () => ref.refresh(ordersProvider.future),
                child: ListView.separated(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
                  itemCount: orders.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 12),
                  itemBuilder: (_, i) => Entrance(index: i, child: _OrderCard(orders[i])),
                ),
              ),
      ),
    );
  }
}

String orderStatusLabel(AppLocalizations l, OrderStatus s) => switch (s) {
      OrderStatus.pending => l.orderPending,
      OrderStatus.confirmed => l.orderConfirmed,
      OrderStatus.ready => l.orderReady,
      OrderStatus.collected => l.orderCollected,
      OrderStatus.cancelled => l.orderCancelled,
    };

class _OrderCard extends ConsumerWidget {
  const _OrderCard(this.o);
  final Order o;

  Future<void> _set(BuildContext context, WidgetRef ref, OrderStatus s) async {
    try {
      await ref.read(sellingActionsProvider).setOrderStatus(o.id, s);
    } on ApiException catch (e) {
      if (context.mounted) showApiError(context, e);
    }
  }

  Future<void> _confirmCancel(BuildContext context, WidgetRef ref) async {
    final l = context.l10n;
    final yes = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(l.cancelOrderQuestion),
        actions: [
          Hear.text('keepOrder', child: TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(l.keepOrder))),
          Hear.text('cancel', child: TextButton(
            style: TextButton.styleFrom(foregroundColor: QatraColors.error),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(l.cancel),
          )),
        ],
      ),
    );
    if (yes == true && context.mounted) await _set(context, ref, OrderStatus.cancelled);
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final next = switch (o.status) {
      OrderStatus.pending || OrderStatus.confirmed => OrderStatus.ready,
      OrderStatus.ready => OrderStatus.collected,
      _ => null,
    };
    return Opacity(
      opacity: o.isOpen ? 1 : 0.6,
      child: Surface(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            ProductBadge(o.productType, size: 52),
            const SizedBox(width: 14),
            Expanded(
              child: Wrap(crossAxisAlignment: WrapCrossAlignment.end, spacing: 8, runSpacing: 2, children: [
                Hear.value([
                  ...Spoken.bottles(o.quantity),
                  if (o.volumeMl != null) ...Spoken.millilitres(o.volumeMl!),
                ],
                    child: Text('× ${o.quantity}',
                        textDirection: TextDirection.ltr,
                        style: const TextStyle(fontSize: 28, height: 1.15, fontWeight: FontWeight.w600))),
                if (o.volumeMl != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 3),
                    child: Text('${o.volumeMl} ${l.ml}',
                        textDirection: TextDirection.ltr,
                        style: const TextStyle(fontSize: 16, color: QatraColors.textSecondary)),
                  ),
              ]),
            ),
            const SizedBox(width: 8),
            StatusPill(o.status),
          ]),
          const SizedBox(height: 12),
          InfoLine(o.fromShop ? Icons.shopping_bag_outlined : Icons.qr_code_rounded,
              o.fromShop ? '${l.fromShop}${o.trackingCode == null ? '' : ' · ${o.trackingCode}'}' : l.fromBottle,
              muted: true),
          if (o.buyerName != null) InfoLine(Icons.person_outline_rounded, o.buyerName!),
          if (o.totalMillimes != null)
            InfoLine(Icons.payments_outlined,
                '${l.total}: ${formatTndMillimes(o.totalMillimes!)} ${l.tnd} · ${l.payOnPickup}',
                spoken: Spoken.money(o.totalMillimes!)),
          if (o.buyerMessage != null) InfoLine(Icons.chat_bubble_outline_rounded, o.buyerMessage!),
          if (o.pickupMarket != null) InfoLine(Icons.place_outlined, o.pickupMarket!),
          InfoLine(Icons.calendar_today_outlined, formatDate(isoDate(o.createdAt.toLocal())),
              muted: true, spoken: Spoken.date(o.createdAt.toLocal())),
          if (o.isOpen) ...[
            const Divider(height: 24),
            Row(children: [
              if (o.buyerPhone != null)
                Expanded(
                  child: SizedBox(
                    height: 56,
                    child: Hear.text('call', child: OutlinedButton.icon(
                      onPressed: () => launchUrl(Uri(scheme: 'tel', path: o.buyerPhone!.replaceAll(' ', ''))),
                      icon: const Icon(Icons.call_rounded, size: 26),
                      label: Text(l.call, style: const TextStyle(fontSize: 17)),
                    )),
                  ),
                ),
              if (next != null) ...[
                const SizedBox(width: 8),
                Expanded(
                  child: SizedBox(
                    height: 56,
                    child: FilledButton(
                      onPressed: () => _set(context, ref, next),
                      child: Text(orderStatusLabel(l, next), style: const TextStyle(fontSize: 17)),
                    ),
                  ),
                ),
              ],
              const SizedBox(width: 8),
              Hear.text('cancel', child: Pressable(
                label: l.cancel,
                scale: 0.9,
                onTap: () => _confirmCancel(context, ref),
                child: Container(
                  width: 56,
                  height: 56,
                  decoration: BoxDecoration(
                    color: QatraColors.error.withOpacity(0.08),
                    borderRadius: BorderRadius.circular(QatraSizes.radiusControl),
                  ),
                  child: const Icon(Icons.close_rounded, size: 28, color: QatraColors.error),
                ),
              )),
            ]),
          ],
        ]),
      ),
    );
  }
}

/// Order status as a small coloured pill: amber waiting, green ready, grey done.
class StatusPill extends StatelessWidget {
  const StatusPill(this.status, {super.key});
  final OrderStatus status;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (status) {
      OrderStatus.pending => (QatraColors.warningLight, QatraColors.warning),
      OrderStatus.confirmed || OrderStatus.ready => (QatraColors.greenLight, QatraColors.green),
      OrderStatus.collected => (QatraColors.raised, QatraColors.textSecondary),
      OrderStatus.cancelled => (QatraColors.raised, QatraColors.error),
    };
    final key = switch (status) {
      OrderStatus.pending => 'orderPending',
      OrderStatus.confirmed => 'orderConfirmed',
      OrderStatus.ready => 'orderReady',
      OrderStatus.collected => 'orderCollected',
      OrderStatus.cancelled => 'orderCancelled',
    };
    return Hear.text(key, child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(999)),
      child: Text(orderStatusLabel(context.l10n, status),
          style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: fg)),
    ));
  }
}
