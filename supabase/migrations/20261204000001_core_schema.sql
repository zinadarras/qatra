-- QATRA core schema (Phase 1).
-- Plain PostgreSQL (>= 15) so it runs both on hosted Supabase and on the
-- docker-compose dev database. Tables live in schema `qatra`, which is NOT
-- exposed through Supabase's auto-generated REST API.

CREATE SCHEMA IF NOT EXISTS qatra;

-- Restricted role used for every producer request (RLS enforced).
-- The backend connects as the table owner and does `SET LOCAL ROLE qatra_app`.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'qatra_app') THEN
    CREATE ROLE qatra_app NOLOGIN NOBYPASSRLS;
  END IF;
END $$;
GRANT qatra_app TO CURRENT_USER;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION qatra.touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- Reference data: the three floral waters of the project document. No others.
-- ratio_min / ratio_max are the "product's range" of §2.6; the document does
-- not give values, so they stay NULL until calibrated from field data.
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.product_types (
  code        text PRIMARY KEY CHECK (code IN ('zhar', 'ward', 'atarchia')),
  name_ar     text NOT NULL,
  name_fr     text NOT NULL,
  sort_order  smallint NOT NULL UNIQUE,
  ratio_min   numeric(7,4) CHECK (ratio_min > 0),
  ratio_max   numeric(7,4) CHECK (ratio_max > 0),
  CHECK (ratio_min IS NULL OR ratio_max IS NULL OR ratio_min < ratio_max)
);

INSERT INTO qatra.product_types (code, name_ar, name_fr, sort_order) VALUES
  ('zhar',     'ماء الزهر',    'Eau de fleur d''oranger', 1),
  ('ward',     'ماء الورد',    'Eau de rose',             2),
  ('atarchia', 'ماء العطرشية', 'Eau de géranium',         3);

-- ---------------------------------------------------------------------------
-- Producers, workshops, access
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.producers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  display_name  text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80), -- private, never public
  locale        text NOT NULL DEFAULT 'ar-TN',
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER producers_touch BEFORE UPDATE ON qatra.producers
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

CREATE TABLE qatra.workshops (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producer_id      uuid NOT NULL REFERENCES qatra.producers(id) ON DELETE RESTRICT,
  name             text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  -- The only location ever shown publicly (e.g. 'Dar Chaabane', Fig. 4).
  public_locality  text CHECK (char_length(public_locality) <= 80),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workshops_producer_idx ON qatra.workshops(producer_id);
CREATE TRIGGER workshops_touch BEFORE UPDATE ON qatra.workshops
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

-- 8-digit code (also encoded in the personal QR card), stored as
-- HMAC-SHA256(pepper, code). The pepper lives only in the backend environment.
CREATE TABLE qatra.access_credentials (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producer_id   uuid NOT NULL REFERENCES qatra.producers(id) ON DELETE CASCADE,
  kind          text NOT NULL DEFAULT 'code' CHECK (kind IN ('code')),
  secret_hmac   bytea NOT NULL CHECK (octet_length(secret_hmac) = 32),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz,
  revoked_at    timestamptz
);
CREATE UNIQUE INDEX access_credentials_active_secret_uq
  ON qatra.access_credentials(secret_hmac) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX access_credentials_one_active_per_producer_uq
  ON qatra.access_credentials(producer_id, kind) WHERE revoked_at IS NULL;

CREATE TABLE qatra.sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producer_id   uuid NOT NULL REFERENCES qatra.producers(id) ON DELETE CASCADE,
  token_hash    bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32), -- SHA-256 of the opaque token
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  revoked_at    timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX sessions_producer_idx ON qatra.sessions(producer_id);

-- ---------------------------------------------------------------------------
-- IoT devices (smart still box, orchard sensor)
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.devices (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind              text NOT NULL CHECK (kind IN ('still_box', 'orchard_sensor')),
  hardware_id       text NOT NULL UNIQUE,          -- ESP32 chip id / MAC
  mqtt_username     text NOT NULL UNIQUE,          -- topic segment qatra/v1/dev/{mqtt_username}/...
  workshop_id       uuid REFERENCES qatra.workshops(id) ON DELETE SET NULL, -- NULL = unassigned
  label             text CHECK (char_length(label) <= 80),
  firmware_version  text,
  online            boolean NOT NULL DEFAULT false,
  last_seen_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX devices_workshop_idx ON qatra.devices(workshop_id);
CREATE TRIGGER devices_touch BEFORE UPDATE ON qatra.devices
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Distillation batches and their measurements.
-- Manual entry and the smart still box write the SAME entities; only
-- `origin` / `source` differ.
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.distillation_batches (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- workshop at creation time: history stays with it even if a device is reassigned
  workshop_id            uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE RESTRICT,
  -- may be unknown while a box batch is still open (screen-less box, see ARCHITECTURE A5)
  product_type           text REFERENCES qatra.product_types(code),
  batch_code             text NOT NULL UNIQUE,
  distilled_on           date NOT NULL,
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'complete', 'cancelled')),
  origin                 text NOT NULL CHECK (origin IN ('manual', 'device')),
  device_id              uuid REFERENCES qatra.devices(id) ON DELETE RESTRICT,
  device_batch_ref       text,   -- batch id assigned by a (possibly offline) box
  client_ref             uuid,   -- idempotency key sent by the app
  -- Calculated on the backend: floral water (kg) / flowers distilled (kg). §2.6
  -- Indicative traceability indicator, never a purity certificate.
  ratio                  numeric(7,4) CHECK (ratio > 0),
  ratio_formula_version  smallint,
  completed_at           timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((ratio IS NULL) = (ratio_formula_version IS NULL)),
  CHECK (status <> 'complete' OR (ratio IS NOT NULL AND product_type IS NOT NULL AND completed_at IS NOT NULL)),
  CHECK (status = 'open' OR product_type IS NOT NULL),
  CHECK (origin <> 'device' OR (device_id IS NOT NULL AND device_batch_ref IS NOT NULL)),
  CHECK (device_batch_ref IS NULL OR device_id IS NOT NULL),
  UNIQUE (device_id, device_batch_ref),
  UNIQUE (workshop_id, client_ref)
);
CREATE INDEX batches_workshop_date_idx
  ON qatra.distillation_batches(workshop_id, distilled_on DESC, created_at DESC);
CREATE TRIGGER batches_touch BEFORE UPDATE ON qatra.distillation_batches
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

CREATE TABLE qatra.measurements (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id       uuid NOT NULL REFERENCES qatra.distillation_batches(id) ON DELETE RESTRICT,
  kind           text NOT NULL CHECK (kind IN ('flower_weight', 'floral_water_weight', 'cooling_water_temp')),
  value          numeric(9,3) NOT NULL,
  unit           text NOT NULL CHECK (unit IN ('kg', 'celsius')),
  source         text NOT NULL CHECK (source IN ('manual', 'device_mqtt', 'device_ble', 'collection_point')),
  device_id      uuid REFERENCES qatra.devices(id) ON DELETE RESTRICT,
  device_msg_id  text,          -- "<boot>-<seq>" from the device: dedupe key across transports
  measured_at    timestamptz,   -- NULL when the device clock was never synchronised
  time_quality   text NOT NULL CHECK (time_quality IN ('user_entered', 'device_rtc', 'device_ntp', 'estimated', 'server_received')),
  -- A correction inserts a new row and clears this flag on the old one.
  is_current     boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (kind IN ('flower_weight', 'floral_water_weight') AND unit = 'kg' AND value > 0)
    OR (kind = 'cooling_water_temp' AND unit = 'celsius')
  ),
  CHECK ((source = 'manual') = (device_id IS NULL)),
  CHECK ((device_id IS NULL) = (device_msg_id IS NULL)),
  UNIQUE (device_id, device_msg_id)
);
CREATE INDEX measurements_batch_idx ON qatra.measurements(batch_id);
CREATE UNIQUE INDEX measurements_one_current_weight_uq
  ON qatra.measurements(batch_id, kind)
  WHERE is_current AND kind IN ('flower_weight', 'floral_water_weight');

-- Convenient read model: batch + its current weights. security_invoker keeps RLS.
CREATE VIEW qatra.batch_summary WITH (security_invoker = true) AS
SELECT b.*,
       fw.value AS flowers_kg,
       ww.value AS floral_water_kg
FROM qatra.distillation_batches b
LEFT JOIN qatra.measurements fw
  ON fw.batch_id = b.id AND fw.kind = 'flower_weight' AND fw.is_current
LEFT JOIN qatra.measurements ww
  ON ww.batch_id = b.id AND ww.kind = 'floral_water_weight' AND ww.is_current;

-- ---------------------------------------------------------------------------
-- Stock foundation: bottles are always traceable to their batch.
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.bottles (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id     uuid NOT NULL REFERENCES qatra.distillation_batches(id) ON DELETE RESTRICT,
  bottle_code  text NOT NULL UNIQUE,   -- printed number, e.g. 'ZH-3T36WY' (Fig. 4)
  volume_ml    integer NOT NULL CHECK (volume_ml > 0),
  -- Current state; changed only by the stock service, in the same transaction
  -- as the stock_movements row that records the change.
  status       text NOT NULL DEFAULT 'in_stock' CHECK (status IN ('in_stock', 'reserved', 'sold', 'withdrawn')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bottles_batch_idx ON qatra.bottles(batch_id);
CREATE TRIGGER bottles_touch BEFORE UPDATE ON qatra.bottles
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

-- Public, unguessable token behind each bottle's QR page. No producer data.
CREATE TABLE qatra.qr_codes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bottle_id     uuid NOT NULL UNIQUE REFERENCES qatra.bottles(id) ON DELETE RESTRICT,
  public_token  text NOT NULL UNIQUE CHECK (char_length(public_token) >= 22),
  created_at    timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);

-- Append-only audit of stock changes (order_id / sale_id FKs added with those tables).
CREATE TABLE qatra.stock_movements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bottle_id    uuid NOT NULL REFERENCES qatra.bottles(id) ON DELETE RESTRICT,
  movement     text NOT NULL CHECK (movement IN ('bottled', 'reserved', 'released', 'sold', 'withdrawn')),
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  order_id     uuid,
  sale_id      uuid,
  note         text CHECK (char_length(note) <= 280)
);
CREATE INDEX stock_movements_bottle_idx ON qatra.stock_movements(bottle_id, occurred_at);

-- ---------------------------------------------------------------------------
-- Offline synchronisation log (one row per sync session / backlog flush).
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.sync_events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id    uuid REFERENCES qatra.devices(id) ON DELETE SET NULL,
  channel      text NOT NULL CHECK (channel IN ('mqtt_live', 'mqtt_backlog', 'ble_relay', 'collection_point')),
  received     integer NOT NULL DEFAULT 0 CHECK (received >= 0),
  accepted     integer NOT NULL DEFAULT 0 CHECK (accepted >= 0),
  duplicates   integer NOT NULL DEFAULT 0 CHECK (duplicates >= 0),
  rejected     integer NOT NULL DEFAULT 0 CHECK (rejected >= 0),
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  CHECK (accepted + duplicates + rejected <= received)
);
CREATE INDEX sync_events_device_idx ON qatra.sync_events(device_id, started_at DESC);
