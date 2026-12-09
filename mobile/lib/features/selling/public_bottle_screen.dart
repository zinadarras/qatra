import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/selling.dart';
import '../../shared/widgets/count_stepper.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../shared/widgets/ratio_display.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import '../../services/providers.dart';
import 'selling_providers.dart';
import '../../shared/widgets/hear.dart';
import 'widgets/sell_section.dart' show showApiError;

/// Page opened by a buyer who scans a bottle's QR. No login, no private data.
class PublicBottleScreen extends ConsumerWidget {
  const PublicBottleScreen({super.key, required this.token});
  final String token;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final async = ref.watch(publicBottleProvider(token));
    return QatraScaffold(
      voiceKey: VoiceKeys.publicBottle,
      showBack: false,
      title: l.appTitle,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const SoftCircle(
                size: 132,
                color: QatraColors.raised,
                child: PictogramView(Pictogram.bottle, size: 76, color: QatraColors.textSecondary)),
            const SizedBox(height: 20),
            Text(e is ApiException && e.status == 404 ? l.bottleNotFound : l.genericError,
                style: const TextStyle(fontSize: 20)),
          ]),
        ),
        data: (b) => _Page(token: token, b: b),
      ),
    );
  }
}

class _Page extends StatelessWidget {
  const _Page({required this.token, required this.b});
  final String token;
  final PublicBottle b;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final s = ProductStyle.of(b.productType);
    Widget row(Widget lead, String? label, String value) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 12),
          child: Row(children: [
            ConstrainedBox(constraints: const BoxConstraints(minWidth: 28), child: Center(child: lead)),
            const SizedBox(width: 12),
            if (label != null) Text('$label: ', style: const TextStyle(fontSize: 16, color: QatraColors.textSecondary)),
            Flexible(child: Text(value, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
          ]),
        );
    Icon icon(IconData i) => Icon(i, color: QatraColors.green, size: 22);
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
      children: staggered([
        PageHeader(
          visual: ProductBadge(b.productType, size: 104),
          title: productName(context, b.productType),
          subtitle: Text('${b.volumeMl} ${l.ml}', textDirection: TextDirection.ltr),
        ),
        // The ratio, on a wash of the product's colour.
        Container(
          padding: const EdgeInsets.fromLTRB(16, 24, 16, 20),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(24),
            gradient: LinearGradient(
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
              colors: [s.tint, Color.alphaBlend(s.tint.withOpacity(0.35), QatraColors.card)],
            ),
            boxShadow: QatraShadows.soft,
          ),
          child: Center(child: RatioDisplay(ratio: b.ratio, color: s.color)),
        ),
        const SizedBox(height: 16),
        GroupedPanel(indent: 40, children: [
          row(icon(Icons.calendar_today_outlined), l.distilledOn, formatDate(b.distilledOn)),
          if (b.locality != null) row(icon(Icons.place_outlined), l.origin, b.locality!),
          // The still box's own weighing carries the قطرة mark.
          row(b.measuredByBox ? const QatraMark() : icon(Icons.back_hand_outlined), null,
              b.measuredByBox ? l.weighedAtStill : l.declaredByProducer),
          row(icon(Icons.tag_rounded), null, b.bottleCode),
        ]),
        const SizedBox(height: 16),
        if (b.canPreorder) _PreorderForm(token: token),
      ]),
    );
  }
}

class _PreorderForm extends ConsumerStatefulWidget {
  const _PreorderForm({required this.token});
  final String token;

  @override
  ConsumerState<_PreorderForm> createState() => _PreorderFormState();
}

class _PreorderFormState extends ConsumerState<_PreorderForm> {
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _pickup = TextEditingController();
  int _qty = 1;
  bool _busy = false;
  bool _sent = false;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _pickup.dispose();
    super.dispose();
  }

  bool get _valid => _name.text.trim().length >= 2 && RegExp(r'^\+?[0-9 ]{6,20}$').hasMatch(_phone.text.trim());

  Future<void> _send() async {
    setState(() => _busy = true);
    try {
      await ref.read(sellingRepositoryProvider).preorder(widget.token,
          quantity: _qty, name: _name.text.trim(), phone: _phone.text.trim(), pickup: _pickup.text.trim());
      if (mounted) setState(() => _sent = true);
    } on ApiException catch (e) {
      if (mounted) showApiError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    if (_sent) {
      return Entrance(
        child: Surface(
          color: QatraColors.greenLight,
          padding: const EdgeInsets.all(20),
          child: Column(children: [
            const SoftCircle(size: 72, color: QatraColors.card, child: Icon(Icons.check_rounded, size: 44, color: QatraColors.green)),
            const SizedBox(height: 12),
            Text(l.orderSent, textAlign: TextAlign.center, style: const TextStyle(fontSize: 20)),
          ]),
        ),
      );
    }
    InputDecoration deco(String label, IconData icon) => InputDecoration(labelText: label, prefixIcon: Icon(icon));
    return Surface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(l.orderAgain, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600)),
          Text(l.payOnPickup, style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary)),
          const SizedBox(height: 12),
          Center(
              child: CountStepper(value: _qty, min: 1, max: 50, size: 52, onChanged: (v) => setState(() => _qty = v))),
          const SizedBox(height: 12),
          TextField(
              controller: _name, decoration: deco(l.yourName, Icons.person_rounded), onChanged: (_) => setState(() {})),
          const SizedBox(height: 8),
          TextField(
            controller: _phone,
            keyboardType: TextInputType.phone,
            textDirection: TextDirection.ltr,
            decoration: deco(l.yourPhone, Icons.phone_rounded),
            onChanged: (_) => setState(() {}),
          ),
          const SizedBox(height: 8),
          TextField(controller: _pickup, decoration: deco(l.pickupPlace, Icons.storefront_outlined)),
          const SizedBox(height: 16),
          SizedBox(
            height: 64,
            child: Hear.text('send', child: FilledButton.icon(
              onPressed: _busy || !_valid ? null : _send,
              icon: const Icon(Icons.send_rounded),
              label: Text(l.send, style: const TextStyle(fontSize: 20)),
            )),
          ),
        ]),
    );
  }
}
