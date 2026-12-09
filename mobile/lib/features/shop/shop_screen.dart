import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/shop.dart';
import '../../shared/widgets/count_stepper.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/info_line.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import '../selling/widgets/sell_section.dart' show showApiError;
import 'shop_providers.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';

/// Public online shop: no login. Buyers see offers (never a producer's name),
/// order, and pay when they collect.
class ShopScreen extends ConsumerWidget {
  const ShopScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final async = ref.watch(catalogueProvider);
    return QatraScaffold(
      voiceKey: VoiceKeys.shop,
      showBack: false,
      title: l.shop,
      body: ListView(padding: const EdgeInsets.fromLTRB(20, 8, 20, 40), children: [
        Text(l.shopIntro, style: const TextStyle(fontSize: 17, height: 1.5, color: QatraColors.textSecondary)),
        const SizedBox(height: 12),
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: Pressable(
            onTap: () => context.push('/track'),
            child: Container(
              constraints: const BoxConstraints(minHeight: 48),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
              decoration: BoxDecoration(color: QatraColors.greenLight, borderRadius: BorderRadius.circular(999)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.local_shipping_outlined, size: 22, color: QatraColors.green),
                const SizedBox(width: 8),
                Text(l.trackOrder,
                    style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600, color: QatraColors.green)),
              ]),
            ),
          ),
        ),
        const SizedBox(height: 20),
        ...async.when(
          loading: () =>
              [const Padding(padding: EdgeInsets.all(32), child: Center(child: CupertinoActivityIndicator(radius: 14)))],
          error: (e, _) => [ErrorView(error: e, onRetry: () => ref.invalidate(catalogueProvider))],
          data: (offers) => offers.isEmpty
              ? [
                  const SizedBox(height: 40),
                  const Center(child: PictogramView(Pictogram.bag, size: 96, color: QatraColors.textMuted)),
                  const SizedBox(height: 16),
                  Center(child: Text(l.shopEmpty, textAlign: TextAlign.center, style: QatraType.titleStyle)),
                ]
              : [
                  for (final (i, o) in offers.indexed)
                    Entrance(
                        index: i,
                        child: Padding(padding: const EdgeInsets.only(bottom: 16), child: _OfferTile(o))),
                ],
        ),
      ]),
    );
  }
}

class _OfferTile extends ConsumerWidget {
  const _OfferTile(this.o);
  final PublicOffer o;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final style = ProductStyle.of(o.product);
    return Surface(
      padding: EdgeInsets.zero,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        // A product card: the bottle's colour across the top, the price large.
        Container(
          padding: const EdgeInsets.fromLTRB(16, 18, 16, 18),
          decoration: BoxDecoration(
            borderRadius: const BorderRadius.vertical(top: Radius.circular(QatraSizes.radius)),
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [style.tint, Color.alphaBlend(style.tint.withOpacity(0.3), QatraColors.card)],
            ),
          ),
          child: Row(children: [
            ProductBadge(o.product, size: 64),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(productName(context, o.product),
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
                Text('${o.volumeMl} ${l.ml}',
                    textDirection: TextDirection.ltr,
                    style: const TextStyle(fontSize: 16, color: QatraColors.textSecondary)),
              ]),
            ),
            Hear.value(Spoken.money(o.priceMillimes),
                child: Text('${formatTndMillimes(o.priceMillimes)} ${l.tnd}',
                    textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w600))),
          ]),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (o.locality != null) InfoLine(Icons.home_outlined, '${l.origin}: ${o.locality}'),
          InfoLine(Icons.place_outlined, o.pickup),
          InfoLine(Icons.inventory_2_outlined, '${l.leftCount(o.available)} · ${l.payOnPickup}'),
          if (o.ratio != null)
            InfoLine(Icons.water_drop_outlined, '${l.ratio}: ${formatRatio(o.ratio!)} · ${l.ratioIndicative}',
                muted: true),
          const SizedBox(height: 12),
          SizedBox(
            height: 56,
            child: Hear.text('orderThis', child: FilledButton.icon(
              onPressed: () => _order(context, ref),
              icon: const Icon(Icons.shopping_basket_rounded, size: 28),
              label: Text(l.orderThis, style: const TextStyle(fontSize: 20)),
            )),
          ),
          ]),
        ),
      ]),
    );
  }

  Future<void> _order(BuildContext context, WidgetRef ref) async {
    final form = await showModalBottomSheet<_OrderForm>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _OrderSheet(offer: o),
    );
    if (form == null || !context.mounted) return;
    try {
      final placed = await ref.read(shopActionsProvider).order(
          offerId: o.offerId, quantity: form.quantity, name: form.name, phone: form.phone, message: form.message);
      if (context.mounted) await _showPlaced(context, placed);
    } on ApiException catch (e) {
      if (context.mounted) showApiError(context, e);
    }
  }
}

class _OrderForm {
  const _OrderForm(this.quantity, this.name, this.phone, this.message);
  final int quantity;
  final String name;
  final String phone;
  final String message;
}

class _OrderSheet extends StatefulWidget {
  const _OrderSheet({required this.offer});
  final PublicOffer offer;

  @override
  State<_OrderSheet> createState() => _OrderSheetState();
}

class _OrderSheetState extends State<_OrderSheet> {
  int _quantity = 1;
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _message = TextEditingController();

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _message.dispose();
    super.dispose();
  }

  bool get _ok => _name.text.trim().length >= 2 && RegExp(r'^\+?[0-9 ]{6,20}$').hasMatch(_phone.text.trim());

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final o = widget.offer;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 20),
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            ProductBadge(o.product, size: 44),
            const SizedBox(width: 12),
            Expanded(
                child: Text('${productName(context, o.product)} · ${o.volumeMl} ${l.ml}',
                    style: const TextStyle(fontSize: 17))),
          ]),
          const SizedBox(height: 16),
          Text(l.quantity, style: const TextStyle(fontSize: 17, color: QatraColors.textSecondary)),
          CountStepper(
              value: _quantity, min: 1, max: o.available.clamp(1, 50), onChanged: (v) => setState(() => _quantity = v)),
          Center(
            child: Text('${l.total}: ${formatTndMillimes(o.priceMillimes * _quantity)} ${l.tnd} · ${l.payOnPickup}',
                style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
          ),
          const SizedBox(height: 16),
          TextField(
            controller: _name,
            decoration: InputDecoration(labelText: l.yourName, prefixIcon: const Icon(Icons.person_outline_rounded)),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            decoration: InputDecoration(labelText: l.yourPhone, prefixIcon: const Icon(Icons.phone_outlined)),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _message,
            maxLength: 300,
            decoration: InputDecoration(labelText: l.messageOptional),
          ),
          Hear.text('send', child: FilledButton.icon(
            onPressed: _ok
                ? () => Navigator.pop(
                    context, _OrderForm(_quantity, _name.text.trim(), _phone.text.trim(), _message.text.trim()))
                : null,
            icon: const Icon(Icons.send_rounded, size: 28),
            label: Text(l.send, style: const TextStyle(fontSize: 20)),
          )),
        ]),
      ),
    );
  }
}

Future<void> _showPlaced(BuildContext context, OrderPlaced p) {
  final l = context.l10n;
  return showDialog<void>(
    context: context,
    builder: (ctx) => AlertDialog(
      icon: const SoftCircle(size: 72, child: Icon(Icons.check_rounded, size: 44, color: QatraColors.green)),
      title: Text(l.orderPlaced),
      content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(l.trackingCode, style: const TextStyle(fontSize: 17)),
        Row(children: [
          Expanded(
            child: SelectableText(p.trackingCode,
                textDirection: TextDirection.ltr,
                style: const TextStyle(
                    fontSize: 24,
                    fontWeight: FontWeight.w600,
                    letterSpacing: 1.5,
                    color: QatraColors.green,
                    fontFeatures: [FontFeature.tabularFigures()])),
          ),
          IconButton(
            icon: const Icon(Icons.copy_rounded),
            onPressed: () => Clipboard.setData(ClipboardData(text: p.trackingCode)),
          ),
        ]),
        Text(l.keepTrackingCode, style: QatraType.captionStyle),
        const SizedBox(height: 8),
        InfoLine(
            Icons.payments_outlined, '${l.total}: ${formatTndMillimes(p.totalMillimes)} ${l.tnd} · ${l.payOnPickup}'),
        InfoLine(Icons.place_outlined, p.pickup),
      ]),
      actions: [
        TextButton(
          onPressed: () {
            Navigator.pop(ctx);
            context.push('/track/${p.trackingCode}');
          },
          child: Text(l.trackOrder),
        ),
        FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('OK')),
      ],
    ),
  );
}
