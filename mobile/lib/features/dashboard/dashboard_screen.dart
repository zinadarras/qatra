import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/dashboard.dart';
import '../../shared/widgets/big_number.dart';
import '../../shared/widgets/big_tile.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../../theme/product_style.dart';
import '../../models/product_type.dart';
import '../batches/widgets/batch_card.dart';
import 'dashboard_providers.dart';
import '../alerts/alert_banners.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';

class DashboardScreen extends ConsumerWidget {
  const DashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final async = ref.watch(dashboardProvider);
    return QatraScaffold(
      voiceKey: VoiceKeys.dashboard,
      showBack: false,
      title: context.l10n.appTitle,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(dashboardProvider)),
        data: (d) => RefreshIndicator(
          onRefresh: () => ref.refresh(dashboardProvider.future),
          child: _DashboardBody(d),
        ),
      ),
    );
  }
}

class _DashboardBody extends StatelessWidget {
  const _DashboardBody(this.d);
  final Dashboard d;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final products = d.byProduct.where((p) => p.batches > 0).toList();
    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 4, 20, 40),
      children: staggered([
        // Workshop header: a large title, like a native app's first screen.
        Padding(
          padding: const EdgeInsets.only(bottom: 20),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(d.workshop.name, style: const TextStyle(fontSize: 30, height: 1.25, fontWeight: FontWeight.w600)),
            if (d.workshop.publicLocality != null)
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Row(children: [
                  const Icon(Icons.place_rounded, size: 18, color: QatraColors.textMuted),
                  const SizedBox(width: 4),
                  Flexible(
                    child: Text(d.workshop.publicLocality!,
                        style: const TextStyle(fontSize: 16, color: QatraColors.textSecondary)),
                  ),
                ]),
              ),
          ]),
        ),

        // Main action.
        Hear.text('newBatch', child: _HeroAction(label: l.newBatch, onTap: () => context.push('/batches/new'))),
        const SizedBox(height: 16),

        // What needs her attention.
        const AlertBanners(),
        if (d.batchesToDecide > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: Hear.text('toDecide', child: _AttentionBanner(
              pictogram: Pictogram.scale,
              text: '${l.toDecide}: ${d.batchesToDecide}',
              onTap: () => context.push('/batches'),
            )),
          ),
        if (d.newOrders > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 10),
            child: _AttentionBanner(
                pictogram: Pictogram.parcel,
                text: '${l.newOrderArrived} (${d.newOrders})',
                onTap: () => context.push('/orders')),
          ),
        const SizedBox(height: 6),

        // Key numbers, one panel.
        Surface(
          padding: const EdgeInsets.symmetric(vertical: 18, horizontal: 4),
          child: IntrinsicHeight(
            child: Row(children: [
              Expanded(
                  child: _Stat(
                      pictogram: Pictogram.drop,
                      value: d.totalFloralWaterKg,
                      format: formatKg,
                      unit: l.kg,
                      spoken: Spoken.kilos(d.totalFloralWaterKg),
                      label: l.totalWater)),
              const VerticalDivider(width: 1),
              Expanded(
                  child: _Stat(
                      pictogram: Pictogram.still,
                      value: d.totalBatches.toDouble(),
                      format: _whole,
                      spoken: Spoken.batches(d.totalBatches),
                      label: l.batchesCount)),
              const VerticalDivider(width: 1),
              Expanded(
                  child: _Stat(
                      pictogram: Pictogram.bottle,
                      value: d.bottlesInStock.toDouble(),
                      format: _whole,
                      spoken: Spoken.bottles(d.bottlesInStock),
                      label: l.bottlesInStock)),
            ]),
          ),
        ),
        const SizedBox(height: 20),

        // Navigation.
        GridView.count(
          crossAxisCount: 3,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          mainAxisSpacing: 12,
          crossAxisSpacing: 12,
          childAspectRatio: 0.86,
          clipBehavior: Clip.none,
          children: [
            BigTile(voiceKey: VoiceKeys.history, 
                icon: const PictogramView(Pictogram.ledger), label: l.myBatches, onTap: () => context.push('/batches')),
            BigTile(voiceKey: VoiceKeys.stock, icon: const PictogramView(Pictogram.bottle), label: l.stock, onTap: () => context.push('/stock')),
            BigTile(voiceKey: VoiceKeys.souk, 
              icon: const PictogramView(Pictogram.stall),
              label: l.souk,
              highlighted: d.soukOpen,
              onTap: () => context.push('/souk'),
            ),
            BigTile(voiceKey: VoiceKeys.orders, 
              icon: const PictogramView(Pictogram.parcel),
              label: l.orders,
              badge: d.newOrders > 0 ? '${d.newOrders}' : null,
              onTap: () => context.push('/orders'),
            ),
            BigTile(voiceKey: VoiceKeys.earnings, 
                icon: const PictogramView(Pictogram.coins), label: l.earnings, onTap: () => context.push('/earnings')),
            BigTile(voiceKey: VoiceKeys.whereToSell, 
                icon: const PictogramView(Pictogram.compass),
                label: l.whereToSell,
                onTap: () => context.push('/where-to-sell')),
            BigTile(voiceKey: VoiceKeys.myShop, icon: const PictogramView(Pictogram.bag), label: l.myShop, onTap: () => context.push('/my-shop')),
            BigTile(voiceKey: VoiceKeys.workshop, 
                icon: const PictogramView(Pictogram.house), label: l.workshop, onTap: () => context.push('/workshop')),
            BigTile(voiceKey: VoiceKeys.orchard,
                icon: const Icon(Icons.park_outlined, size: 48), label: l.orchard, onTap: () => context.push('/orchard')),
          ],
        ),

        // Per product, one grouped panel.
        if (products.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 28),
            child: Surface(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Column(children: [
                for (var i = 0; i < products.length; i++) ...[
                  if (i > 0) const Divider(height: 1, indent: 60),
                  _ProductRow(products[i]),
                ],
              ]),
            ),
          ),

        // Recent.
        if (d.recentBatches.isNotEmpty) ...[
          Padding(
            padding: const EdgeInsets.only(top: 28, bottom: 10),
            child: Text(l.recent, style: QatraType.titleStyle),
          ),
          for (final b in d.recentBatches)
            Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: BatchCard(batch: b, onTap: () => context.push('/batches/${b.id}')),
            ),
        ] else
          Padding(
            padding: const EdgeInsets.only(top: 32),
            child: Column(children: [
              Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                for (final p in ProductType.values)
                  Padding(padding: const EdgeInsets.symmetric(horizontal: 6), child: ProductBadge(p, size: 56)),
              ]),
              const SizedBox(height: 12),
              Text(l.noBatchesHint,
                  textAlign: TextAlign.center,
                  style: const TextStyle(fontSize: 17, color: QatraColors.textSecondary)),
            ]),
          ),
      ]),
    );
  }
}

String _whole(double v) => '${v.round()}';

/// The one big action: deep green, with depth, inviting a press.
class _HeroAction extends StatelessWidget {
  const _HeroAction({required this.label, required this.onTap});
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
        onTap: onTap,
        scale: 0.975,
        child: Container(
          constraints: const BoxConstraints(minHeight: 108),
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(24),
            gradient: const LinearGradient(
              begin: AlignmentDirectional.topStart,
              end: AlignmentDirectional.bottomEnd,
              colors: [Color(0xFF2A7148), QatraColors.green, QatraColors.greenDeep],
              stops: [0, 0.45, 1],
            ),
            boxShadow: QatraShadows.lifted,
          ),
          child: Row(children: [
            Container(
              width: 68,
              height: 68,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: Colors.white.withOpacity(0.14), shape: BoxShape.circle),
              child: const PictogramView(Pictogram.still, size: 46, color: Colors.white),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Text(label,
                  style: const TextStyle(fontSize: 24, height: 1.3, fontWeight: FontWeight.w600, color: Colors.white)),
            ),
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(color: Colors.white.withOpacity(0.16), shape: BoxShape.circle),
              child: const Icon(Icons.add_rounded, color: Colors.white, size: 28),
            ),
          ]),
        ),
      );
}

class _AttentionBanner extends StatelessWidget {
  const _AttentionBanner({required this.pictogram, required this.text, required this.onTap});
  final Pictogram pictogram;
  final String text;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Pressable(
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: QatraColors.warningLight,
            borderRadius: BorderRadius.circular(QatraSizes.radius),
          ),
          child: Row(children: [
            Container(
              width: 48,
              height: 48,
              alignment: Alignment.center,
              decoration: const BoxDecoration(color: QatraColors.card, shape: BoxShape.circle),
              child: PictogramView(pictogram, size: 32, color: QatraColors.warning),
            ),
            const SizedBox(width: 12),
            Expanded(child: Text(text, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600))),
            const Icon(Icons.arrow_forward_ios_rounded, size: 18, color: QatraColors.warning),
          ]),
        ),
      );
}

class _Stat extends StatelessWidget {
  const _Stat({
    required this.pictogram,
    required this.value,
    required this.format,
    required this.label,
    required this.spoken,
    this.unit,
  });
  final List<String> spoken;
  final Pictogram pictogram;
  final double value;
  final String Function(double) format;
  final String? unit;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Hear.value(spoken, child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6),
      child: Column(children: [
        PictogramView(pictogram, size: 28, color: QatraColors.green),
        const SizedBox(height: 6),
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Row(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [
            CountUp(
              value: value,
              format: format,
              style: const TextStyle(
                  fontSize: 30, height: 1.2, fontWeight: FontWeight.w600, fontFeatures: [FontFeature.tabularFigures()]),
            ),
            if (unit != null) ...[
              const SizedBox(width: 4),
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Text(unit!, style: const TextStyle(fontSize: 14, color: QatraColors.textSecondary)),
              ),
            ],
          ]),
        ),
        FittedBox(
          fit: BoxFit.scaleDown,
          child: Text(label,
              textAlign: TextAlign.center, style: const TextStyle(fontSize: 14, color: QatraColors.textSecondary)),
        ),
      ]),
    ));
  }
}

class _ProductRow extends StatelessWidget {
  const _ProductRow(this.p);
  final ProductStats p;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final s = ProductStyle.of(p.productType);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(children: [
        ProductBadge(p.productType, size: 44),
        const SizedBox(width: 14),
        Expanded(
          child: Text(productName(context, p.productType),
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
        ),
        Hear.value(Spoken.kilos(p.floralWaterKg), child: BigNumber(value: formatKg(p.floralWaterKg), unit: l.kg, size: 22)),
        if (p.avgRatio != null) ...[
          const SizedBox(width: 14),
          Directionality(
            textDirection: TextDirection.ltr,
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              BottleGauge(level: p.avgRatio!, color: s.color, height: 26),
              const SizedBox(width: 4),
              Hear.value(Spoken.ratio(p.avgRatio!),
                  child: Text(formatRatio(p.avgRatio!),
                      style: const TextStyle(fontSize: 14, color: QatraColors.textSecondary))),
            ]),
          ),
        ],
      ]),
    );
  }
}
