# QATRA device contract — MQTT v1

For the ESP32 firmware (smart still box and orchard sensor). The backend side is in
`backend/src/modules/mqtt` and `backend/src/modules/ingestion`; the simulator in
`backend/tools/simulator/stillBox.ts` is a working reference client.

## Connection

| Item | Value |
|---|---|
| Broker | Mosquitto, `mqtt://<host>:1883` (TLS 8883 in production) |
| Auth | one username/password **per device**; username = the device id used in topics |
| Client id | `<username>` (stable) |
| Last Will | topic `qatra/v1/dev/<username>/status`, payload `{"v":1,"state":"offline"}`, QoS 1, retained |
| On connect | publish `{"v":1,"state":"online","firmware":"x.y"}` retained on `status`; subscribe to `ack`, `cmd`, `config` |
| Clean disconnect | publish `{"v":1,"state":"offline"}` first (the LWT only fires on unexpected loss) |

ACL: a device can publish only to its own `up`/`status` and read only its own `ack`/`cmd`/`config`.

## Topics

| Topic | Direction | QoS | Payload |
|---|---|---|---|
| `qatra/v1/dev/{id}/up` | device → server | 1 | envelope (below) |
| `qatra/v1/dev/{id}/status` | device → server | 1, retained | `{"v":1,"state":"online"\|"offline","firmware"?}` |
| `qatra/v1/dev/{id}/ack` | server → device | 1 | `{"v":1,"msg_id":"17-342","status":"accepted"\|"duplicate"\|"rejected","reason"?}` |
| `qatra/v1/dev/{id}/cmd` | server → device | 1 | `{"v":1,"type":"play_voice","voice_key":"batch_recorded","batch_ref"?}` or `{"v":1,"type":"tare","request_id":"<uuid>"}` (zero the scale, see Remote tare) |
| `qatra/v1/dev/{id}/config` | server → device | 1, retained | `{"v":1,"cooling_alert_c_centi":4550\|null}`: the workshop's cooling-water alert (0.01 °C); `null` = no alert. Published when the workshop changes it and whenever the box comes online. The box warns by itself when a reading reaches it, also offline. |
| `qatra/v1/dev/{id}/config` (orchard sensor) | server → device | 1, retained | `{"v":1,"moisture_threshold_raw":2600\|null}`: the sensor's threshold (raw scale). Published when the admin sets it and whenever the sensor comes online; the sensor reads it at each wake. |

## Envelope v1 (`up`)

The same JSON is used over MQTT, over BLE through the phone, and at a collection point.
All numbers are **integers**.

| Field | Type | Notes |
|---|---|---|
| `v` | `1` | contract version |
| `msg_id` | `"<boot>-<seq>"` | boot counter kept in NVS (incremented at each boot) + sequence in RAM. Unique per device, never reused. **Dedupe key.** |
| `type` | `measurement` \| `event` \| `tare_result` \| `reading` \| `heartbeat` | `reading`: orchard sensor only |
| `batch_ref` | string `[A-Za-z0-9_-]{1,32}` | batch id chosen by the box (e.g. `"<boot>-<n>"`); lets a batch start offline |
| `kind` | `flower_weight` \| `floral_water_weight` \| `cooling_water_temp` | measurements only |
| `unit` | `g` (weights) \| `c_centi` (0.01 °C) | |
| `value` | integer | weights > 0; temperature −5000…15000 |
| `event` | `batch_start` | events only; optional `product_type`: `zhar` \| `ward` \| `atarchia` |
| `request_id`, `status`, `removed_g`, `reason` | | `tare_result` only, see Remote tare |
| `soil_moisture_raw` | 0…4095 | `reading` only: capacitive sensor on the 12-bit ADC, **rises as the soil dries** |
| `air_temp_c_centi` | −4000…8000 | `reading` only: DHT22, 0.01 °C |
| `air_humidity_pct_centi` | 0…10000 | `reading` only: DHT22, 0.01 % |
| `ts` | epoch seconds \| `null` | `null` if the clock was never synchronised |
| `clock` | `ntp` \| `rtc` \| `none` | source of `ts` |
| `uptime_ms` | integer | optional |
| `backlog` | boolean | `true` when replayed from local storage |
| `sig` | string | reserved: HMAC of the payload with the device secret (not verified yet) |

Examples:

```json
{"v":1,"msg_id":"17-1","type":"event","event":"batch_start","batch_ref":"17-1","product_type":"zhar","ts":1775811600,"clock":"ntp"}
{"v":1,"msg_id":"17-2","type":"measurement","batch_ref":"17-1","kind":"flower_weight","unit":"g","value":12450,"ts":1775811660,"clock":"ntp"}
{"v":1,"msg_id":"17-3","type":"measurement","batch_ref":"17-1","kind":"cooling_water_temp","unit":"c_centi","value":4150,"ts":1775812000,"clock":"ntp"}
{"v":1,"msg_id":"17-9","type":"measurement","batch_ref":"17-1","kind":"floral_water_weight","unit":"g","value":13200,"ts":1775823000,"clock":"ntp"}
{"v":1,"msg_id":"4-12","type":"reading","soil_moisture_raw":2480,"air_temp_c_centi":2315,"air_humidity_pct_centi":5410,"ts":1775823600,"clock":"ntp"}
```

## Server behaviour

- A new `batch_ref` creates the batch in the workshop the device is assigned to (`origin = device`).
- A newer weight of the same kind supersedes the previous one (kept for audit). The server calculates
  the ratio (floral water ÷ flowers) when both weights exist; the box never calculates it.
- The batch is **complete** once both weights and the product are known. Then the server sends
  `cmd play_voice batch_recorded` to that box.
- `batch_start` sent again with a product fills a missing product (the box has no screen).
- Hand-typed weights can never replace a box measurement on a device batch.

## Remote tare

The producer zeroes the scale from her phone (e.g. with the empty bucket on it).

1. The server sends `cmd` `{"v":1,"type":"tare","request_id":"<uuid>"}` (only while the box is `online`).
2. The box waits for a stable reading, makes it the new zero, and answers on `up` with a normal envelope
   (own `msg_id`, stored and resent until acknowledged like any other message):
   ```json
   {"v":1,"msg_id":"17-40","type":"tare_result","request_id":"<uuid>","status":"done","removed_g":840,"ts":1775811600,"clock":"ntp"}
   {"v":1,"msg_id":"17-41","type":"tare_result","request_id":"<uuid>","status":"failed","reason":"unstable","ts":1775811700,"clock":"ntp"}
   ```
   `removed_g`: the weight that was on the scale and is now the zero (integer grams). `reason` (failed only):
   `unstable` | `busy` | `sensor_error` | `overload`.
3. A tare done with the box's **own button** is reported the same way **without** `request_id`.

The server keeps every tare as history (`qatra.tare_events`, never deleted). Only the first answer to a request
counts; an answer to an unknown or already answered request is acknowledged with `rejected`
(`unknown_tare_request`). A request unanswered after 60 s is shown as "no answer". Taring never changes weights
already sent: it only affects the next weighings.

## Orchard sensor

Solar powered, deep sleep between readings (ARCHITECTURE R7): at each wake it connects, reads its retained
`config`, publishes `status` online, sends one `reading` (any part may be missing when that sensor failed,
at least one is required), waits for the ack, publishes `status` offline and sleeps. It receives no commands.

- Each reading is stored with the workshop the sensor is in at that moment.
- §2.6: when the soil reading is above the sensor's threshold (drier than it), the server recommends watering
  to the producer (an `orchard_dry` alert in her app), **at most once every 12 hours** per sensor. No threshold,
  no recommendation; a reading older than 12 hours (sent late) is kept but recommends nothing.
- `reading` from a still box, or still-box messages from a sensor: rejected `unsupported_for_device_kind`.
- Simulator: `npm run simulate:orchard [-- --dry | --soil 2700 | --no-air | --every 30]`.

## Acknowledgements and offline storage

1. Write every envelope to local storage **before** sending it.
2. Delete it only when an `ack` for its `msg_id` arrives (any status).
3. On reconnect, resend everything not acknowledged with `backlog: true`. Duplicates are harmless.
4. No ack is sent while the device is unknown to the server or not assigned to a workshop: keep the data.
5. A permanently invalid or refused message (bad format, bottled batch) **is** acknowledged with
   `status: rejected` so it does not block storage.

## Voice

The server sends a stable `voice_key`; the firmware maps keys to its DFPlayer track numbers.
Keys used so far: `batch_recorded`, `order_received` (a buyer pre-ordered from one of her bottles). The 13 offline messages of the box (project document §2.5)
are not listed in the document; their keys and recordings will come from the field interviews.

## Known limits (see ARCHITECTURE.md §7)

- No RTC in the hardware list: offline readings have `ts: null` and are stored with
  `time_quality = server_received`. A DS3231 RTC would fix this.
- `sig` is not verified yet: data relayed by a phone or collection point is trusted.
- Orchard moisture is raw (no calibration curve in the document): the threshold is chosen per sensor from
  its readings in that soil (`npm run admin -- sensor readings`).
