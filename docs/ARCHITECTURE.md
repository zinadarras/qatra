# QATRA — Architecture Proposal (Phase 1 foundation)

Status: **Approved 2026-12-04. Phase 1 implemented.** See §10 for changes made during the build.
Source of truth: `tsyp14-1.pdf` (QATRA project document). Section numbers in brackets, e.g. [§2.6], refer to it.
Detailed contracts: [API.md](API.md), [MQTT.md](MQTT.md).

---

## 0. Spec analysis — what the document requires

| Doc element | Where | Consequence for the build |
|---|---|---|
| Producer journey MONITOR → DISTIL → RECORD → DECIDE → SELL → CONNECT | §2.2, Fig. 1 | Modules map 1:1 to these steps. Phase 1 = DISTIL/RECORD (manual) + DECIDE foundation (stock). |
| Box beside the still: load cell + HX711, DS18B20 cooling-water probe, DFPlayer voice, buttons/LEDs/buzzer, optional microSD, BLE, optional GSM/4G | §2.3, Table 1 | Device payloads carry weights and temperatures; voice commands reference **numbered audio tracks** (DFPlayer plays files by number). |
| Orchard sensor: ESP32, capacitive soil moisture, DHT22, solar, deep sleep, optional LoRa | §2.3, Fig. 2 | Separate device kind, sparse readings, wakes → publishes → sleeps. |
| Connectivity modes: BLE↔phone, Wi-Fi/MQTT, optional GSM/4G, offline + later sync via authorised collection point | §2.4 | **One ingestion pipeline**, many transports. Idempotent message ids are mandatory. |
| Ratio = floral water (kg) / flowers distilled (kg); indicative, never a certificate | §2.6 | Pure backend function, stored with its inputs. |
| Flag "to check": outside product range, or > 2.5 SD from own history (≥ 5 batches) | §2.6 | **Not Phase 1.** Product ranges are not given in the doc → nullable columns, filled later from field data. |
| Price, sell/keep, where-to-sell, orchard 12 h alert rules | §2.6 | Orchard (group D): watering recommended when the soil reading is drier than the sensor's threshold, at most once every 12 h (`orchard_sensors.last_alert_at`, claimed by one UPDATE). Price: `GET /price-suggestion` (§15). |
| Access by personal QR card or 8-digit code; own data only; nothing listed for sale without explicit confirmation | §2.5 | Phase 1 Feature 1. |
| Speaker button on every screen, pictograms, large numbers, −/+ instead of keyboard, Tunisian Arabic, RTL | §2.5 | Shared widget kit + voice-key catalogue. |
| Privacy: no name/phone on public pages or survey data; secrets stored as hashes | Table 3 | Public QR page reads a whitelisted projection only. |
| QR page shows product, volume, date, locality (e.g. "Dar Chaabane"), ratio "litres per kg", bottle no. `ZH-3T36WY`, "weighed on the cooperative scale", re-order / WhatsApp | Fig. 4 | Bottle code format `<product prefix>-<6 chars>`; see ambiguities A3, A4, A8. |
| Two anonymous KoboToolbox forms synced into the DB | §2.1 | Group E: `npm run survey:sync` mirrors both forms into the separate `research` schema, no link to producer identities (§14). |

### Stack note (conflict with the document)
The document describes FastAPI + React PWA (§2.4, Table 2). Per your instruction, this build uses **Flutter + Node/TypeScript/Express + Supabase PostgreSQL + Mosquitto**. All functional rules are kept; only the implementation stack differs. The paper's §2.4 / Table 2 will no longer describe this codebase — worth updating before submission.

---

## 1. Repository layout

```
qatra/
├── backend/                     Node.js + TypeScript (strict) + Express
│   ├── src/
│   │   ├── app.ts               Express app assembly (no listen → testable)
│   │   ├── server.ts            HTTP + MQTT bootstrap
│   │   ├── config/env.ts        zod-validated environment
│   │   ├── db/                  pg pools, transaction + RLS-scope helper, migration runner
│   │   ├── domain/              PURE logic, no I/O: ratio.ts, productTypes.ts, codes.ts
│   │   ├── middleware/          auth, rateLimit, validate, errorHandler, requestId
│   │   ├── modules/
│   │   │   ├── access/          routes · controller · service · repository · schemas
│   │   │   ├── producers/
│   │   │   ├── workshops/
│   │   │   ├── batches/
│   │   │   ├── measurements/
│   │   │   ├── stock/
│   │   │   ├── devices/
│   │   │   ├── ingestion/       transport-agnostic device-envelope processing (dedupe, mapping)
│   │   │   └── mqtt/            broker client, topic router, command publisher
│   │   └── shared/              errors, logger, types
│   ├── tools/simulator/         ESP32 still-box + orchard-sensor simulator (MQTT)
│   ├── tests/                   unit (domain) + integration (API against real Postgres)
│   └── Dockerfile
├── mobile/                      Flutter app (Material 3, RTL)
│   └── lib/
│       ├── core/                config, api client, errors, secure storage, voice/, ble/ (interface only)
│       ├── models/
│       ├── repositories/        API ↔ models; widgets never call HTTP
│       ├── services/            session, voice
│       ├── features/            access/ dashboard/ workshop/ batches/ stock/
│       ├── shared/widgets/      QatraScaffold (speaker built in), BigTile, BigNumber, QuantityStepper, EmptyState
│       ├── routing/             go_router + auth guard
│       └── theme/ l10n/         design tokens, ARB (ar-TN, fr)
├── supabase/
│   ├── migrations/              plain SQL, timestamp-ordered (Supabase CLI format)
│   └── seed.sql                 development data only
├── infra/mosquitto/             mosquitto.conf, ACL, password file (generated, not committed)
├── docs/                        ARCHITECTURE.md, API.md, MQTT.md, adr/
├── docker-compose.yml           postgres (dev/test), mosquitto, backend, simulator (profile)
└── .env.example
```

**Backend dependencies (minimal):** express, pg, zod, helmet, express-rate-limit, mqtt, pino. Dev: typescript, tsx, vitest, supertest.
**Flutter dependencies (minimal):** flutter_riverpod, go_router, dio, flutter_secure_storage, mobile_scanner (QR card), intl. Later: just_audio (voice), flutter_blue_plus (BLE).

---

## 2. Data access & security model

### Why Node talks to Postgres with `pg`, not supabase-js
- Batch creation writes batch + measurements + ratio **atomically**; PostgREST (supabase-js) has no multi-statement transactions without writing RPC functions for everything.
- Real RLS enforcement from Node: each producer request runs in a transaction that does
  `SET LOCAL ROLE qatra_app; SELECT set_config('qatra.producer_id', $1, true);`
  RLS policies use `qatra.current_producer_id()`. `SET LOCAL` dies with the transaction, so no leakage across pooled connections (works with Supabase's transaction pooler too).
- Portable: same migrations run on hosted Supabase and on a plain `postgres:16` container for dev/tests (no dependency on Supabase's `auth` schema).
- supabase-js stays available for where it fits later (e.g. Supabase Storage for printable label PDFs). It is not needed in Phase 1.

### Two connection roles
| Pool | Role | RLS | Used for |
|---|---|---|---|
| `appPool` | `qatra_app` (no BYPASSRLS) | **enforced** | every authenticated producer request |
| `systemPool` | table owner | bypassed | access-code lookup, session check, device ingestion (device → workshop resolution), migrations |

Defense in depth: tables live in a dedicated `qatra` schema **not exposed** by Supabase's REST API; `anon`/`authenticated` get no grants. The Flutter app never holds any Supabase key — it only knows the backend URL.

Backend repositories also filter by producer explicitly; RLS is the second wall, never the only one, and the frontend is never trusted.

### Producer access [§2.5]
- One credential per producer: the **8-digit code**; the personal QR card encodes `qatra://access?c=<code>` so scanning = typing. (Alternative: a separate long QR token — see decision D2.)
- Stored as `HMAC-SHA256(ACCESS_CODE_PEPPER, code)`. Plain bcrypt/argon2 cannot be used because there's no username to look up the row; the HMAC is deterministic (indexable, unique) and useless without the pepper, which lives only in env. A DB dump alone does not reveal codes.
- Rate limiting: per IP (e.g. 5 attempts / 15 min) + global failed-attempt ceiling with logging. In-memory store for single server; swap to Postgres/Redis store if scaled out.
- Session: opaque random 256-bit token, stored hashed in `sessions`, sliding 30-day expiry, revocable (lost phone). Stored on device with `flutter_secure_storage`.
- Generic error on failure (no "code exists" oracle). Public endpoints return no producer fields.

---

## 3. Database schema (schema `qatra`)

All ids `uuid` (`gen_random_uuid()`), all tables have `created_at timestamptz not null default now()`; mutable tables also `updated_at` (trigger). Weights `numeric(9,3)` kg (gram resolution, matches HX711), ratio `numeric(7,4)`.

### Phase 1 tables (fully used)

```
product_types        code text PK ('zhar','ward','atarchia'), name_ar, name_fr, bottle_prefix ('ZH','WR','AT'),
                     ratio_min numeric NULL, ratio_max numeric NULL   ← NULL until field data (doc gives none)

producers            id, display_name (private), locale default 'ar-TN', status ('active','suspended')

workshops            id, producer_id → producers, name, public_locality (e.g. 'Dar Chaabane', the only
                     location ever shown publicly), created_at, updated_at

access_credentials   id, producer_id → producers, kind ('code'), secret_hmac bytea,
                     last_used_at, revoked_at; UNIQUE(secret_hmac) WHERE revoked_at IS NULL

sessions             id, producer_id → producers, token_hash bytea UNIQUE, expires_at, last_seen_at, revoked_at
                     (not in your entity list — needed for revocable sessions)

devices              id, kind ('still_box','orchard_sensor'), hardware_id UNIQUE (ESP32 chip id),
                     workshop_id → workshops NULL (unassigned), mqtt_username UNIQUE,
                     credential_hash, firmware_version, last_seen_at, online bool

distillation_batches id, workshop_id → workshops, product_type → product_types, batch_code UNIQUE,
                     distilled_on date, status ('open','complete','cancelled'),
                     origin ('manual','device'), device_id → devices NULL,
                     device_batch_ref text NULL,   ← batch id assigned by an offline box
                     client_ref uuid NULL,         ← idempotency key from the app
                     ratio numeric(7,4) NULL CHECK (ratio > 0), ratio_formula_version smallint,
                     completed_at
                     UNIQUE(device_id, device_batch_ref), UNIQUE(workshop_id, client_ref)

measurements         id, batch_id → distillation_batches,
                     kind ('flower_weight','floral_water_weight','cooling_water_temp'),
                     value numeric(9,3), unit ('kg','celsius'),
                     source ('manual','device_mqtt','device_ble','collection_point'),
                     device_id → devices NULL, device_msg_id text NULL,
                     measured_at timestamptz NULL, time_quality ('device_rtc','device_ntp','server_received','user_entered'),
                     received_at, is_current bool
                     UNIQUE(device_id, device_msg_id)                         ← dedupe across transports
                     UNIQUE(batch_id, kind) WHERE is_current AND kind <> 'cooling_water_temp'
                     CHECK (kind <> 'flower_weight' OR value > 0)
```

**Why weights live in `measurements`, not as batch columns:** manual entry and the box produce the *same* rows, differing only by `source`. A correction inserts a new row and flips `is_current`, so history is auditable and nothing is duplicated. The batch stores only the **calculated** ratio (+ formula version), as you required. A view `batch_summary` joins the current weights for convenient reads.

### Phase 1 tables (created, empty-state only)

```
bottles              id, batch_id → distillation_batches NOT NULL, bottle_code UNIQUE (e.g. ZH-3T36WY),
                     volume_ml int CHECK > 0, status ('in_stock','reserved','sold','withdrawn')
qr_codes             id, bottle_id → bottles UNIQUE, public_token text UNIQUE (≥128-bit random), revoked_at
stock_movements      id, bottle_id → bottles, movement ('bottled','reserved','released','sold','withdrawn'),
                     occurred_at, order_id NULL, sale_id NULL   ← append-only audit; bottles.status is
                                                                   updated in the same transaction only
sync_events          id, device_id NULL, channel ('mqtt_live','mqtt_backlog','ble_relay','collection_point'),
                     received, accepted, duplicates, rejected, started_at, finished_at
```

### Later-phase tables (skeleton only — columns limited to what the doc justifies)

```
orchard_sensors      id, device_id → devices UNIQUE (its workshop is the device's),
                     moisture_threshold 0–4095 NULL (raw; doc: "predefined", value not given; set by
                     the admin from the sensor's readings, reset when moved), last_alert_at  ← 12 h rule
sensor_readings      id, orchard_sensor_id, workshop_id (where the sensor was: history never follows a
                     moved sensor), soil_moisture_raw (rises as soil dries), air_temp_c, air_humidity_pct,
                     measured_at, time_quality, device_msg_id; UNIQUE(orchard_sensor_id, device_msg_id)
alerts               … kind cooling_too_hot (batch) | orchard_dry (orchard_sensor_id, moisture_raw, threshold)
market_prices        id, product_type, market_name, price_per_litre, observed_on,
                     source ('producer_report','survey'), reporting_producer_id NULL
orders               id, bottle_id NULL / product_type + quantity, status, pickup info (minimal buyer contact)
sales                id, bottle_id → bottles, order_id NULL, price, channel, sold_at
```

### RLS (enabled on every table)
`qatra.current_producer_id()` = `current_setting('qatra.producer_id', true)::uuid`.
Policies for role `qatra_app`: producers (`id = current_producer_id()`), workshops (`producer_id = …`), batches/devices via `workshop_id IN (own workshops)`, orchard_sensors via their device, sensor_readings via their own `workshop_id`, measurements/bottles/qr_codes/stock_movements/sales via their parent. No policy for `anon`/`authenticated` → deny.

---

## 4. REST API contracts (Phase 1) — base `/api/v1`

Error shape everywhere: `{ "error": { "code": "VALIDATION_FAILED", "voice_key": "err_invalid_weight", "details": [...] } }`.
`voice_key` lets the app speak/pictogram every error without parsing text.

| Method & path | Auth | Request | Response |
|---|---|---|---|
| `GET /health` | – | – | `{status, db, mqtt}` |
| `POST /access` | – (rate-limited) | `{code: "12345678"}` | `{session_token, expires_at, producer:{display_name}, workshop:{id,name}}` |
| `POST /access/logout` | session | – | 204 |
| `GET /me` | session | – | producer + workshops |
| `GET /workshops/current` | session | – | workshop + supported product types |
| `GET /product-types` | session | – | `[{code, name_ar, name_fr, bottle_prefix}]` |
| `GET /dashboard` | session | – | `{recent_batches[5], totals:{batches, flowers_kg, floral_water_kg}, by_product:[{code, batches, floral_water_kg, avg_ratio}], stock:{bottles_in_stock}}` — all computed server-side |
| `POST /batches` | session | `{client_ref, product_type, distilled_on, flowers_kg?, floral_water_kg?}` | 201 batch incl. `ratio`, `ratio_indicative: true`, `status`. Same `client_ref` → returns existing (idempotent) |
| `GET /batches?product_type&cursor&limit` | session | – | `{items:[{id, batch_code, product_type, distilled_on, flowers_kg, floral_water_kg, ratio, status}], next_cursor}` |
| `GET /batches/:id` | session | – | batch + current & historical measurements |
| `POST /batches/:id/measurements` | session | `{kind, value, unit}` | updated batch (ratio recomputed when both weights exist) |
| `GET /stock` | session | – | `{bottles_in_stock: 0, by_product:[], bottles:[]}` |
| `POST /device-ingest` | device credential (Phase 2) | `{envelopes:[…]}` (same envelope as MQTT) | per-envelope `accepted/duplicate/rejected` — BLE relay & collection point path |

Validation rules (backend, zod + DB constraints): `product_type` ∈ the three; `flowers_kg > 0`; `floral_water_kg > 0`; both ≤ a configurable sanity ceiling (`MAX_WEIGHT_KG`, input-typo guard, **not** a quality threshold); `distilled_on` not in the future. Ratio = `floral_water_kg / flowers_kg`, computed only when both exist; cross-producer `:id` returns **404** (not 403, no existence oracle).

---

## 5. MQTT contract (v1) — full spec will live in `docs/MQTT.md`

### Topics (device id, never producer id, in the path — privacy + device reassignment)
| Topic | Dir | QoS | Purpose |
|---|---|---|---|
| `qatra/v1/dev/{deviceId}/up` | device → server | 1 | measurements & button events (envelope below) |
| `qatra/v1/dev/{deviceId}/status` | device → server | 1, retained | `online` / LWT `offline` → disconnect detection |
| `qatra/v1/dev/{deviceId}/ack` | server → device | 1 | acknowledged `msg_id`s → box may purge its local store |
| `qatra/v1/dev/{deviceId}/cmd` | server → device | 1 | `play_voice {track}`, `set_config {...}` |
| `qatra/v1/dev/{deviceId}/config` | server → device | 1, retained | thresholds the box needs **offline** (e.g. cooling-water temp) |

Mosquitto ACL: each device may only publish to its own `up`/`status` and subscribe to its own `ack`/`cmd`/`config`. Per-device username/password; backend has its own account.

### Envelope v1 (identical over MQTT, BLE relay and collection-point upload)
```json
{
  "v": 1,
  "msg_id": "17-000342",            // "<boot_counter>-<seq>": boot counter persisted in NVS, seq in RAM
  "type": "measurement",            // measurement | event | heartbeat
  "batch_ref": "17-3",              // box-local batch id → server maps to distillation_batches
  "kind": "flower_weight",          // flower_weight | floral_water_weight | cooling_water_temp | soil_moisture | air_temp | air_humidity
  "value": 12450, "unit": "g",      // integers from the device (g, 0.01 °C) — no float drift on ESP32
  "ts": 1733312345,                 // epoch seconds, or null if clock never synced
  "uptime_ms": 5234111,
  "sig": "…"                        // HMAC(device_secret, canonical payload) — see risk R2
}
```
Server: dedupe on `(device_id, msg_id)` → convert units → same `MeasurementService` used by the manual API → ack.
Voice commands send **track numbers** (DFPlayer), mapped from a shared `voice_catalog` (key ↔ track ↔ app audio asset).

---

## 6. Offline synchronisation

1. **Box offline:** every envelope is written to local storage (microSD if fitted, else flash ring buffer) *before* any send attempt; kept until acked.
2. **Reconnect (Wi-Fi/GSM):** box republishes the backlog on `up` (marked `backlog: true`); server dedupes by `msg_id`, acks, logs a `sync_events` row.
3. **Via phone (BLE):** app reads the backlog over BLE and POSTs envelopes unchanged to `/device-ingest`. Same dedupe → a message that later also arrives by MQTT is ignored.
4. **Collection point:** same endpoint, bulk upload from the SD card / a collector device.
5. **Batches created offline** are keyed by `(device_id, batch_ref)` so they materialise on first sync, never twice.
6. **App writes** carry `client_ref` (idempotent POST) so a retry after a dropped connection never creates a duplicate batch. (A full offline queue in the app is not in Phase 1.)

---

## 7. IoT compatibility risks identified now

| # | Risk | Mitigation built into the design |
|---|---|---|
| R1 | **The box has no real-time clock** in Table 1. Offline measurements have no trustworthy date. | `time_quality` column; server estimates time from `uptime_ms` within the same boot. Recommend adding a DS3231 RTC (~10 DT). **Your decision (D4).** |
| R2 | **"Measured, not declared" breaks when data passes through the producer's phone or a collection point** — a relay could alter weights. | Optional per-device HMAC `sig` in envelope v1, verified server-side; batches record `origin`/`source` so manual entries are never presented as measured. |
| R3 | Duplicates across MQTT QoS 1 retries, BLE relay and backlog resend. | Single `(device_id, msg_id)` uniqueness, one ingestion service. |
| R4 | Device reassigned to another workshop. | Topic uses device id; batch stores `workshop_id` at creation, so history stays with the right producer. |
| R5 | Float weights from ESP32. | Integers on the wire (g / 0.01 °C); `numeric` in DB. |
| R6 | Cooling-water alert must work with no network. | Threshold pushed via retained `config`; box decides locally; server records one alert per batch (`qatra.alerts`) that the app shows while open (polled every 10 s; no push service). |
| R7 | Orchard sensor in deep sleep can't receive commands. | Retained `config` read at each wake; no synchronous commands to sleeping devices. |
| R8 | BLE in Flutter. | `BleDeviceLink` interface in `core/ble/` now; `flutter_blue_plus` implementation later; it only relays envelopes. |

---

## 8. Ambiguities in the document (not resolved by invention)

| # | Ambiguity | What I will do unless told otherwise |
|---|---|---|
| A1 | Product-specific ratio ranges are referenced but never given. | Nullable `ratio_min/max`. "To check" flag (§2.6): outside the product's range (either bound, once set by the admin from field data, never invented) or more than 2.5 SD from her own mean once she has 5+ batches of that product. Shown to the producer only. |
| A2 | Ratio unit: formula says **kg/kg** [§2.6]; the QR page (Fig. 4) says **litres per kg**. | Store and compute kg/kg exactly as the formula; label wording decided later. |
| A3 | Relationship producer ↔ workshop (1:1 implied by "her personal workshop"). | Schema allows 1:N; Phase 1 UI assumes one. |
| A4 | Fig. 4 mentions **the cooperative's scale** and the cooperative's WhatsApp — a cooperative entity is not described anywhere else. | Not modelled. Need your input before adding. |
| A5 | How the screen-less box knows the product type (zhar/ward/atarchia). | Leave `product_type` settable when the batch is first synced; options: app sets "current product", or a button cycles with voice. |
| A6 | Flowers weighed once or in several loads added up? | One current `flower_weight` per batch; device sends the total. |
| A7 | The 13 offline voice messages are counted but not listed. | `voice_catalog` table/file with keys; content to come from field interviews [§Conclusion]. |
| A8 | Bottle sizes (Fig. 4 shows 1000 ml) and kg → litre conversion for stock. | `volume_ml` per bottle; no conversion invented. |
| A9 | Batch code format (bottle code `ZH-3T36WY` is shown, batch code is not). | `<prefix>-B<YYMMDD>-<n>` proposal, easy to change. |
| A10 | Can a manually-entered batch be bottled with a QR page? | Allowed, but `origin='manual'` is kept so the public page can say "declared" vs "measured" later. |

---

## 9. Phase 1 implementation plan (after approval)

Each step ends with its tests passing before the next starts.

1. **Scaffold:** repo layout, docker-compose (postgres + mosquitto), env config, backend skeleton with `/health`, Flutter skeleton with theme/RTL/routing.
2. **Schema:** migrations (all tables, RLS, roles), seed (2 producers, 2 workshops, known dev codes). Test: RLS blocks cross-producer reads at the DB level.
3. **Access:** `/access`, sessions, rate limit, auth middleware. Tests: valid code, wrong code, rate limit, revoked credential, producer A ≠ producer B.
4. **Batches + measurements + ratio:** domain function (unit tests), service, API. Tests: ratio correctness, flowers = 0 rejected, idempotent `client_ref`, persistence, 404 cross-producer.
5. **Dashboard & history & stock (empty state)** endpoints + tests.
6. **Flutter:** access screen (keypad + QR scan), dashboard tiles, new-batch flow with −/+ steppers, history, batch detail, stock empty state, speaker button everywhere (voice service stub playing bundled clips when available).
7. **MQTT ingestion + simulator:** envelope v1, dedupe, same measurement service; simulator runs a full distillation; test that a simulated batch appears in the producer's history with the right ratio.

---

## 10. Decisions taken during Phase 1 (differences from the proposal above)

| Topic | Proposal | As built | Why |
|---|---|---|---|
| Bottle code prefix | `bottle_prefix` per product (`ZH`, …) | dropped | Fig. 4 shows `ZH-3T36WY` on a **rose-geranium** bottle, so `ZH` is not a product prefix. Format still open. |
| Batch code | `<prefix>-B<YYMMDD>-<n>` | `YYMMDD-XXXX` (date + 4 Crockford base32 chars) | no product prefix (see above); easy to read aloud |
| Voice on the box | server sends DFPlayer **track numbers** | server sends a **voice key** (`batch_recorded`); the firmware maps keys to tracks | the 13 messages are not listed in the document, so the server should not fix their numbering |
| Measurement API body | `{kind, value, unit}` | `{kind, value_kg}` | only weights can be entered by hand; temperatures come from the box |
| Hand edits on box batches | not specified | refused (`409 MEASURED_BATCH`) | "measured at the still rather than declared" (Related Work, Traceability) |
| Edits after bottling | not specified | refused (`409 BATCH_LOCKED`) | a bottle's record must not change after printing |
| Weights | `> 0` | `> 0`, ≤ 3 decimals, ≤ `MAX_WEIGHT_KG` (default 1000) | typo guard only; not a quality threshold |
| Device ingestion over HTTP (`/device-ingest`) | Phase 1 table | service ready, **endpoint not exposed** | needs device authentication over HTTP (open) |
| Ports | 8080 / 5432 | 8090 / 5433 | 8080 used by Oracle XE and 5432 by local PostgreSQL on the dev machine |
| Ack policy | ack accepted messages | ack accepted, duplicate **and** permanently rejected; **no ack** for unknown/unassigned device | the box keeps data it may still deliver, and frees data that will never be accepted |

### Still open (need a decision or field data)
A1 product ratio ranges · A2 kg vs litres on the label · A4 cooperative entity · A5 product selection on
the box · A7 the 13 voice messages · A8 bottle sizes · R1 RTC module · R2 envelope signature ·
device provisioning (MQTT credentials per box, Mosquitto dynamic-security) · HTTP auth for BLE relay
and collection points.

## 11. Group A — selling loop (ported from the reference implementation)

Source of the features: the reference repository `tsyp14_wie_challenge` (FastAPI + React), re-implemented
in this stack. Decisions taken:

| Topic | Decision | Why |
|---|---|---|
| Uncalibrated values | One file, `backend/src/config/calibration.ts`, each value marked UNCALIBRATED with its source | the document gives none; the reference marks them "À CALIBRER" |
| Bottling limit | `floral_water_kg × 1020 ml` (reference: ×1000 ×1.02) | uncalibrated, see above |
| Bottle sizes | 250 / 500 / 1000 ml | Fig. 4 shows 1000 ml; others from the reference |
| Printed bottle code | `QT-` + 6 characters without 0/O/1/I/L | A9 still open; readable when worn |
| QR content | `<PUBLIC_APP_URL>/#/p/<128-bit token>`, separate from the printed code | an unguessable link: a printed code cannot be used to enumerate bottles |
| Public page | product, size, date, ratio (indicative), weighed/declared, locality. Never names | privacy |
| Pre-order contact | buyer name + phone stored, visible only to the producer (RLS) | she must be able to call back |
| Souk returns | the last bottles taken are the ones returned; oldest go out first | same rule as the reference |
| Money | integers in millimes in code, `NUMERIC(10,3)` TND in the database | no rounding drift |
| Souk price | no default price; she enters it | not in the document |

## 12. Group B, part 2 — where to sell (ported from the reference implementation)

| Topic | Decision | Why |
|---|---|---|
| Souk prices | Real observations only: producers' reports ("I saw the price") and closed souk days. Median per souk, last 60 days | the reference shows only real data, never an invented price |
| One report per day | a producer's report replaces her earlier one for the same product, souk, size and day | one person cannot flood a median |
| Privacy of prices | a souk's price is shown to others only when ≥ 2 producers contributed; a producer always sees her own | her selling prices are hers; aggregates are shared |
| Price recommendation | **not ported**: the reference's recommended price uses default prices and production costs that are guesses ("À CALIBRER") | showing a computed "right price" from guesses would mislead; §11 "no default price" |
| Public prices | the reference's sourced list of published prices (press, online shops, supermarkets), each with its source, as a table; shown as ranges and medians per channel, recent years only. Not the reference's regression model. Euro export prices and one geranium row whose link is a rose page left out | transparent and checkable |
| Search trends | Google Trends data from the reference, in `backend/src/data/searchTrends.ts`; hidden when the series is sparse (geranium) | the reference marks it sparse |
| Sell or keep advice | rules of the reference: peak now → sell; peak within 45 days → keep some; strong search month now/next → sell/keep; otherwise at her pace. Shown as "indicative advice" | the batch decision stays hers (§11) |
| Calendar | `market_events` table: the reference's demand peaks (Ramadan, Eids, weddings 2027) and festivals/fairs, all "to confirm" | lunar dates change every year |
| Places to sell | the reference's seven outlets with its advice texts, translated; each can be read aloud | content, no figures |
| Values | window days, thresholds and horizons in `calibration.ts`, marked UNCALIBRATED | as in §11 |

## 13. Group B, part 1 — online shop (ported from the reference implementation)

| Topic | Decision | Why |
|---|---|---|
| Offers | one per product and size; she sets price and pickup place; quantity computed from bottles decided "sell" | §2.5: nothing listed without her explicit decision (as in the reference) |
| Orders | reuse `qatra.orders` with `source = 'shop'`; price frozen at ordering; pay on pickup | one list of orders for her; no online payment in the reference |
| Reservation | bottles reserved when she accepts, released on cancel, sold on collection (channel `shop`) | same as the reference; reserved bottles cannot go to the souk |
| Orders waiting for her answer | they reduce what others can order, but do not lock bottles: she can still take them to the souk | as in the reference; accepting then fails clearly if they are gone |
| Tracking code | `C-` + 8 characters (≈ 8.5·10¹¹ codes); reveals status, product, total, pickup and village only | the reference uses 6; 8 makes guessing useless. No personal data behind it |
| Buyer data | name, phone, optional note: visible to that producer only | she calls back to arrange pickup |
| Bursts | per-IP limit (as pre-orders) and ≤ 5 orders per phone number per hour | reference rule |
| Statuses | the existing pending → confirmed → ready → collected / cancelled | the reference's "refused" is "cancelled" before acceptance |

## 14. Group E — field survey sync (§2.1; ported from the reference implementation)

Only the survey sync was built in group E. The collection point and the Bluetooth relay stay "planned" as in the
document (§2.4); the reference's AI scripts are not in the document and were left out.

| Topic | Decision | Why |
|---|---|---|
| Where the answers live | separate schema `research`: `producer_interviews` (+ `interview_distillations`, `interview_sales`, `interview_souks`) and `buyer_interviews`; every simple answer kept as `answers` jsonb | §2.1 "calibrate prices, market days and quality thresholds": the raw answers stay available for that work |
| Who can read it | no grant to `qatra_app` (producer role); only the backend's system context, and only aggregates leave it | interviews are anonymous and never tied to an app account |
| Mirror | a sync makes the database equal to Kobo: corrected answers updated (blocks replaced as a whole), deleted ones deleted. Each form is downloaded completely before anything is written | a failed download never empties the mirror |
| Consent | an interview without `consentement = oui` is never stored, and is deleted if it was | §2.1 "consent is read aloud" |
| Interviewer's name | dropped on import (`enqueteur`) | not needed by any rule; §2.1 "record no names" |
| Kobo token | read from `.env` (`KOBO_TOKEN`), sent only to `KOBO_SERVER`; a page link to another host is refused | the token gives access to the whole Kobo account |
| Other channels | median price per litre of the surveyed sales per channel, shown under the matching place to sell once ≥ 3 sales support it (`surveyChannelMinSales`). Form channel → place: souk → souk, intermediaire → middleman, patissier → pastry cooks, magasin → herbalists; hotels, neroli distilleries, sales from home and "other" have none | §2.6. The reference also showed the "magasin" price under hotels; a hotel is not a shop, so it is not shown there |
| Souk calendar | a (souk, weekday) named by ≥ 2 different interviews (`surveySoukMinProducers`) becomes a weekly souk in `market_events` (`survey_key`, `cited_by`); recomputed at every sync; hand-entered rows never touched. "To confirm" until 3 producers name it (reference) | §2.6 |
| Souk names | the form's 8 souks have their names in the 3 languages; a souk typed under "autre" is grouped by a normalised key ("Souk Dar Chaâbane" = "dar chaabane" = "سوق دار شعبان") and shown as typed | interviewers type names differently |
| Running it | `npm run survey:sync` once, `--every <min>` to repeat, `--producers/--buyers <file.json>` to import saved API exports (offline test) | the backend container ships no tools; run it where the backend's `.env` is |

## 15. Price suggestion (§2.6)

| Topic | Decision | Why |
|---|---|---|
| Reference prices | the souk prices of the last 7 days (her reports and closed souk days, all souks), median; same privacy rule as souk prices | §2.6 "median of reference prices over the last 7 days"; these are the only real prices QATRA records |
| No recent price | no suggestion, and the app says so | no default price (§11, §12) |
| Concentrated (+5 %) | the batch's ratio is in the lowest third of the product's ratio range, the range the admin sets for the "to check" flag; no range → never concentrated | reference rule (`niveau_qualite`); chosen by the user (the document does not define it) |
| Peak (+20 %) | a `peak` event of the calendar under way today | §2.6; same peaks as the sell-or-keep advice |
| Increases | they add up: +25 % for both | reference (`facteur += …`); the document does not say |
| Production cost | per product, per litre, set by the admin (`npm run admin -- product cost <product> <TND|none>`); no default; until set, no floor and the app says "cost not set yet" | chosen by the user: QATRA records no costs |
| Floor | cost × 1.10, also for the low end of the range; rounded up to 0.1 TND | §2.6 "never below production cost × 1.10" |
| Where she sees it | "where to sell" (per product) and the batch screen of a complete batch (with its +5 %); one price per bottle size, its range, and the reasons as chips | indicative: she sets her price |
| Not ported | the reference's fallback to public prices or default prices, and its bottle-size factor from a regression model | not in the document; guesses would mislead |

