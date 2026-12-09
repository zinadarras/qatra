import 'package:flutter/widgets.dart';
import 'package:flutter_gen/gen_l10n/app_localizations.dart';

export 'package:flutter_gen/gen_l10n/app_localizations.dart';

extension L10nX on BuildContext {
  AppLocalizations get l10n => AppLocalizations.of(this);
}

/// Text for an error `voice_key` coming from the backend or the network.
String messageForVoiceKey(AppLocalizations l, String voiceKey) => switch (voiceKey) {
      'err_wrong_code' => l.wrongCode,
      'err_wait_and_retry' => l.waitRetry,
      'err_no_connection' => l.noConnection,
      'err_invalid_weight' => l.invalidWeight,
      'err_measured_batch' => l.measuredLocked,
      'err_batch_locked' => l.batchLocked,
      'err_batch_not_complete' => l.batchNotComplete,
      'err_bottles_out' => l.bottlesOut,
      'err_not_enough_water' => l.notEnoughWater,
      'err_souk_open' => l.soukAlreadyOpen,
      'err_souk_closed' => l.soukClosed,
      'err_offer_exists' => l.offerExists,
      'err_offer_unavailable' => l.offerUnavailable,
      'err_not_enough_bottles' => l.notEnoughBottles,
      'err_box_offline' => l.boxOffline,
      _ => l.genericError,
    };
