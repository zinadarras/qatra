import 'product_type.dart';

double _d(Object? v) => (v as num).toDouble();

/// A labelled bottle. [publicUrl] is what its QR code encodes.
class Bottle {
  const Bottle({
    required this.id,
    required this.bottleCode,
    required this.volumeMl,
    required this.status,
    required this.publicUrl,
    required this.scans,
  });

  final String id;
  final String bottleCode;
  final int volumeMl;
  final String status; // in_stock | at_souk | reserved | sold | withdrawn
  final String publicUrl;
  final int scans;

  factory Bottle.fromJson(Map<String, dynamic> j) => Bottle(
        id: j['id'] as String,
        bottleCode: j['bottle_code'] as String,
        volumeMl: j['volume_ml'] as int,
        status: j['status'] as String,
        publicUrl: j['public_url'] as String,
        scans: j['scans'] as int,
      );
}

class BatchBottles {
  const BatchBottles({required this.bottles, this.availableMl});
  final List<Bottle> bottles;

  /// floral water still free for new bottles (null while the batch is not complete)
  final int? availableMl;

  factory BatchBottles.fromJson(Map<String, dynamic> j) => BatchBottles(
        bottles: (j['bottles'] as List).map((b) => Bottle.fromJson(b as Map<String, dynamic>)).toList(),
        availableMl: (j['available_ml'] as num?)?.toInt(),
      );
}

/// Bottles of one product and size.
class BottleGroup {
  const BottleGroup({required this.productType, required this.volumeMl, required this.count});
  final ProductType productType;
  final int volumeMl;
  final int count;

  factory BottleGroup.fromJson(Map<String, dynamic> j) => BottleGroup(
        productType: ProductType.fromCode(j['product_type'] as String),
        volumeMl: j['volume_ml'] as int,
        count: j['count'] as int,
      );
}

class SoukDayDone {
  const SoukDayDone({required this.id, required this.marketName, required this.openedAt, required this.totalTnd, required this.sold});
  final String id;
  final String marketName;
  final DateTime openedAt;
  final double totalTnd;
  final int sold;

  factory SoukDayDone.fromJson(Map<String, dynamic> j) => SoukDayDone(
        id: j['id'] as String,
        marketName: j['market_name'] as String,
        openedAt: DateTime.parse(j['opened_at'] as String),
        totalTnd: _d(j['total_tnd']),
        sold: j['sold'] as int,
      );
}

class OpenSoukDay {
  const OpenSoukDay({required this.id, required this.marketName, required this.taken});
  final String id;
  final String marketName;
  final List<BottleGroup> taken;
}

class SoukOverview {
  const SoukOverview({this.open, required this.available, required this.history});
  final OpenSoukDay? open;
  final List<BottleGroup> available;
  final List<SoukDayDone> history;

  factory SoukOverview.fromJson(Map<String, dynamic> j) {
    List<BottleGroup> groups(Object? l) =>
        (l as List).map((g) => BottleGroup.fromJson(g as Map<String, dynamic>)).toList();
    final o = j['open'] as Map<String, dynamic>?;
    return SoukOverview(
      open: o == null
          ? null
          : OpenSoukDay(id: o['id'] as String, marketName: o['market_name'] as String, taken: groups(o['taken'])),
      available: groups(j['available']),
      history: (j['history'] as List).map((h) => SoukDayDone.fromJson(h as Map<String, dynamic>)).toList(),
    );
  }
}

/// What she enters at the end of a souk day, per product and size.
class SoukCloseLine {
  const SoukCloseLine({required this.productType, required this.volumeMl, required this.returned, required this.priceMillimes});
  final ProductType productType;
  final int volumeMl;
  final int returned;

  /// price of one bottle in millimes (integers on the phone, TND on the wire)
  final int priceMillimes;

  Map<String, dynamic> toJson() => {
        'product_type': productType.code,
        'volume_ml': volumeMl,
        'returned': returned,
        'price_tnd': priceMillimes / 1000,
      };
}

class SoukCloseResult {
  const SoukCloseResult({required this.sold, required this.returned, required this.totalTnd});
  final int sold;
  final int returned;
  final double totalTnd;

  factory SoukCloseResult.fromJson(Map<String, dynamic> j) =>
      SoukCloseResult(sold: j['sold'] as int, returned: j['returned'] as int, totalTnd: _d(j['total_tnd']));
}

class ProductEarnings {
  const ProductEarnings({required this.productType, required this.bottles, required this.totalTnd});
  final ProductType productType;
  final int bottles;
  final double totalTnd;
}

class Earnings {
  const Earnings({required this.monthTnd, required this.totalTnd, required this.bottlesSold, required this.byProduct});
  final double monthTnd;
  final double totalTnd;
  final int bottlesSold;
  final List<ProductEarnings> byProduct;

  factory Earnings.fromJson(Map<String, dynamic> j) => Earnings(
        monthTnd: _d(j['month_tnd']),
        totalTnd: _d(j['total_tnd']),
        bottlesSold: j['bottles_sold'] as int,
        byProduct: (j['by_product'] as List)
            .map((p) => p as Map<String, dynamic>)
            .map((p) => ProductEarnings(
                  productType: ProductType.fromCode(p['product_type'] as String),
                  bottles: p['bottles'] as int,
                  totalTnd: _d(p['total_tnd']),
                ))
            .toList(),
      );
}

enum OrderStatus { pending, confirmed, ready, collected, cancelled }

class Order {
  const Order({
    required this.id,
    required this.productType,
    required this.quantity,
    required this.status,
    required this.createdAt,
    this.volumeMl,
    this.buyerName,
    this.buyerPhone,
    this.pickupMarket,
    this.fromShop = false,
    this.trackingCode,
    this.totalMillimes,
    this.buyerMessage,
  });

  final String id;
  final ProductType productType;
  final int quantity;
  final int? volumeMl;
  final String? buyerName;
  final String? buyerPhone;
  final String? pickupMarket;
  final OrderStatus status;
  final DateTime createdAt;

  /// Online shop order (otherwise a pre-order from a bottle page).
  final bool fromShop;
  final String? trackingCode;
  final int? totalMillimes;
  final String? buyerMessage;

  bool get isOpen => status != OrderStatus.collected && status != OrderStatus.cancelled;

  factory Order.fromJson(Map<String, dynamic> j) => Order(
        id: j['id'] as String,
        productType: ProductType.fromCode(j['product_type'] as String),
        quantity: j['quantity'] as int,
        volumeMl: j['volume_ml'] as int?,
        buyerName: j['buyer_name'] as String?,
        buyerPhone: j['buyer_phone'] as String?,
        pickupMarket: j['pickup_market'] as String?,
        status: OrderStatus.values.byName(j['status'] as String),
        createdAt: DateTime.parse(j['created_at'] as String),
        fromShop: j['source'] == 'shop',
        trackingCode: j['tracking_code'] as String?,
        totalMillimes: j['total_millimes'] as int?,
        buyerMessage: j['buyer_message'] as String?,
      );
}

/// The buyer's view of a bottle: no private data about the producer.
class PublicBottle {
  const PublicBottle({
    required this.bottleCode,
    required this.productType,
    required this.volumeMl,
    required this.distilledOn,
    required this.measuredByBox,
    required this.canPreorder,
    this.ratio,
    this.locality,
  });

  final String bottleCode;
  final ProductType productType;
  final int volumeMl;
  final String distilledOn;
  final double? ratio;
  final bool measuredByBox;
  final String? locality;
  final bool canPreorder;

  factory PublicBottle.fromJson(Map<String, dynamic> j) => PublicBottle(
        bottleCode: j['bottle_code'] as String,
        productType: ProductType.fromCode(j['product_type'] as String),
        volumeMl: j['volume_ml'] as int,
        distilledOn: j['distilled_on'] as String,
        ratio: (j['ratio'] as num?)?.toDouble(),
        measuredByBox: j['measured_by'] == 'device',
        locality: j['locality'] as String?,
        canPreorder: j['can_preorder'] as bool,
      );
}
