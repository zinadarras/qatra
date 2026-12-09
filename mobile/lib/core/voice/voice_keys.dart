/// Stable keys for every spoken message. The same keys are used by:
///  - the backend (`voice_key` in error responses),
///  - the app (speaker button on each screen),
///  - the still box later (DFPlayer track numbers are mapped from these keys).
/// The audio itself (Tunisian Arabic) will be recorded from the field interviews.
abstract final class VoiceKeys {
  // Screens
  static const access = 'screen_access';
  static const scan = 'screen_scan_card';
  static const dashboard = 'screen_dashboard';
  static const chooseProduct = 'screen_choose_product';
  static const chooseDate = 'screen_choose_date';
  static const flowersWeight = 'screen_flowers_weight';
  static const waterWeight = 'screen_water_weight';
  static const confirmBatch = 'screen_confirm_batch';
  static const batchSaved = 'screen_batch_saved';
  static const history = 'screen_history';
  static const batchDetail = 'screen_batch_detail';
  static const stock = 'screen_stock';
  static const workshop = 'screen_workshop';
  static const orchard = 'screen_orchard';
  static const ratioExplained = 'ratio_explained';
  static const sellOrKeep = 'sell_or_keep';
  static const bottling = 'screen_bottling';
  static const labels = 'screen_labels';
  static const souk = 'screen_souk';
  static const soukClose = 'screen_souk_close';
  static const earnings = 'screen_earnings';
  static const orders = 'screen_orders';
  static const publicBottle = 'screen_public_bottle';
  static const whereToSell = 'screen_where_to_sell';
  static const myShop = 'screen_my_shop';
  static const shop = 'screen_shop';
  static const track = 'screen_track';
  static const adviceSellNow = 'advice_sell_now';
  static const adviceKeepSome = 'advice_keep_some';
  static const adviceAnyTime = 'advice_any_time';
  static const outletSouk = 'outlet_souk';
  static const outletMiddleman = 'outlet_middleman';
  static const outletPastry = 'outlet_pastry';
  static const outletHerbalist = 'outlet_herbalist';
  static const outletHotel = 'outlet_hotel';
  static const outletDiaspora = 'outlet_diaspora';
  static const outletNeroli = 'outlet_neroli';

  // Empty screens: what is missing and what to do
  static const emptyBatches = 'empty_batches';
  static const emptyBottles = 'empty_bottles';
  static const emptyToSell = 'empty_to_sell';
  static const emptyEarnings = 'empty_earnings';
  static const emptyOrders = 'empty_orders';
  static const emptyOffers = 'empty_offers';

  // Errors (sent by the backend)
  static const errWrongCode = 'err_wrong_code';
  static const errWaitAndRetry = 'err_wait_and_retry';
  static const errNoConnection = 'err_no_connection';
  static const errInvalidWeight = 'err_invalid_weight';
  static const errGeneric = 'err_generic';
}
