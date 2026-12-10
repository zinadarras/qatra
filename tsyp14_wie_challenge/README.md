# Qatra — every drop tells its story

**TSYP14 · IEEE WIE Women & Rural Agriculture Innovation Challenge · Track 2** (supply-chain fragmentation and direct market access)

> *She does not need to learn technology; the technology learned her craft.*

Women in Nabeul (Cap Bon, Tunisia) distil orange-blossom water (ماء الزهر), rose water (ماء الورد) and rose-geranium
water (ماء العطرشية) in a traditional copper still, the **قطّار**. Their product is excellent but invisible: no proof of
quality, no price reference, and intermediaries capture most of the value.

Qatra adds three things around the still, without changing how she works:

1. **A clip-on box with no screen** (ESP32): three big buttons, voice prompts in Tunisian Arabic, a scale that weighs
   the flowers and the floral water, and a probe that watches the cooling water. Every distillation becomes a data record.
2. **A personal, voice-first "atelier" on her phone** (installable web app, Arabic, right-to-left): she enters by
   scanning her QR card (or typing its 8-digit code), decides to sell or keep each batch, prints QR labels, counts
   bottles at the souk, sees her earnings, receives pre-orders and runs a small online shop — big pictograms,
   +/− buttons and a 🔊 voice on every screen.
3. **Traceability and market advice**: the buyer scans the bottle and sees the batch (date, flower/water ratio,
   temperature, no personal data); the producer sees where and when to sell, with prices from field surveys.

## Architecture

```
 Still box (ESP32)                          Server (Docker)                       Phones
 ┌───────────────────────┐  MQTT (Wi-Fi   ┌───────────┐   ┌────────────────┐   ┌──────────────────────────┐
 │ 3 buttons · LEDs      │  or GSM/4G)    │ Mosquitto │──▶│ FastAPI        │──▶│ Producer atelier (PWA)   │
 │ HX711 load cell       │ ─────────────▶ │ (auth)    │◀──│ ratio · anomaly│   │ Public bottle page (QR)  │
 │ DS18B20 · DFPlayer    │ ◀── voice cmds └───────────┘   │ market · soil  │   │ Online shop · Collection │
 │ flash journal · BLE   │                                └───────┬────────┘   └──────────────────────────┘
 └──────────┬────────────┘                                   PostgreSQL          ▲
            └──────── Bluetooth: phone relays the journal when there is no Internet ┘
 Orchard sensor (ESP32, deep sleep): soil moisture + air → MQTT → "water the trees" voice prompt on the box
```

| Folder | Content |
|---|---|
| `firmware/` | Still box: buttons, weighing, temperature, voice, offline flash journal, MQTT over Wi-Fi or GSM (`-D USE_GSM`), Bluetooth LE relay |
| `firmware-test/` | Hardware test & scale calibration (buttons, LEDs, buzzer, HX711, DS18B20, DFPlayer, Wi-Fi/MQTT) — flash it first |
| `nodered/` | Node-RED live dashboard on the same MQTT broker: gauges, temperature chart, MQTT log, commands to the box ([docs/nodered.md](docs/nodered.md)) |
| `firmware-verger/` | Orchard sensor: capacitive soil probe + DHT22, hourly deep-sleep cycle |
| `backend/` | FastAPI API, MQTT ingestion, de-duplication and time reconstruction of offline messages, ratio & anomaly detection, market and soil advice, QR codes, shop |
| `frontend/` | React PWA: producer atelier, Bluetooth relay, collection point, public bottle page, shop |
| `simulator/` | Box and orchard simulators speaking the same MQTT contract as the hardware |
| `deploy/` | Production: Caddy (automatic HTTPS), password-protected Mosquitto, Docker Compose |
| `ia/` | AI studies and training scripts: dilution simulation, Isolation Forest, public-price model, Google Trends import |
| `enquete/` | Field-survey questionnaires (KoboToolbox XLSForm) and their import into the database |
| `docs/` | MQTT contract, Bluetooth & offline sync, voice messages, wiring, deployment, roadmap (French) |

## Works without Internet

Many workshops have no stable connection. The box never loses a measurement: each message is first written to its
flash memory with a sequence number, then sent by the first available path — Wi-Fi, GSM/4G, the producer's phone over
Bluetooth, or a cooperative **collection point** phone that gathers several boxes and uploads later. The server ignores
duplicates and rebuilds the real time of late messages. Details: [`docs/bluetooth.md`](docs/bluetooth.md).

## AI without field data (yet)

Field surveys have not produced measured batches yet, so each model uses an honest substitute and retrains
with one script when real data arrives ([`docs/ia.md`](docs/ia.md)):

- **Dilution detection**: a simulation built on published yields compares detectors. Adding the box's
  *apparent flow rate* (litres per hour of heating) to the flower/water ratio raises detection from 66 % to 79 %
  at 5 % false alarms (AUC 0.86 → 0.95); a pooled Isolation Forest reaches 0.94 and can be switched on.
- **Prices**: 31 real public prices (Tunisian press 2009–2026, online shops, supermarkets, export) → Ridge
  regression on log price per litre (median leave-one-out error 21 % vs 54 % without a model): reference
  price when no souk report exists, small-bottle premium, channel comparison on the "where to sell" screen.
- **Seasonality**: 5 years of real Google Trends data for Tunisia → searches peak in April–May (distillation season)
  for all three waters; the governorates searching most (Sidi Bouzid, Béja, Jendouba, the south) are non-producing
  regions to target with the online shop.
- **Soil**: a rule-based expert system on yearly lab analyses (sourced thresholds per crop); without an analysis,
  a regional estimate clearly labelled as such — SOTWIS-Tunisia (ISRIC national soil database: salinity, sodium,
  lime, soil type) and SoilGrids (250 m: pH, organic matter, texture) — shown as regional risks that tell which lab
  analysis to do first, never as a verdict on the plot.
- **Irrigation**: Open-Meteo ET0 and 48 h rain forecast, FAO-56 water balance → "wait, rain is coming" or
  "water ~N litres per tree"; the box stays silent when rain is forecast.

## Run it locally

```bash
cp .env.example .env
docker compose up --build
```

- API docs: http://localhost:8000/docs
- Fictional demo data is created on first start (`SEED_DEMO=true`).
- Demo ateliers (same as scanning a card): http://localhost:5173/carte/demo-productrice-a (box `ktr-001`),
  `…/demo-productrice-b` (box `ktr-002`), `…/demo-productrice-c` (no box). Demo codes: `1111 2222`, `3333 4444`, `5555 6666`.

Simulate a distillation:

```bash
docker compose --profile sim run --rm simulator --produit zhar --fleurs 12
docker compose --profile sim run --rm simulator --produit ward --diluee   # triggers the dilution alert
docker compose --profile sim run --rm verger                              # orchard sensor: soil dries hour by hour
```

Tests: `cd backend && pytest` (65 tests: box messages → ratio and cooling alerts, card access and isolation between
producers, labels, souk day, earnings, public page without private data, pre-orders, shop, soil advice, voice,
Bluetooth/offline sync with de-duplication and time reconstruction, dilution detection, price model, weather-based irrigation).

## Deploy

One small VPS + a free DuckDNS domain: see [`docs/deploiement.md`](docs/deploiement.md).
`deploy/docker-compose.prod.yml` serves the app over HTTPS with Caddy, the API under `/api`, and a password-protected
MQTT broker for real boxes.

## Hardware

Wiring and calibration: [`docs/cablage.md`](docs/cablage.md). Build with PlatformIO:

```bash
cd firmware && cp include/secrets.example.h include/secrets.h && pio run -t upload        # Wi-Fi box
pio run -e esp32dev-gsm -t upload                                                          # GSM/4G box (SIM800L)
cd ../firmware-verger && cp include/secrets.example.h include/secrets.h && pio run -t upload   # orchard sensor
```

`secrets.h` and `.env` are never committed.

## Status and limits (prototype)

- Thresholds marked **À CALIBRER** (flower/water ratio range, cooling-water temperature, soil thresholds, load-cell
  factor) are starting hypotheses from literature and must be calibrated with producers.
- AI models are trained on simulated data and public prices until field data exists (see `docs/ia.md`).
- Bluetooth is not yet paired/encrypted; MQTT uses a password but not TLS yet.

A longer French README is in [`docs/README.fr.md`](docs/README.fr.md).
