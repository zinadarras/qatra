import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_exception.dart';
import '../../core/util/format.dart';
import '../../core/util/tunisia_names.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/market.dart';
import '../../models/product_type.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/info_line.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/product_segments.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../shared/widgets/speaker_button.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../selling/widgets/sell_section.dart' show bottleSizesMl, showApiError;
import 'market_providers.dart';
import 'widgets/price_suggestion_card.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';

/// وين نبيع: where and when to sell one product, from real prices (souk
/// reports, closed souk days, published prices) and the demand calendar.
/// The backend computes everything; every figure is indicative.
class WhereToSellScreen extends ConsumerStatefulWidget {
  const WhereToSellScreen({super.key});

  @override
  ConsumerState<WhereToSellScreen> createState() => _WhereToSellScreenState();
}

class _WhereToSellScreenState extends ConsumerState<WhereToSellScreen> {
  ProductType _product = ProductType.zhar;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final async = ref.watch(whereToSellProvider(_product));
    return QatraScaffold(
      voiceKey: VoiceKeys.whereToSell,
      title: l.whereToSell,
      body: Column(children: [
        ProductSegments(selected: _product, onSelect: (p) => setState(() => _product = p ?? _product)),
        Expanded(
          child: async.when(
            loading: () => const QatraLoading(),
            error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(whereToSellProvider(_product))),
            data: (w) => ListView(
              padding: const EdgeInsets.fromLTRB(20, 4, 20, 40),
              children: staggered([
                _AdviceCard(w.advice),
                const SizedBox(height: 16),
                PriceSuggestionCard(product: w.product),
                const SizedBox(height: 16),
                _SoukPrices(w),
                const SizedBox(height: 16),
                if (w.publicPrices.isNotEmpty) ...[_PublicPrices(w.publicPrices), const SizedBox(height: 16)],
                if (w.trends != null) ...[_Trends(w.trends!), const SizedBox(height: 16)],
                _Outlets(w),
                const SizedBox(height: 16),
                _Calendar(w.calendar),
              ]),
            ),
          ),
        ),
      ]),
    );
  }
}

String _lang(BuildContext context) => Localizations.localeOf(context).languageCode;

class _Section extends StatelessWidget {
  const _Section({required this.icon, required this.title, required this.children});
  final IconData icon;
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Surface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            SoftCircle(size: 40, child: Icon(icon, size: 22, color: QatraColors.green)),
            const SizedBox(width: 12),
            Expanded(child: Text(title, style: QatraType.titleStyle)),
          ]),
          const SizedBox(height: 12),
          ...children,
        ]),
      );
}

class _Hint extends StatelessWidget {
  const _Hint(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Text(text, style: QatraType.captionStyle.copyWith(fontSize: 14));
}

// ---------------------------------------------------------------------------
// Advice: sell now / keep some / at her pace
// ---------------------------------------------------------------------------
class _AdviceCard extends StatelessWidget {
  const _AdviceCard(this.a);
  final SellAdvice a;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final lang = _lang(context);
    final (pictogram, title, voice) = switch (a.kind) {
      AdviceKind.sellNow => (Pictogram.stall, l.adviceSellNow, VoiceKeys.adviceSellNow),
      AdviceKind.keepSome => (Pictogram.bottle, l.adviceKeepSome, VoiceKeys.adviceKeepSome),
      AdviceKind.anyTime => (Pictogram.basket, l.adviceAnyTime, VoiceKeys.adviceAnyTime),
    };
    final urgent = a.kind == AdviceKind.sellNow;
    final event = a.event?.name(lang) ?? '';
    final reason = switch (a.reason) {
      'peak_now' => l.adviceReasonPeakNow(event),
      'peak_soon' => l.adviceReasonPeakSoon(event, a.days ?? 0),
      'searched_now' => l.adviceReasonSearchedNow,
      'searched_next_month' => l.adviceReasonSearchedNext(a.month == null ? '' : monthName(a.month!, lang)),
      _ => l.adviceReasonNone,
    };
    return Surface(
      color: urgent ? QatraColors.greenLight : QatraColors.card,
      child: Row(children: [
          SoftCircle(
            size: 64,
            color: urgent ? QatraColors.card : QatraColors.greenLight,
            child: PictogramView(pictogram, size: 40, color: QatraColors.green),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: QatraType.titleStyle.copyWith(color: urgent ? QatraColors.green : QatraColors.text)),
              const SizedBox(height: 4),
              Text(reason, style: const TextStyle(fontSize: 17)),
              const SizedBox(height: 4),
              _Hint(l.indicativeAdvice),
            ]),
          ),
          SpeakerButton(voiceKey: voice),
        ]),
    );
  }
}

// ---------------------------------------------------------------------------
// Souk prices + "I saw a price"
// ---------------------------------------------------------------------------
class _SoukPrices extends ConsumerWidget {
  const _SoukPrices(this.w);
  final WhereToSell w;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final prices = w.soukPrices;
    final top = prices.isEmpty ? 1 : prices.first.perLitreMillimes;
    return _Section(icon: Icons.storefront_outlined, title: l.soukPrices, children: [
      if (prices.isEmpty)
        Text(l.noSoukPrices, style: const TextStyle(fontSize: 17))
      else ...[
        _Hint(l.soukPricesHint),
        const SizedBox(height: 8),
        for (final (i, s) in prices.indexed)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Row(children: [
                Expanded(
                  child: Text.rich(TextSpan(children: [
                    TextSpan(text: s.market, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                    if (i == 0 && prices.length > 1) ...[
                      const TextSpan(text: '  '),
                      const WidgetSpan(
                        alignment: PlaceholderAlignment.middle,
                        child: Icon(Icons.star_rounded, size: 18, color: QatraColors.green),
                      ),
                      TextSpan(text: ' ${l.best}', style: const TextStyle(fontSize: 15, color: QatraColors.green)),
                    ],
                  ])),
                ),
                Hear.value(Spoken.money(s.perLitreMillimes),
                    child: Text('${formatTndMillimes(s.perLitreMillimes)} ${l.tnd}',
                        textDirection: TextDirection.ltr,
                        style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600))),
              ]),
              const SizedBox(height: 4),
              // Bars grow to their price when the screen opens.
              ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: TweenAnimationBuilder<double>(
                  tween: Tween(begin: 0, end: s.perLitreMillimes / top),
                  duration: QatraMotion.reduced(context) ? Duration.zero : const Duration(milliseconds: 900),
                  curve: QatraMotion.ease,
                  builder: (_, v, __) => LinearProgressIndicator(
                    value: v,
                    minHeight: 8,
                    color: i == 0 ? QatraColors.green : QatraColors.green.withOpacity(0.45),
                    backgroundColor: QatraColors.raised,
                  ),
                ),
              ),
              _Hint('${l.perLitre} · ${l.seenTimes(s.observations)} · ${formatDate(s.lastSeenOn)}'),
            ]),
          ),
      ],
      const SizedBox(height: 8),
      Hear.text('iSawAPrice', child: OutlinedButton.icon(
        onPressed: () => _report(context, ref),
        icon: const Icon(Icons.add_comment_rounded, size: 28),
        label: Text(l.iSawAPrice, style: const TextStyle(fontSize: 17)),
      )),
    ]);
  }

  Future<void> _report(BuildContext context, WidgetRef ref) async {
    final r = await showModalBottomSheet<_PriceReport>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => _ReportSheet(product: w.product),
    );
    if (r == null || !context.mounted) return;
    try {
      await ref.read(reportPriceProvider)(
          product: w.product, market: r.market, volumeMl: r.volumeMl, priceTnd: r.priceTnd);
      if (context.mounted) {
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(context.l10n.priceSaved, style: const TextStyle(fontSize: 17))));
      }
    } on ApiException catch (e) {
      if (context.mounted) showApiError(context, e);
    }
  }
}

class _PriceReport {
  const _PriceReport(this.market, this.volumeMl, this.priceTnd);
  final String market;
  final int volumeMl;
  final double priceTnd;
}

class _ReportSheet extends StatefulWidget {
  const _ReportSheet({required this.product});
  final ProductType product;

  @override
  State<_ReportSheet> createState() => _ReportSheetState();
}

class _ReportSheetState extends State<_ReportSheet> {
  final _market = TextEditingController();
  final _price = TextEditingController();
  int _volume = 500;

  @override
  void dispose() {
    _market.dispose();
    _price.dispose();
    super.dispose();
  }

  double? get _priceValue => double.tryParse(_price.text.replaceAll(',', '.'));
  bool get _ok => _market.text.trim().length >= 2 && (_priceValue ?? 0) > 0;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, MediaQuery.viewInsetsOf(context).bottom + 20),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          ProductBadge(widget.product, size: 44),
          const SizedBox(width: 12),
          Expanded(child: Text(l.iSawAPrice, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600))),
        ]),
        const SizedBox(height: 16),
        TextField(
          controller: _market,
          decoration: InputDecoration(labelText: l.whichSouk, prefixIcon: const Icon(Icons.storefront_outlined)),
          style: const TextStyle(fontSize: 20),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 16),
        Text(l.bottleSize, style: const TextStyle(fontSize: 17)),
        const SizedBox(height: 8),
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
        const SizedBox(height: 16),
        TextField(
          controller: _price,
          keyboardType: const TextInputType.numberWithOptions(decimal: true),
          decoration: InputDecoration(labelText: l.pricePerBottle, suffixText: l.tnd),
          style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 20),
        Hear.text('send', child: FilledButton.icon(
          onPressed:
              _ok ? () => Navigator.pop(context, _PriceReport(_market.text.trim(), _volume, _priceValue!)) : null,
          icon: const Icon(Icons.send_rounded, size: 28),
          label: Text(l.send, style: const TextStyle(fontSize: 20)),
        )),
      ]),
    );
  }
}

// ---------------------------------------------------------------------------
// Published prices
// ---------------------------------------------------------------------------
class _PublicPrices extends StatelessWidget {
  const _PublicPrices(this.prices);
  final List<PublicPrice> prices;

  static String channelName(AppLocalizations l, PriceChannel c) => switch (c) {
        PriceChannel.direct => l.channelDirect,
        PriceChannel.fair => l.channelFair,
        PriceChannel.onlineShop => l.channelOnlineShop,
        PriceChannel.supermarket => l.channelSupermarket,
      };

  static const _icon = {
    PriceChannel.direct: Icons.shopping_basket_outlined,
    PriceChannel.fair: Icons.festival_outlined,
    PriceChannel.onlineShop: Icons.phone_iphone_rounded,
    PriceChannel.supermarket: Icons.local_grocery_store_outlined,
  };

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return _Section(icon: Icons.lightbulb_outline_rounded, title: l.publicPrices, children: [
      _Hint(l.publicPricesHint),
      for (final p in prices)
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(_icon[p.channel], size: 28, color: QatraColors.textSecondary),
          title: Text(channelName(l, p.channel), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
          subtitle: Text(
            '${formatTndMillimes(p.minPerLitreMillimes)}–${formatTndMillimes(p.maxPerLitreMillimes)} · '
            '${l.pricesCount(p.observations)} · ${p.fromYear == p.toYear ? '${p.toYear}' : '${p.fromYear}–${p.toYear}'}',
            style: QatraType.captionStyle,
          ),
          trailing: Hear.value(Spoken.money(p.medianPerLitreMillimes),
              child: Text('${formatTndMillimes(p.medianPerLitreMillimes)} ${l.tnd}',
                  textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w600))),
        ),
      _Hint('${l.perLitre} · ${prices.expand((p) => p.sources).toSet().join(', ')}'),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Online search trends
// ---------------------------------------------------------------------------
class _Trends extends StatelessWidget {
  const _Trends(this.t);
  final SearchTrends t;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final lang = _lang(context);
    return _Section(icon: Icons.search_rounded, title: l.searchTrends, children: [
      if (t.strongMonths.isNotEmpty)
        InfoLine(Icons.calendar_month_outlined,
            '${l.strongMonths}: ${t.strongMonths.map((m) => monthName(m, lang)).join('، ')}'),
      if (t.topRegions.isNotEmpty)
        InfoLine(
            Icons.place_outlined, '${l.topRegions}: ${t.topRegions.map((r) => governorateName(r, lang)).join('، ')}'),
      const SizedBox(height: 4),
      _Hint('${t.source} · ${t.from.substring(0, 7)} – ${t.to.substring(0, 7)}'),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Other places to sell (advice from the reference implementation)
// ---------------------------------------------------------------------------
class _Outlets extends StatelessWidget {
  const _Outlets(this.w);
  final WhereToSell w;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    // The last field is the survey form's channel (null: the form does not ask about it).
    final outlets = [
      (Icons.storefront_outlined, l.outletSouk, l.outletSoukAdvice, VoiceKeys.outletSouk, 'souk'),
      (Icons.handshake_outlined, l.outletMiddleman, l.outletMiddlemanAdvice, VoiceKeys.outletMiddleman, 'intermediaire'),
      (Icons.cake_outlined, l.outletPastry, l.outletPastryAdvice, VoiceKeys.outletPastry, 'patissier'),
      (Icons.spa_outlined, l.outletHerbalist, l.outletHerbalistAdvice, VoiceKeys.outletHerbalist, 'magasin'),
      (Icons.hotel_outlined, l.outletHotel, l.outletHotelAdvice, VoiceKeys.outletHotel, null),
      (Icons.flight_outlined, l.outletDiaspora, l.outletDiasporaAdvice, VoiceKeys.outletDiaspora, 'diaspora'),
      (Icons.local_florist_outlined, l.outletNeroli, l.outletNeroliAdvice, VoiceKeys.outletNeroli, null),
    ];
    return _Section(icon: Icons.explore_outlined, title: l.otherOutlets, children: [
      for (final (icon, name, advice, voice, channel) in outlets)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Padding(
                padding: const EdgeInsets.only(top: 4), child: Icon(icon, size: 28, color: QatraColors.textSecondary)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(name, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
                Text(advice, style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary)),
                if (w.surveyPriceFor(channel) case final p?) _SurveyPrice(p),
              ]),
            ),
            SpeakerButton(voiceKey: voice),
          ]),
        ),
    ]);
  }
}

/// What surveyed producers sold at through this channel: shown once 3 sales support it (§2.6).
class _SurveyPrice extends StatelessWidget {
  const _SurveyPrice(this.p);
  final SurveyChannelPrice p;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Hear.value(
        ['label_survey_price', ...Spoken.money(p.medianPerLitreMillimes)],
        child: Wrap(crossAxisAlignment: WrapCrossAlignment.center, spacing: 8, runSpacing: 2, children: [
          Text('${l.surveyPrice}:', style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary)),
          Text('${formatTndMillimes(p.medianPerLitreMillimes)} ${l.tnd}',
              textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600)),
          Text('${l.perLitre} · ${l.surveySales(p.sales)}', style: QatraType.captionStyle),
        ]),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------
class _Calendar extends StatelessWidget {
  const _Calendar(this.entries);
  final List<CalendarEntry> entries;

  static const _icon = {
    EventKind.souk: Icons.storefront_outlined,
    EventKind.festival: Icons.celebration_outlined,
    EventKind.fair: Icons.festival_outlined,
    EventKind.peak: Icons.trending_up_rounded,
  };

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final lang = _lang(context);
    return _Section(icon: Icons.calendar_month_outlined, title: l.calendar, children: [
      if (entries.isEmpty) Text(l.noEvents, style: const TextStyle(fontSize: 17)),
      for (final e in entries)
        ListTile(
          contentPadding: EdgeInsets.zero,
          leading: Icon(_icon[e.kind], size: 28, color: QatraColors.textSecondary),
          title: Text([e.name(lang), if (e.place != null) e.place!].join(' · '),
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
          subtitle: Text(
            [
              if (e.recurring && e.weekday != null)
                l.everyWeekday(weekdayName(e.weekday!, lang))
              else if (e.date != null)
                [dayMonth(e.date!, lang), if (e.endsOn != null && e.endsOn != e.date) dayMonth(e.endsOn!, lang)]
                    .join(' – ')
              else
                l.noDate,
              if (e.kind == EventKind.peak) l.highDemand,
              if (e.citedBy != null) l.citedByProducers(e.citedBy!),
              if (e.toConfirm) l.dateToConfirm,
            ].join(' · '),
            style: QatraType.captionStyle,
          ),
        ),
    ]);
  }
}
