import 'package:shared_preferences/shared_preferences.dart';

/// Non-secret user preferences (the chosen language). Secrets such as the
/// session token stay in [SessionStorage].
class PreferencesStore {
  const PreferencesStore();

  static const _localeKey = 'qatra_locale';

  Future<String?> readLocale() async => (await SharedPreferences.getInstance()).getString(_localeKey);

  Future<void> writeLocale(String languageCode) async =>
      (await SharedPreferences.getInstance()).setString(_localeKey, languageCode);
}
