/// The three floral waters of the QATRA document — no other category.
enum ProductType {
  zhar('zhar'),
  ward('ward'),
  atarchia('atarchia');

  const ProductType(this.code);
  final String code;

  static ProductType fromCode(String code) =>
      ProductType.values.firstWhere((p) => p.code == code, orElse: () => throw FormatException('unknown product $code'));

  static ProductType? tryFromCode(String? code) {
    for (final p in ProductType.values) {
      if (p.code == code) return p;
    }
    return null;
  }
}
