import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/product_type.dart';
import '../../models/shop.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/info_line.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/product_segments.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import '../selling/widgets/sell_section.dart' show bottleSizesMl, showApiError;
import 'shop_providers.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';

/// متجري: what she offers in the online shop. She sets the price and where to
/// collect; how many bottles are available is computed from the bottles she
/// decided to sell (nothing is listed without her explicit decision).
class MyShopScreen extends ConsumerWidget {
  const MyShopScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final async = ref.watch(myOffersProvider);
    return QatraScaffold(
      voiceKey: VoiceKeys.myShop,
      title: l.myShop,
      bottom: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
        child: SizedBox(
          height: 64,
          child: Hear.text('addOffer', child: FilledButton.icon(
            onPressed: () => _edit(context, ref, null),
            icon: const Icon(Icons.add_business_rounded, size: 32),
            label: Text(l.addOffer, style: const TextStyle(fontSize: 20)),
          )),
        ),
      ),
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(myOffersProvider)),
        data: (offers) => offers.isEmpty
            ? EmptyState(pictogram: Pictogram.bag, title: l.noOffers, voiceKey: VoiceKeys.emptyOffers)
            : ListView(
                padding: const EdgeInsets.fromLTRB(20, 8, 20, 24),
                children: staggered([
                  Padding(
                    padding: const EdgeInsets.fromLTRB(4, 0, 4, 14),
                    child: Text(l.myShopHint, style: QatraType.captionStyle),
                  ),
                  for (final o in offers)
                    Padding(
                        padding: const EdgeInsets.only(bottom: 12),
                        child: _OfferCard(o, onEdit: () => _edit(context, ref, o))),
                ]),
              ),
      ),
    );
  }

  Future<void> _edit(BuildContext context, WidgetRef ref, ShopOffer? existing) async {
    final r = await showModalBottomSheet<_OfferForm>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _OfferSheet(existing: existing),
    );
    if (r == null || !context.mounted) return;
    try {
      final actions = ref.read(shopActionsProvider);
      if (existing == null) {
        await actions.createOffer(product: r.product, volumeMl: r.volumeMl, priceTnd: r.priceTnd, pickup: r.pickup);
      } else {
        await actions.updateOffer(existing.id, priceTnd: r.priceTnd, pickup: r.pickup);
      }
    } on ApiException catch (e) {
      if (context.mounted) showApiError(context, e);
    }
  }
}

class _OfferCard extends ConsumerWidget {
  const _OfferCard(this.o, {required this.onEdit});
  final ShopOffer o;
  final VoidCallback onEdit;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    return AnimatedOpacity(
      duration: QatraMotion.normal,
      opacity: o.active ? 1 : 0.6,
      child: Surface(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            ProductBadge(o.product, size: 52),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(productName(context, o.product), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                Text('${o.volumeMl} ${l.ml}',
                    textDirection: TextDirection.ltr,
                    style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary)),
              ]),
            ),
            Hear.value(Spoken.money(o.priceMillimes),
                child: Text('${formatTndMillimes(o.priceMillimes)} ${l.tnd}',
                    textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600))),
          ]),
          const SizedBox(height: 10),
          InfoLine(Icons.place_outlined, o.pickup),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 6, children: [
            _Tag(
              icon: Icons.inventory_2_outlined,
              text: l.availableCount(o.available),
              on: o.available > 0,
            ),
            if (o.waitingOrders > 0)
              _Tag(icon: Icons.schedule_rounded, text: l.waitingCount(o.waitingOrders), on: false),
          ]),
          if (o.readyBottles == 0) ...[
            const SizedBox(height: 6),
            InfoLine(Icons.info_outline_rounded, l.noBottlesForOffer, color: QatraColors.warning),
          ],
          const Divider(height: 20),
          Row(children: [
            Expanded(
              child: SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                activeColor: QatraColors.green,
                title: Text(l.shownInShop, style: const TextStyle(fontSize: 17)),
                value: o.active,
                onChanged: (v) async {
                  try {
                    await ref.read(shopActionsProvider).updateOffer(o.id, active: v);
                  } on ApiException catch (e) {
                    if (context.mounted) showApiError(context, e);
                  }
                },
              ),
            ),
            const SizedBox(width: 8),
            IconButton(
              tooltip: l.editOffer,
              iconSize: 26,
              style: IconButton.styleFrom(backgroundColor: QatraColors.greenLight, minimumSize: const Size(48, 48)),
              color: QatraColors.green,
              onPressed: onEdit,
              icon: const Icon(Icons.edit_rounded),
            ),
          ]),
        ]),
      ),
    );
  }
}

/// A small rounded tag: green when there is something, grey otherwise.
class _Tag extends StatelessWidget {
  const _Tag({required this.icon, required this.text, required this.on});
  final IconData icon;
  final String text;
  final bool on;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(
          color: on ? QatraColors.greenLight : QatraColors.raised,
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          Icon(icon, size: 16, color: on ? QatraColors.green : QatraColors.textSecondary),
          const SizedBox(width: 6),
          Text(text,
              style: TextStyle(
                  fontSize: 14, fontWeight: FontWeight.w600, color: on ? QatraColors.green : QatraColors.textSecondary)),
        ]),
      );
}

class _OfferForm {
  const _OfferForm(this.product, this.volumeMl, this.priceTnd, this.pickup);
  final ProductType product;
  final int volumeMl;
  final double priceTnd;
  final String pickup;
}

/// New offer (product, size, price, pickup) or change of price and pickup.
class _OfferSheet extends StatefulWidget {
  const _OfferSheet({this.existing});
  final ShopOffer? existing;

  @override
  State<_OfferSheet> createState() => _OfferSheetState();
}

class _OfferSheetState extends State<_OfferSheet> {
  late ProductType _product = widget.existing?.product ?? ProductType.zhar;
  late int _volume = widget.existing?.volumeMl ?? 500;
  late final _price =
      TextEditingController(text: widget.existing == null ? '' : formatTndMillimes(widget.existing!.priceMillimes));
  late final _pickup = TextEditingController(text: widget.existing?.pickup ?? '');

  @override
  void dispose() {
    _price.dispose();
    _pickup.dispose();
    super.dispose();
  }

  double? get _priceValue => double.tryParse(_price.text.replaceAll(',', '.'));
  bool get _ok => (_priceValue ?? 0) > 0 && _pickup.text.trim().length >= 2;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final isNew = widget.existing == null;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 20),
      child: SingleChildScrollView(
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(isNew ? l.addOffer : l.myShop, style: QatraType.titleStyle),
          const SizedBox(height: 12),
          if (isNew) ...[
            ProductSegments(selected: _product, onSelect: (p) => setState(() => _product = p ?? _product)),
            const SizedBox(height: 12),
            Wrap(alignment: WrapAlignment.center, spacing: 8, children: [
              for (final v in bottleSizesMl)
                ChoiceChip(
                  label: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
                    child: Text('$v ${l.ml}', style: const TextStyle(fontSize: 17)),
                  ),
                  selected: _volume == v,
                  onSelected: (_) => setState(() => _volume = v),
                ),
            ]),
          ] else
            Row(children: [
              ProductBadge(_product, size: 44),
              const SizedBox(width: 12),
              Text('${productName(context, _product)} · $_volume ${l.ml}', style: const TextStyle(fontSize: 17)),
            ]),
          const SizedBox(height: 16),
          TextField(
            controller: _price,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(labelText: l.pricePerBottle, suffixText: l.tnd),
            style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _pickup,
            decoration: InputDecoration(
                labelText: l.pickup, hintText: l.pickupHint, prefixIcon: const Icon(Icons.place_outlined)),
            style: const TextStyle(fontSize: 17),
            maxLength: 120,
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          Hear.text('save', child: FilledButton.icon(
            onPressed: _ok
                ? () => Navigator.pop(context, _OfferForm(_product, _volume, _priceValue!, _pickup.text.trim()))
                : null,
            icon: const Icon(Icons.check_rounded, size: 28),
            label: Text(l.save, style: const TextStyle(fontSize: 20)),
          )),
        ]),
      ),
    );
  }
}
