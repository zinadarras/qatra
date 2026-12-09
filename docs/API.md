# QATRA REST API — v1 (Phase 1)

Base URL: `http://localhost:8090/api/v1` (dev). JSON only.

Private endpoints need `Authorization: Bearer <session_token>`. Every query is limited to the
caller's own workshop, by the backend and again by PostgreSQL Row Level Security. Another
producer's resource answers **404**, the same as a missing one.

## Errors

```json
{ "error": { "code": "INVALID_WEIGHT", "voice_key": "err_invalid_weight", "message": "Invalid weight", "details": [] } }
```

| Status | code | voice_key |
|---|---|---|
| 400 | `VALIDATION_FAILED` | `err_invalid_input` |
| 400 | `INVALID_WEIGHT` | `err_invalid_weight` |
| 401 | `UNAUTHENTICATED` | `err_access_needed` |
| 401 | `ACCESS_DENIED` | `err_wrong_code` |
| 404 | `NOT_FOUND` | `err_not_found` |
| 409 | `BATCH_LOCKED` (bottles exist) | `err_batch_locked` |
| 409 | `MEASURED_BATCH` (box batch, no hand edits) | `err_measured_batch` |
| 409 | `BATCH_CANCELLED` | `err_batch_cancelled` |
| 429 | `TOO_MANY_ATTEMPTS` | `err_wait_and_retry` |

## Endpoints

### `GET /health`
`{"status":"ok","db":"up","mqtt":"up"|"down"|"connecting"|"disabled"}`

### `POST /access`
Body `{"code":"12345678"}` (typed, or read from the personal QR card `qatra://access?c=12345678`).
Rate limit: 5 **failed** attempts per IP per 15 min (configurable).
→ `200 {session_token, expires_at, producer:{id, display_name, locale}, workshops:[{id, name, public_locality}]}`

### `POST /access/logout` → `204`

### `GET /me` → `{producer, workshops}`

### `GET /workshops/current` → `{id, name, public_locality, cooling_alert_c, created_at, product_types:[{code, name_ar, name_fr}]}`

### `PATCH /workshops/current`
`{"cooling_alert_c": 45.5 | null}` → workshop. Cooling-water alert in °C (1–99, whole or half degrees); `null`
removes it. There is no default. The new value is sent to the workshop's still boxes (MQTT `config`).

### `GET /alerts` → `{items:[{id, kind, batch_id, batch_code, product_type, value_c, threshold_c, orchard_sensor_id, sensor_label, created_at, seen}]}`
Her alerts: unseen ones first, then those of the last 7 days. The app asks every 10 s while open (no push
service) and shows a new one full screen. Two kinds:
- `cooling_too_hot`: raised by ingestion the first time a box's cooling-water reading reaches the workshop's
  alert, **once per batch** (`value_c` = that reading, `threshold_c` = the alert at that moment; sensor
  fields `null`). No alert set, no alerts.
- `orchard_dry` (§2.6): an orchard sensor's soil reading is drier than its threshold → recommend watering,
  **at most once every 12 hours** per sensor (`orchard_sensor_id`, `sensor_label`; batch fields `null`).
  No threshold set, no recommendation. A reading older than 12 h (sent late) recommends nothing.

### `POST /alerts/:id/seen` → `204`
Marks it seen (idempotent). Another producer's alert, or a malformed id, is `404`.

### `GET /devices` → `{items:[{id, label, online, last_seen_at, last_tare: Tare | null}]}`
Her smart still boxes. `Tare` = `{id, source: app|box, status: sent|done|failed|no_answer, requested_at, answered_at,
removed_g, reason}` (`no_answer`: no reply within 60 s; `removed_g`: weight that became the zero, g).

### `POST /devices/:id/tare` → `202 Tare`
Asks the box to zero its scale (MQTT `cmd tare`, docs/MQTT.md). Recorded first, so the history keeps it. Asking
again while the box has not answered returns the same request. `409 BOX_OFFLINE` (`err_box_offline`) when the box
is not connected; another producer's box or a malformed id is `404`.

### `GET /devices/:id/tares` → `{items:[Tare]}`
Every tare of the box, newest first (last 30): asked from the phone or done on the box. Never deleted.

### `GET /orchard` → `{items:[OrchardSensor]}`
Her orchard sensors (§2.6). `OrchardSensor = {id, label, last_seen_at, moisture_threshold, needs_water, soil:
{raw, at} | null, air: {temp_c, humidity_pct, at} | null, last_recommended_at}`. `soil.raw` is the sensor's raw
12-bit value (capacitive: **rises as the soil dries**); `moisture_threshold` is in the same scale, set by the
admin at installation (`null` = not set, no default). `needs_water` is decided here: `raw > threshold`; `null`
when there is no threshold or no soil reading. A sensor moved to another workshop shows only the readings taken
there.

### `GET /orchard/:id/readings` → `{items:[{at, soil_moisture_raw, air_temp_c, air_humidity_pct}]}`
The last 7 days, oldest first (for the curve). Another producer's sensor, or a malformed id, is `404`.

### `GET /product-types` → `{items:[{code, name_ar, name_fr}]}`

### `GET /dashboard`
```json
{
  "workshop": {"id": "…", "name": "Dar Fatma", "public_locality": "Dar Chaabane"},
  "recent_batches": [Batch],
  "totals": {"batches": 3, "flowers_kg": 32, "floral_water_kg": 33.8},
  "by_product": [{"product_type": "zhar", "batches": 2, "floral_water_kg": 29.7, "avg_ratio": 1.1025}],
  "stock": {"bottles_in_stock": 0}
}
```
`by_product` always lists the three products. `avg_ratio` covers complete batches only.

### `POST /batches`
```json
{ "client_ref": "uuid-v4 (optional, recommended)", "product_type": "zhar|ward|atarchia",
  "distilled_on": "YYYY-MM-DD", "flowers_kg": 12.5, "floral_water_kg": 11.26 }
```
- Weights: optional, `> 0`, at most 3 decimals, at most `MAX_WEIGHT_KG` (typo guard, **not** a quality threshold).
- `distilled_on` cannot be after today in Tunisia.
- Any `ratio` sent by the client is ignored.
- Same `client_ref` again → `200` with the existing batch, no duplicate. New → `201`.

**Batch**:
```json
{ "id": "…", "batch_code": "260410-7KQ2", "product_type": "zhar", "distilled_on": "2026-04-10",
  "status": "open|complete|cancelled", "origin": "manual|device",
  "flowers_kg": 10, "floral_water_kg": 11.26, "ratio": 1.126, "ratio_indicative": true,
  "ratio_formula_version": 1, "created_at": "…", "completed_at": "…|null" }
```
`ratio = floral_water_kg / flowers_kg`, calculated by the backend (4 decimals), `null` until both
weights exist. It is an indicative traceability indicator, never a certificate.

### `GET /batches?product_type=&limit=20&cursor=`
→ `{items:[Batch], next_cursor: "<batch id>"|null}`. Newest distillation date first.

### `GET /batches/:id` → Batch + `measurements: [{id, kind, value, unit, source, measured_at, time_quality, is_current, created_at}]` + `cooling: {alert_c, too_hot}` (`too_hot`: a cooling-water reading reached the workshop's alert; always false without one)

Every batch (list, detail, dashboard, bottling) also carries the §2.6 "to check" flag:
`ratio_check: {flagged, reason, high, range:{min,max}, usual:{batches, mean}}`. Flagged when the ratio is
outside the product's range (`above_range` / `below_range`, strict; each bound only once the admin has set it,
A1), or else, once she has 5+ other complete batches of the same product, more than 2.5 SD from her own mean
(`above_usual` / `below_usual`). `high` = above (possible added water). Computed at read time, so a new range or
a new batch applies to existing ones. Indicative only. For the producer only: never on public pages or the shop.

### `POST /batches/:id/measurements`
Body `{"kind":"flower_weight|floral_water_weight","value_kg":10}`. Adds or corrects one weight. The
previous value is kept (`is_current:false`) and the ratio is recalculated. Refused on device batches
and on batches that already have bottles.

### `GET /stock`
`{bottles_in_stock, by_product:[{product_type, bottles_in_stock, volume_ml_in_stock}], bottles:[{id, bottle_code, volume_ml, status, product_type, batch:{id, batch_code}, created_at}]}`.
Bottles appear here once a batch is bottled.

## Selling loop

Batches also carry `sale_decision` (`undecided|sell|keep`) and `bottles_count`.

| Endpoint | Body → answer |
|---|---|
| `POST /batches/:id/decision` | `{"decision":"sell\|keep"}` → Batch. Complete batches only (`409 BATCH_NOT_COMPLETE`); "keep" refused once bottles left home (`409 BOTTLES_OUT`). |
| `POST /batches/:id/bottles` | `{"count":1..200,"volume_ml":250\|500\|1000}` → `201 [Bottle]`. Volume limited by the floral water weighed (`409 NOT_ENOUGH_WATER`, `details.available_ml`). Locks the batch's weights. |
| `GET /batches/:id/bottles` | → `{bottles:[Bottle], available_ml}` |
| `GET /souk` | → `{open:{id, market_name, opened_at, taken:[Group]}\|null, available:[Group], history:[…]}`. `Group = {product_type, volume_ml, count}`; `available` = bottles at home from batches she decided to sell. |
| `POST /souk` | `{"market_name"}` → `201 {id}`; one open day at a time (`409 SOUK_ALREADY_OPEN`). |
| `POST /souk/:id/take` | `{"lines":[{product_type, volume_ml, count}]}` → oldest bottles first; answer gives the count actually taken. |
| `POST /souk/:id/close` | `{"lines":[{product_type, volume_ml, returned, price_tnd}]}` (one line per group taken; price of ONE bottle) → `{sold, returned, total_tnd}`. sold = taken − returned. |
| `GET /earnings` | → `{month, month_tnd, total_tnd, bottles_sold, by_product, by_channel}` (sums in millimes). |
| `GET /orders` | → `{items:[Order], new_count}` |
| `POST /orders/:id/status` | `{"status":"confirmed\|ready\|collected\|cancelled"}`; pending→confirmed/ready→collected, cancel any time before the end. |

`Bottle = {id, bottle_code: "QT-XXXXXX", volume_ml, status: in_stock|at_souk|reserved|sold|withdrawn, public_url, scans, created_at}`.
`public_url` = `<PUBLIC_APP_URL>/#/p/<token>`: what the QR on the label encodes. The token is 128 random bits.

### Public (no session)

| Endpoint | |
|---|---|
| `GET /public/bottles/:token` | `{bottle_code, product_type, volume_ml, distilled_on, ratio, ratio_indicative, measured_by: device\|manual, locality, can_preorder}`. Never the producer's or workshop's name. Counts scans. |
| `POST /public/bottles/:token/preorders` | `{quantity 1..50, buyer_name, buyer_phone, pickup_market?}` → `201`. Goes to the producer who made the bottle; her still box receives `cmd play_voice order_received`. Rate-limited per IP (`PUBLIC_ORDER_RATE_LIMIT_*`). Buyer name/phone are visible to that producer only. |

## Online shop

Her shop (session):

| Endpoint | |
|---|---|
| `GET /shop/offers` | `[Offer]` |
| `POST /shop/offers` | `{product_type, volume_ml: 250\|500\|1000, price_tnd, pickup}` → `201 Offer`. One offer per product and size (`409 OFFER_EXISTS`). |
| `PATCH /shop/offers/:id` | `{price_tnd?, pickup?, active?}` → `Offer` |

`Offer = {id, product_type, volume_ml, price_millimes, pickup, active, available, ready_bottles, waiting_orders}`.
`ready_bottles` = her bottles of that kind decided "sell" and in stock; `available` = `ready_bottles` − bottles in
shop orders she has not answered yet. Nothing is typed by hand.

Public (no session):

| Endpoint | |
|---|---|
| `GET /public/shop?product=` | `[{offer_id, product_type, volume_ml, price_millimes, pickup, available, locality, ratio}]`: active offers with bottles; `ratio` = median of her last 5 complete batches of that product (indicative). Never a producer's name. |
| `POST /public/shop/orders` | `{offer_id, quantity 1..50, buyer_name, buyer_phone, message?}` → `201 {tracking_code: "C-XXXXXXXX", status: "pending", total_millimes, pickup}`. Price frozen at ordering. Pay on pickup. `409 NOT_ENOUGH_BOTTLES` (`details.available`), `404 OFFER_UNAVAILABLE`, `429` (per IP and ≤ 5 per phone per hour). Her still box gets `play_voice order_received`. |
| `GET /public/orders/:code` | `{tracking_code, status, product_type, volume_ml, quantity, unit_price_millimes, total_millimes, pickup, locality, created_at, updated_at}`. No names, no phone numbers. |

Shop orders appear in `GET /orders` with `source: "shop"`, `tracking_code`, `unit_price_millimes`,
`total_millimes`, `buyer_message`. `POST /orders/:id/status` moves real bottles for them: accepting
(`confirmed`/`ready` from `pending`) reserves that many "sell" bottles, oldest first (`409 NOT_ENOUGH_BOTTLES`
if they are gone); `cancelled` after that releases them; `collected` sells them (channel `shop`).

## Where to sell

| Endpoint | |
|---|---|
| `GET /where-to-sell?product=zhar\|ward\|atarchia` | `{product_type, today, souk_prices, public_prices, survey_channel_prices, trends, advice, calendar}`, see below. Everything is indicative. |
| `GET /price-suggestion?product=zhar\|ward\|atarchia` or `?batch=<id>` | §2.6 suggested price, see below. With `batch` (hers, complete: otherwise `404` / `409 BATCH_NOT_COMPLETE`), the product is the batch's and its +5 % applies. |
| `POST /market-prices` | "I saw the price at the souk": `{product_type, market_name, volume_ml: 250\|500\|1000, price_tnd}` (price of ONE bottle) → `201 {price_per_litre_millimes, observed_on}`. A second report the same day for the same product, souk and size replaces hers. |

- `souk_prices: [{market_name, price_per_litre_millimes, observations, last_seen_on}]`, best first. Median per souk over
  the last `soukPriceWindowDays`, from producers' reports and from closed souk days (one observation per day and
  bottle size). A souk is shown only if its prices come from ≥ `soukPriceMinProducers` producers, or only from the
  producer asking (privacy). Souk names typed differently ("سوق  نابل" / "سوق نابل") are grouped.
- `public_prices: [{channel: direct|fair|online_shop|supermarket, median_per_litre_millimes, min_…, max_…, observations, from_year, to_year, sources}]`:
  published prices (press, online shops, supermarkets) of the last `publicPriceMaxAgeYears` years.
- `survey_channel_prices: [{channel: souk|maison|intermediaire|patissier|magasin|diaspora|autre, median_per_litre_millimes, sales}]`, highest first:
  field survey (§2.6 "other channels shown with the survey price once 3 sales support it"). Median price per litre of the
  sales surveyed producers described for this product, per channel of the form; a channel with fewer than
  `surveyChannelMinSales` (3) priced sales is left out. No date window (the form asks the month, not the year).
- `trends: {strong_months, top_regions, period, source} | null`: Google Trends (Tunisia); `null` when searches are too sparse.
- `advice: {kind: sell_now|keep_some|any_time, reason: peak_now|peak_soon|searched_now|searched_next_month|no_peak, event?, days?, month?}`.
- `calendar: [{name_ar, name_fr, name_en, kind: souk|festival|fair|peak, place, weekday, date, ends_on, note, to_confirm, recurring, cited_by}]`.
  `cited_by` (souks from the field survey only, otherwise `null`): how many surveyed producers named this souk and day.
  A souk day enters when ≥ `surveySoukMinProducers` (2) producers name it (§2.6), and stays `to_confirm` below
  `surveySoukConfirmedProducers` (3, reference rule).

### Price suggestion

`{product_type, today, batch_id, reference, concentrated, peak, cost_per_litre_millimes, per_litre, per_bottle}`.
Rule (§2.6): median of reference prices over the last 7 days, +5 % for a concentrated batch, +20 % during a demand
peak, ±10 %, never below production cost × 1.10.
- `reference: {median_per_litre_millimes, observations, window_days: 7} | null`: the souk prices of the last 7 days
  (producers' reports and closed souk days, all souks), under the souk-price privacy rule (≥ 2 producers, or only hers).
  `null` → no suggestion: `per_litre: null`, `per_bottle: []` (no default price).
- `concentrated: bool | null`: the batch's ratio is in the lowest third of the product's ratio range (reference rule);
  `null` without a batch or without a full range. Outside the range → `false`.
- `peak: {name_ar, name_fr, name_en} | null`: a `peak` event of the calendar under way today.
- `cost_per_litre_millimes | null`: set by the admin (`product cost`); `null` → no floor.
- `per_litre: {low, mid, high, floor, floor_applied}`; `per_bottle: [{volume_ml, low, mid, high}]` for 250/500/1000 ml.
  Increases add up (+25 % for both). Rounded to 100 millimes; the floor is rounded up and also holds for `low`.

## Not yet exposed
- `POST /device-ingest`: envelopes relayed over BLE or from a collection point. The service exists
  (`ingestionService.ingestMany`); device authentication for HTTP is still to be designed.
- The field survey has no endpoint: `npm run survey:sync` (backend) copies the KoboToolbox answers into the
  `research` schema, which only aggregates above leave.
