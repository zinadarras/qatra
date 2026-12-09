# QATRA — "Every drop tells its story"

Traceability and decision support for women producing traditional floral waters in Nabeul
(orange blossom *zhar*, rose *ward*, rose-geranium *atarchia*). Specification: the QATRA project
document (TSYP14). Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

| Part | Stack | Folder |
|---|---|---|
| Producer app | Flutter (Material 3, Arabic RTL) | `mobile/` |
| Backend | Node.js, TypeScript (strict), Express | `backend/` |
| Database | PostgreSQL (Supabase in production) | `supabase/migrations/` |
| IoT | MQTT (Mosquitto), ESP32 simulator | `infra/mosquitto/`, `backend/tools/simulator/` |

Docs: [REST API](docs/API.md) · [MQTT device contract](docs/MQTT.md)

## Run it locally

Requirements: Docker, Node ≥ 20, Flutter ≥ 3.22.

```bash
cp .env.example .env              # then set real secrets (ACCESS_CODE_PEPPER, passwords)
cd backend && npm install
npm run mqtt:passwd               # create infra/mosquitto/passwd from .env (uses Docker)
docker compose up -d postgres mosquitto
npm run db:migrate
npm run db:reset                  # dev data: Fatma 12345678 (with batches), Mounira 87654321 (empty)
npm run dev                       # API on http://localhost:8090/api/v1
npm run simulate                  # a simulated still box distils a batch for Fatma
npm run simulate:orchard          # a simulated orchard sensor wakes and sends one reading (--dry: dry soil)
npm run survey:sync               # copy the KoboToolbox field survey into the database (KOBO_* in .env)
```

The ports are 8090 and 5433 because 8080 and 5432 are often in use (Oracle XE, local PostgreSQL).

App (web, for development):

```bash
cd mobile && flutter pub get
flutter run -d chrome --web-port 5000
# Android emulator: --dart-define=API_BASE_URL=http://10.0.2.2:8090/api/v1
# Web: the API is looked for on the computer that served the page (port 8090), so a phone
# can open http://<computer-ip>:5000 on any network. Add that origin to CORS_ORIGINS.
```

All-in-Docker backend: `docker compose up -d --build`. The container applies migrations, then starts.

## Administration (`npm run admin`)

Run from `backend/`, against the database in `.env`. Every change is recorded (`npm run admin -- events`),
by OS user (or `QATRA_OPERATOR`), never with a code or password. `npm run admin -- --help` lists everything.

```bash
npm run admin -- producer add --name Salha --workshop "Dar Salha" --locality "Menzel Bouzelfa"
                                                   # prints her 8-digit code + QR text ONCE: print her card
npm run admin -- producer list
npm run admin -- producer new-code Salha           # lost card: old code and her open sessions stop
npm run admin -- producer suspend Salha            # / activate — nothing is deleted
npm run admin -- workshop set Salha --locality "Béni Khiar"
npm run admin -- device add --hardware-id <ESP32 id> --producer Salha
                                                   # prints the box's MQTT login ONCE, adds it to the dev broker
npm run admin -- device assign <box> <producer>    # / unassign, list
npm run admin -- device add --kind sensor --hardware-id <ESP32 id> --producer Salha
                                                   # an orchard sensor: no threshold until set below
npm run admin -- sensor readings <sensor>          # its raw soil readings in her soil (raw rises as it dries)
npm run admin -- sensor threshold <sensor> 2600    # above it: "water the trees", at most every 12 h; `none` removes it
npm run admin -- product cost zhar <TND>       # production cost per litre: suggested prices never go below × 1.10
npm run admin -- product ratio-min zhar 0.80       # "to check" range from field data; `none` removes it
npm run admin -- product ratio-max zhar 1.35
```

Producers: by id, the first 8+ characters of the id, or exact name. Devices: id, MQTT username or hardware id.

## Voice (Tunisian Arabic, French, English)

The speaker buttons play `mobile/assets/voice/<ar|fr|en>/<key>.mp3`, in the language on screen,
read by a female voice. Which texts each key reads: `backend/tools/voice/voice_script.json`.

| Language | Default voice | Switch |
|---|---|---|
| ar (Tunisian) | Azure `ar-TN-ReemNeural` | `VOICE_PROVIDER_AR=elevenlabs` + `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` |
| fr | Azure `fr-FR-DeniseNeural` | `VOICE_PROVIDER_FR` |
| en | Azure `en-GB-SoniaNeural` | `VOICE_PROVIDER_EN` |

Three kinds of messages:
- `screen_*`: what the screen asks and what to do, read by the 🔊 button of each screen;
- `say_<text>`: one button, choice or status, read when she **presses and holds** it
  (`Hear.text('<text>', child: …)` in the app; the message plays when the finger lifts);
- `err_*`, `empty_*`, `advice_*`, `outlet_*`, `product_*`: errors, empty screens and advice.

Delivery of the ElevenLabs voice: `ELEVENLABS_TONE=[calm]` puts an audio tag before every
text (v3/v4 models only; they ignore `ELEVENLABS_SPEED`). `ELEVENLABS_STABILITY` (0–1) keeps
every message sounding like the same person.

Numbers are read in pieces (`backend/tools/voice/voice_numbers.json`, ordered by
`mobile/lib/core/voice/spoken.dart`). They can use their own voice:
`VOICE_PROVIDER_AR_NUMBERS=azure` + `AZURE_VOICE_AR_NUMBERS=ar-LY-ImanNeural` (current setting);
remove both lines to read them with the ElevenLabs voice instead.

After changing the script, a text in `app_*.arb`, or a provider/voice in `.env`:

```bash
# .env: AZURE_SPEECH_KEY / AZURE_SPEECH_REGION, ELEVENLABS_* (development only, never in the app)
cd backend && npm run voice:generate               # all languages, only changed messages
cd backend && npm run voice:generate -- --lang ar  # one language; add --all to redo everything
cd mobile && flutter build web --release           # ship the new files
```

## Tests

```bash
cd backend && npm test            # unit + integration against a disposable qatra_test database
cd mobile && flutter test         # unit + widget tests (fake backend)
cd mobile && flutter test test/e2e --dart-define=QATRA_E2E=true   # app ↔ running backend
```

## Production on Supabase

Apply `supabase/migrations/*.sql` (`supabase db push` or `npm run db:migrate` with the Supabase
connection string), set `DATABASE_URL` to the pooler URL (transaction mode), and never put a
Supabase key in the Flutter app. The app talks only to the backend.

## Design

- Direction: the distilling room. Warm whitewash neutrals, the deep green `#1F5E3B` as the only accent; product colours appear only inside the product pictograms and the bottle gauge.
- Tokens live in `mobile/lib/theme/app_theme.dart` (colours, 4 px spacing, type scale with weights 500/600, Arabic line heights).
- Pictograms are drawn in code (`mobile/lib/theme/pictograms.dart`): products, dashboard and main actions, plus the bottle gauge (ratio shown as a filled bottle) and the «قطرة» mark on weighings made by the still box. No emoji: they look different on every phone.
- Font: Readex Pro (Arabic + Latin), bundled in `mobile/assets/fonts`, SIL Open Font License (`OFL.txt`).
- Design method adapted from unslop by Damir Sokolovsky (@heydamir), CC BY 4.0.
