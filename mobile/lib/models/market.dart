import 'product_type.dart';

/// "Where to sell" for one product, as computed by the backend. All indicative.
class WhereToSell {
  const WhereToSell({
    required this.product,
    required this.today,
    required this.soukPrices,
    required this.publicPrices,
    required this.trends,
    required this.advice,
    required this.calendar,
    this.surveyChannelPrices = const [],
  });

  final ProductType product;
  final String today;
  final List<SoukPrice> soukPrices;
  final List<PublicPrice> publicPrices;
  final SearchTrends? trends;
  final SellAdvice advice;
  final List<CalendarEntry> calendar;

  /// Field survey (§2.6): median price per litre of a channel, once 3 sales support it.
  final List<SurveyChannelPrice> surveyChannelPrices;

  SurveyChannelPrice? surveyPriceFor(String? channel) =>
      channel == null ? null : surveyChannelPrices.where((p) => p.channel == channel).firstOrNull;

  factory WhereToSell.fromJson(Map<String, dynamic> j) => WhereToSell(
        product: ProductType.fromCode(j['product_type'] as String),
        today: j['today'] as String,
        soukPrices: [for (final s in j['souk_prices'] as List) SoukPrice.fromJson(s as Map<String, dynamic>)],
        publicPrices: [for (final p in j['public_prices'] as List) PublicPrice.fromJson(p as Map<String, dynamic>)],
        trends: j['trends'] == null ? null : SearchTrends.fromJson(j['trends'] as Map<String, dynamic>),
        advice: SellAdvice.fromJson(j['advice'] as Map<String, dynamic>),
        calendar: [for (final c in j['calendar'] as List) CalendarEntry.fromJson(c as Map<String, dynamic>)],
        surveyChannelPrices: [
          for (final s in (j['survey_channel_prices'] as List?) ?? const [])
            SurveyChannelPrice.fromJson(s as Map<String, dynamic>)
        ],
      );
}

/// What surveyed producers said they sold at, through one channel (the form's
/// channel code: souk, intermediaire, patissier, magasin, diaspora…).
class SurveyChannelPrice {
  const SurveyChannelPrice({required this.channel, required this.medianPerLitreMillimes, required this.sales});
  final String channel;
  final int medianPerLitreMillimes;
  final int sales;

  factory SurveyChannelPrice.fromJson(Map<String, dynamic> j) => SurveyChannelPrice(
        channel: j['channel'] as String,
        medianPerLitreMillimes: j['median_per_litre_millimes'] as int,
        sales: j['sales'] as int,
      );
}

class SoukPrice {
  const SoukPrice({required this.market, required this.perLitreMillimes, required this.observations, required this.lastSeenOn});
  final String market;
  final int perLitreMillimes;
  final int observations;
  final String lastSeenOn;

  factory SoukPrice.fromJson(Map<String, dynamic> j) => SoukPrice(
        market: j['market_name'] as String,
        perLitreMillimes: j['price_per_litre_millimes'] as int,
        observations: j['observations'] as int,
        lastSeenOn: j['last_seen_on'] as String,
      );
}

enum PriceChannel { direct, fair, onlineShop, supermarket }

class PublicPrice {
  const PublicPrice({
    required this.channel,
    required this.medianPerLitreMillimes,
    required this.minPerLitreMillimes,
    required this.maxPerLitreMillimes,
    required this.observations,
    required this.fromYear,
    required this.toYear,
    required this.sources,
  });

  final PriceChannel channel;
  final int medianPerLitreMillimes;
  final int minPerLitreMillimes;
  final int maxPerLitreMillimes;
  final int observations;
  final int fromYear;
  final int toYear;
  final List<String> sources;

  static const _channels = {
    'direct': PriceChannel.direct,
    'fair': PriceChannel.fair,
    'online_shop': PriceChannel.onlineShop,
    'supermarket': PriceChannel.supermarket,
  };

  factory PublicPrice.fromJson(Map<String, dynamic> j) => PublicPrice(
        channel: _channels[j['channel']] ?? PriceChannel.direct,
        medianPerLitreMillimes: j['median_per_litre_millimes'] as int,
        minPerLitreMillimes: j['min_per_litre_millimes'] as int,
        maxPerLitreMillimes: j['max_per_litre_millimes'] as int,
        observations: j['observations'] as int,
        fromYear: j['from_year'] as int,
        toYear: j['to_year'] as int,
        sources: [for (final s in j['sources'] as List) s as String],
      );
}

class SearchTrends {
  const SearchTrends({required this.strongMonths, required this.topRegions, required this.from, required this.to, required this.source});
  final List<int> strongMonths;
  final List<String> topRegions;
  final String from;
  final String to;
  final String source;

  factory SearchTrends.fromJson(Map<String, dynamic> j) => SearchTrends(
        strongMonths: [for (final m in j['strong_months'] as List) m as int],
        topRegions: [for (final r in j['top_regions'] as List) r as String],
        from: (j['period'] as List)[0] as String,
        to: (j['period'] as List)[1] as String,
        source: j['source'] as String,
      );
}

enum AdviceKind { sellNow, keepSome, anyTime }

/// Sell now or keep some for later; [reason] says why.
class SellAdvice {
  const SellAdvice({required this.kind, required this.reason, this.event, this.days, this.month});
  final AdviceKind kind;
  final String reason; // peak_now | peak_soon | searched_now | searched_next_month | no_peak
  final CalendarEntry? event;
  final int? days;
  final int? month;

  factory SellAdvice.fromJson(Map<String, dynamic> j) => SellAdvice(
        kind: switch (j['kind']) { 'sell_now' => AdviceKind.sellNow, 'keep_some' => AdviceKind.keepSome, _ => AdviceKind.anyTime },
        reason: j['reason'] as String,
        event: j['event'] == null ? null : CalendarEntry.fromJson(j['event'] as Map<String, dynamic>),
        days: j['days'] as int?,
        month: j['month'] as int?,
      );
}

enum EventKind { souk, festival, fair, peak }

class CalendarEntry {
  const CalendarEntry({
    required this.nameAr,
    required this.nameFr,
    required this.nameEn,
    required this.kind,
    this.place,
    this.weekday,
    this.date,
    this.endsOn,
    this.note,
    required this.toConfirm,
    required this.recurring,
    this.citedBy,
  });

  final String nameAr;
  final String nameFr;
  final String nameEn;
  final EventKind kind;
  final String? place;
  final int? weekday; // ISO: 1 = Monday
  final String? date;
  final String? endsOn;
  final String? note;
  final bool toConfirm;
  final bool recurring;

  /// Souks from the field survey: how many surveyed producers named this souk and day.
  final int? citedBy;

  String name(String languageCode) => switch (languageCode) { 'fr' => nameFr, 'en' => nameEn, _ => nameAr };

  factory CalendarEntry.fromJson(Map<String, dynamic> j) => CalendarEntry(
        nameAr: j['name_ar'] as String,
        nameFr: j['name_fr'] as String,
        nameEn: j['name_en'] as String,
        kind: EventKind.values.firstWhere((k) => k.name == j['kind'], orElse: () => EventKind.festival),
        place: j['place'] as String?,
        weekday: j['weekday'] as int?,
        date: (j['date'] ?? j['starts_on']) as String?,
        endsOn: j['ends_on'] as String?,
        note: j['note'] as String?,
        toConfirm: j['to_confirm'] as bool? ?? true,
        recurring: j['recurring'] as bool? ?? false,
        citedBy: j['cited_by'] as int?,
      );
}

/// §2.6 price suggestion, computed by the backend. Every amount is in millimes.
class PriceSuggestion {
  const PriceSuggestion({
    required this.product,
    this.batchId,
    this.referencePerLitreMillimes,
    this.referenceObservations = 0,
    this.concentrated,
    this.peak,
    this.costPerLitreMillimes,
    this.floorPerLitreMillimes,
    this.bottles = const [],
  });

  final ProductType product;
  final String? batchId;

  /// Median of the souk prices of the last 7 days; null: no suggestion.
  final int? referencePerLitreMillimes;
  final int referenceObservations;

  /// +5 %: true/false for a batch when the product range is set; null otherwise.
  final bool? concentrated;

  /// +20 %: the demand peak under way.
  final CalendarEntry? peak;

  /// Set by the admin; null: no floor yet.
  final int? costPerLitreMillimes;
  final int? floorPerLitreMillimes;
  final List<BottlePrice> bottles;

  bool get available => referencePerLitreMillimes != null && bottles.isNotEmpty;

  factory PriceSuggestion.fromJson(Map<String, dynamic> j) {
    final ref = j['reference'] as Map<String, dynamic>?;
    final litre = j['per_litre'] as Map<String, dynamic>?;
    final peak = j['peak'] as Map<String, dynamic>?;
    return PriceSuggestion(
      product: ProductType.fromCode(j['product_type'] as String),
      batchId: j['batch_id'] as String?,
      referencePerLitreMillimes: ref?['median_per_litre_millimes'] as int?,
      referenceObservations: (ref?['observations'] as int?) ?? 0,
      concentrated: j['concentrated'] as bool?,
      peak: peak == null ? null : CalendarEntry.fromJson({...peak, 'kind': 'peak', 'to_confirm': true}),
      costPerLitreMillimes: j['cost_per_litre_millimes'] as int?,
      floorPerLitreMillimes: litre?['floor'] as int?,
      bottles: [for (final b in (j['per_bottle'] as List?) ?? const []) BottlePrice.fromJson(b as Map<String, dynamic>)],
    );
  }
}

class BottlePrice {
  const BottlePrice({required this.volumeMl, required this.low, required this.mid, required this.high});
  final int volumeMl;
  final int low;
  final int mid;
  final int high;

  factory BottlePrice.fromJson(Map<String, dynamic> j) => BottlePrice(
        volumeMl: j['volume_ml'] as int,
        low: j['low'] as int,
        mid: j['mid'] as int,
        high: j['high'] as int,
      );
}
