/// Values read aloud as a list of recorded pieces (voice_numbers.json), played
/// one after another: 12 300 g → «ثناش» «كيلو و» «ثلاثمية» «غرام».
///
/// The piece names are the same in every language; each language's folder
/// holds its own words, so «num_h2_and» is «ميتين و», «deux cent» or
/// «two hundred and». Only the reading order lives here.
abstract final class Spoken {
  /// A whole number, 0 to 999 999.
  static List<String> number(int n) {
    n = n.abs().clamp(0, 999999);
    if (n < 100) return ['num_$n'];
    if (n < 1000) {
      final h = n ~/ 100, rest = n % 100;
      return rest == 0 ? ['num_h$h'] : ['num_h${h}_and', 'num_$rest'];
    }
    final k = n ~/ 1000, rest = n % 1000;
    final and = rest > 0 ? '_and' : '';
    final head = switch (k) {
      1 => ['num_k1$and'],
      2 => ['num_k2$and'],
      <= 10 => ['num_c$k', 'num_thousands$and'], // «ثلاث آلاف»
      _ => [...number(k), 'num_thousand$and'], // «حداش ألف»
    };
    return [...head, if (rest > 0) ...number(rest)];
  }

  /// Weight in grams: «ثناش كيلو و ثلاثمية غرام».
  static List<String> weight(int grams) => _twoUnits(grams, 'unit_kilo', 'unit_gram');

  /// Money in millimes: «خمسة دينار و خمسمية مليم».
  static List<String> money(int millimes) => _twoUnits(millimes, 'unit_dinar', 'unit_millime');

  /// «سبعة قوارير»
  static List<String> bottles(int count) => [...number(count), 'unit_bottles'];

  /// «خمسمية ميليلتر»
  static List<String> millilitres(int ml) => [...number(ml), 'unit_ml'];

  /// A temperature, to the nearest degree: «ثمنية و أربعين درجة».
  static List<String> degrees(num celsius) => [...number(celsius.round()), 'unit_degrees'];

  /// «ستّة تقطيرات»
  static List<String> batches(int count) => [...number(count), 'unit_batches'];

  /// "61 percent" (whole percent).
  static List<String> percent(num pct) => [...number(pct.round()), 'unit_percent'];

  /// A weight given in kilos (as the API sends it).
  static List<String> kilos(num kg) => weight((kg * 1000).round());

  /// An amount given in dinars (as the API sends it).
  static List<String> dinars(num tnd) => money((tnd * 1000).round());

  /// The ratio (kg of water per kg of flowers), read as a weight then explained.
  static List<String> ratio(num r) => [...kilos(r), 'ratio_explained'];

  /// A YYYY-MM-DD date from the API.
  static List<String> isoDate(String iso) {
    final d = DateTime.tryParse(iso);
    return d == null ? const [] : date(d);
  }

  /// «الأحد ستّة ديسمبر»
  static List<String> date(DateTime d) => ['weekday_${d.weekday}', ...number(d.day), 'month_${d.month}'];

  static List<String> _twoUnits(int small, String big, String unit) {
    small = small.abs();
    final whole = small ~/ 1000, part = small % 1000;
    if (part == 0) return [...number(whole), big];
    if (whole == 0) return [...number(part), unit];
    return [...number(whole), '${big}_and', ...number(part), unit];
  }
}
