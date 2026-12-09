import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/storage/preferences_store.dart';

/// Languages offered in the app. Arabic (Tunisian, right-to-left) is the default:
/// it is the producers' language; French and English serve volunteers, buyers and developers.
enum AppLanguage {
  arabic(Locale('ar'), 'العربية'),
  french(Locale('fr'), 'Français'),
  english(Locale('en'), 'English');

  const AppLanguage(this.locale, this.nativeName);
  final Locale locale;

  /// Always written in its own language, so anyone can find theirs.
  final String nativeName;

  static AppLanguage fromCode(String? code) =>
      AppLanguage.values.firstWhere((l) => l.locale.languageCode == code, orElse: () => AppLanguage.arabic);
}

final preferencesStoreProvider = Provider<PreferencesStore>((_) => const PreferencesStore());

/// The language currently shown. Changing it rebuilds the whole app,
/// including the text direction (RTL for Arabic, LTR otherwise).
class LocaleController extends Notifier<AppLanguage> {
  @override
  AppLanguage build() => AppLanguage.arabic;

  /// Restore the language chosen in a previous session.
  Future<void> restore() async {
    try {
      state = AppLanguage.fromCode(await ref.read(preferencesStoreProvider).readLocale());
    } catch (_) {
      // Preferences unavailable: keep the default.
    }
  }

  Future<void> choose(AppLanguage language) async {
    state = language;
    try {
      await ref.read(preferencesStoreProvider).writeLocale(language.locale.languageCode);
    } catch (_) {
      // Not persisted (e.g. private browsing); still applied for this session.
    }
  }
}

final localeControllerProvider = NotifierProvider<LocaleController, AppLanguage>(LocaleController.new);
