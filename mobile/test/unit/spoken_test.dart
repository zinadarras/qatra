import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/core/voice/spoken.dart';

void main() {
  test('whole numbers are read in pieces, Tunisian order handled by the piece texts', () {
    expect(Spoken.number(0), ['num_0']);
    expect(Spoken.number(21), ['num_21']); // «واحد و عشرين»
    expect(Spoken.number(300), ['num_h3']); // «ثلاثمية»
    expect(Spoken.number(305), ['num_h3_and', 'num_5']); // «ثلاثمية و» «خمسة»
    expect(Spoken.number(1000), ['num_k1']);
    expect(Spoken.number(2050), ['num_k2_and', 'num_50']);
    expect(Spoken.number(3000), ['num_c3', 'num_thousands']); // «ثلاث آلاف»
    expect(Spoken.number(11200), ['num_11', 'num_thousand_and', 'num_h2']); // «حداش ألف و ميتين»
    expect(Spoken.number(250000), ['num_h2_and', 'num_50', 'num_thousand']);
  });

  test('weights, money, counts and dates', () {
    expect(Spoken.weight(12300), ['num_12', 'unit_kilo_and', 'num_h3', 'unit_gram']);
    expect(Spoken.weight(5000), ['num_5', 'unit_kilo']);
    expect(Spoken.weight(400), ['num_h4', 'unit_gram']);
    expect(Spoken.kilos(1.126), ['num_1', 'unit_kilo_and', 'num_h1_and', 'num_26', 'unit_gram']);
    expect(Spoken.money(7500), ['num_7', 'unit_dinar_and', 'num_h5', 'unit_millime']);
    expect(Spoken.dinars(12.5), ['num_12', 'unit_dinar_and', 'num_h5', 'unit_millime']);
    expect(Spoken.bottles(7), ['num_7', 'unit_bottles']);
    expect(Spoken.degrees(48.6), ['num_49', 'unit_degrees']);
    expect(Spoken.date(DateTime(2026, 12, 6)), ['weekday_7', 'num_6', 'month_12']);
    expect(Spoken.isoDate('2026-12-03'), ['weekday_4', 'num_3', 'month_12']);
  });
}
