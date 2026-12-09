import 'package:intl/intl.dart';

/// Month and governorate names as people say them in Tunisia.
/// intl's Arabic months are the Mashriq ones (يناير…); Tunisia uses these.
const _monthsTn = ['جانفي', 'فيفري', 'مارس', 'أفريل', 'ماي', 'جوان', 'جويلية', 'أوت', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

String monthName(int month, String languageCode) => languageCode == 'ar'
    ? _monthsTn[month - 1]
    : DateFormat.MMMM(languageCode).format(DateTime(2026, month));

/// ISO weekday (1 = Monday) → name in the language on screen.
String weekdayName(int isoWeekday, String languageCode) {
  const tn = ['الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت', 'الأحد'];
  if (languageCode == 'ar') return tn[isoWeekday - 1];
  // 2026-11-30 is a Monday.
  return DateFormat.EEEE(languageCode).format(DateTime(2026, 11, 29 + isoWeekday));
}

/// "2027-02-07" → "7 فيفري" / "7 février" / "7 February".
String dayMonth(String iso, String languageCode) {
  final p = iso.split('-');
  if (p.length != 3) return iso;
  return '${int.parse(p[2])} ${monthName(int.parse(p[1]), languageCode)}';
}

/// Google Trends governorate names (English) → Arabic.
const _governorates = {
  'Sidi Bou Zid': 'سيدي بوزيد', 'Beja': 'باجة', 'Jendouba': 'جندوبة', 'Sfax': 'صفاقس', 'Nabeul': 'نابل',
  'Tataouine': 'تطاوين', 'Kebili': 'قبلي', 'Siliana': 'سليانة', 'Medenine': 'مدنين', 'Kairouan': 'القيروان',
  'La Manouba': 'منوبة', 'Ariana': 'أريانة', 'Gabes': 'قابس', 'Ben Arous': 'بن عروس', 'Tunis': 'تونس', 'Sousse': 'سوسة',
  'Monastir': 'المنستير', 'Gafsa': 'قفصة', 'Mahdia': 'المهدية', 'Bizerte': 'بنزرت', 'Tozeur': 'توزر', 'Kasserine': 'القصرين',
  'Zaghouan': 'زغوان', 'Le Kef': 'الكاف',
};

String governorateName(String name, String languageCode) => languageCode == 'ar' ? (_governorates[name] ?? name) : name;
