import 'product_type.dart';
import 'selling.dart';

/// One of her offers in the online shop. Quantities are computed by the backend.
class ShopOffer {
  const ShopOffer({
    required this.id,
    required this.product,
    required this.volumeMl,
    required this.priceMillimes,
    required this.pickup,
    required this.active,
    required this.available,
    required this.readyBottles,
    required this.waitingOrders,
  });

  final String id;
  final ProductType product;
  final int volumeMl;
  final int priceMillimes;
  final String pickup;
  final bool active;
  final int available;
  final int readyBottles;
  final int waitingOrders;

  factory ShopOffer.fromJson(Map<String, dynamic> j) => ShopOffer(
        id: j['id'] as String,
        product: ProductType.fromCode(j['product_type'] as String),
        volumeMl: j['volume_ml'] as int,
        priceMillimes: j['price_millimes'] as int,
        pickup: j['pickup'] as String,
        active: j['active'] as bool,
        available: j['available'] as int,
        readyBottles: j['ready_bottles'] as int,
        waitingOrders: j['waiting_orders'] as int,
      );
}

/// What a buyer sees in the public shop: never the producer's name.
class PublicOffer {
  const PublicOffer({
    required this.offerId,
    required this.product,
    required this.volumeMl,
    required this.priceMillimes,
    required this.pickup,
    required this.available,
    this.locality,
    this.ratio,
  });

  final String offerId;
  final ProductType product;
  final int volumeMl;
  final int priceMillimes;
  final String pickup;
  final int available;
  final String? locality;
  final double? ratio;

  factory PublicOffer.fromJson(Map<String, dynamic> j) => PublicOffer(
        offerId: j['offer_id'] as String,
        product: ProductType.fromCode(j['product_type'] as String),
        volumeMl: j['volume_ml'] as int,
        priceMillimes: j['price_millimes'] as int,
        pickup: j['pickup'] as String,
        available: j['available'] as int,
        locality: j['locality'] as String?,
        ratio: (j['ratio'] as num?)?.toDouble(),
      );
}

class OrderPlaced {
  const OrderPlaced({required this.trackingCode, required this.totalMillimes, required this.pickup});
  final String trackingCode;
  final int totalMillimes;
  final String pickup;

  factory OrderPlaced.fromJson(Map<String, dynamic> j) => OrderPlaced(
        trackingCode: j['tracking_code'] as String,
        totalMillimes: j['total_millimes'] as int,
        pickup: j['pickup'] as String,
      );
}

/// The buyer's view of her order, found with its tracking code.
class OrderTracking {
  const OrderTracking({
    required this.trackingCode,
    required this.status,
    required this.product,
    required this.volumeMl,
    required this.quantity,
    required this.totalMillimes,
    required this.createdAt,
    this.pickup,
    this.locality,
  });

  final String trackingCode;
  final OrderStatus status;
  final ProductType product;
  final int volumeMl;
  final int quantity;
  final int totalMillimes;
  final DateTime createdAt;
  final String? pickup;
  final String? locality;

  factory OrderTracking.fromJson(Map<String, dynamic> j) => OrderTracking(
        trackingCode: j['tracking_code'] as String,
        status: OrderStatus.values.byName(j['status'] as String),
        product: ProductType.fromCode(j['product_type'] as String),
        volumeMl: j['volume_ml'] as int,
        quantity: j['quantity'] as int,
        totalMillimes: j['total_millimes'] as int,
        createdAt: DateTime.parse(j['created_at'] as String),
        pickup: j['pickup'] as String?,
        locality: j['locality'] as String?,
      );
}
