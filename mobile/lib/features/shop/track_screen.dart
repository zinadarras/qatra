import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/selling.dart';
import '../../models/shop.dart';
import '../../shared/widgets/info_line.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/product_style.dart';
import '../selling/orders_screen.dart' show orderStatusLabel;
import 'shop_providers.dart';
import '../../shared/widgets/hear.dart';

/// The buyer follows a shop order with its tracking code. No login, no names.
class TrackScreen extends ConsumerStatefulWidget {
  const TrackScreen({super.key, this.code});
  final String? code;

  @override
  ConsumerState<TrackScreen> createState() => _TrackScreenState();
}

class _TrackScreenState extends ConsumerState<TrackScreen> {
  late final _input = TextEditingController(text: widget.code ?? '');
  late String? _code = widget.code?.trim().toUpperCase();

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  void _search() => setState(() => _code = _input.text.trim().toUpperCase());

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return QatraScaffold(
      voiceKey: VoiceKeys.track,
      title: l.trackOrder,
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 40), children: [
        Row(children: [
          Expanded(
            child: TextField(
              controller: _input,
              textCapitalization: TextCapitalization.characters,
              textDirection: TextDirection.ltr,
              decoration: InputDecoration(labelText: l.trackingCode, hintText: 'C-XXXXXXXX'),
              style: const TextStyle(fontSize: 20, letterSpacing: 1.2, fontFeatures: [FontFeature.tabularFigures()]),
              onSubmitted: (_) => _search(),
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
              height: 56,
              child: Hear.text('track', child: FilledButton(onPressed: _search, child: Text(l.track, style: const TextStyle(fontSize: 17))))),
        ]),
        const SizedBox(height: 16),
        if (_code != null && _code!.isNotEmpty)
          ref.watch(trackingProvider(_code!)).when(
                loading: () => const Padding(padding: EdgeInsets.all(24), child: Center(child: CupertinoActivityIndicator(radius: 14))),
                error: (e, _) => Center(
                  child: Text(e is ApiException && e.status == 404 ? l.orderNotFound : l.genericError,
                      style: const TextStyle(fontSize: 20)),
                ),
                data: (t) => _Tracking(t),
              ),
      ]),
    );
  }
}

class _Tracking extends StatelessWidget {
  const _Tracking(this.t);
  final OrderTracking t;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    const steps = [OrderStatus.pending, OrderStatus.confirmed, OrderStatus.ready, OrderStatus.collected];
    final reached = steps.indexOf(t.status);
    return Surface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            ProductBadge(t.product, size: 52),
            const SizedBox(width: 12),
            Expanded(
              child: Text('${productName(context, t.product)} · ${t.volumeMl} ${l.ml} × ${t.quantity}',
                  style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
            ),
          ]),
          const SizedBox(height: 12),
          if (t.status == OrderStatus.cancelled)
            InfoLine(Icons.cancel_outlined, orderStatusLabel(l, t.status), color: QatraColors.error)
          else
            // A timeline: done steps green and joined, the rest waiting.
            for (final (i, s) in steps.indexed)
              IntrinsicHeight(
                child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  SizedBox(
                    width: 32,
                    child: Column(children: [
                      Icon(i <= reached ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                          color: i <= reached ? QatraColors.green : QatraColors.textMuted, size: 30),
                      if (i < steps.length - 1)
                        Expanded(
                          child: Container(
                            width: 3,
                            constraints: const BoxConstraints(minHeight: 14),
                            margin: const EdgeInsets.symmetric(vertical: 2),
                            decoration: BoxDecoration(
                              color: i < reached ? QatraColors.green : QatraColors.raised,
                              borderRadius: BorderRadius.circular(2),
                            ),
                          ),
                        ),
                    ]),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.only(top: 2, bottom: 12),
                      child: Text(orderStatusLabel(l, s),
                          style: TextStyle(
                              fontSize: 18,
                              fontWeight: i == reached ? FontWeight.w600 : FontWeight.w400,
                              color: i <= reached ? QatraColors.text : QatraColors.textSecondary)),
                    ),
                  ),
                ]),
              ),
          const Divider(height: 24),
          InfoLine(
              Icons.payments_outlined, '${l.total}: ${formatTndMillimes(t.totalMillimes)} ${l.tnd} · ${l.payOnPickup}'),
          if (t.pickup != null) InfoLine(Icons.place_outlined, t.pickup!),
          if (t.locality != null) InfoLine(Icons.home_outlined, '${l.origin}: ${t.locality}'),
          InfoLine(Icons.calendar_today_outlined, '${l.orderedOn} ${formatDate(isoDate(t.createdAt.toLocal()))}',
              muted: true),
        ]),
    );
  }
}
