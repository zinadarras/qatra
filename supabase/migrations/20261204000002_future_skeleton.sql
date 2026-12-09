-- Skeleton tables for later phases (orchard, market, orders, sales).
-- Columns are limited to what the project document justifies; business
-- operations on them are NOT implemented in Phase 1.

-- Orchard sensor configuration. The 12-hour alert rule (§2.6) uses last_alert_at.
-- The moisture threshold is "predefined" in the document but not given: NULL until calibrated.
CREATE TABLE qatra.orchard_sensors (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id           uuid NOT NULL UNIQUE REFERENCES qatra.devices(id) ON DELETE RESTRICT,
  workshop_id         uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE RESTRICT,
  label               text CHECK (char_length(label) <= 80),
  moisture_threshold  integer,          -- in the sensor's raw scale until calibration exists
  last_alert_at       timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orchard_sensors_workshop_idx ON qatra.orchard_sensors(workshop_id);
CREATE TRIGGER orchard_sensors_touch BEFORE UPDATE ON qatra.orchard_sensors
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

-- Capacitive soil moisture (raw ADC, no calibration curve in the document) + DHT22.
CREATE TABLE qatra.sensor_readings (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  orchard_sensor_id  uuid NOT NULL REFERENCES qatra.orchard_sensors(id) ON DELETE RESTRICT,
  soil_moisture_raw  integer,
  air_temp_c         numeric(5,2),
  air_humidity_pct   numeric(5,2) CHECK (air_humidity_pct BETWEEN 0 AND 100),
  measured_at        timestamptz,
  time_quality       text NOT NULL CHECK (time_quality IN ('device_rtc', 'device_ntp', 'estimated', 'server_received')),
  device_msg_id      text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (orchard_sensor_id, device_msg_id)
);
CREATE INDEX sensor_readings_sensor_time_idx ON qatra.sensor_readings(orchard_sensor_id, created_at DESC);

-- Reference prices: reported by producers at souks, or from the buyer/producer survey (§2.6).
CREATE TABLE qatra.market_prices (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_type           text NOT NULL REFERENCES qatra.product_types(code),
  market_name            text NOT NULL CHECK (char_length(market_name) BETWEEN 1 AND 80),
  price_per_litre_tnd    numeric(10,3) NOT NULL CHECK (price_per_litre_tnd > 0),
  observed_on            date NOT NULL,
  source                 text NOT NULL CHECK (source IN ('producer_report', 'survey')),
  reporting_producer_id  uuid REFERENCES qatra.producers(id) ON DELETE SET NULL,
  created_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX market_prices_lookup_idx ON qatra.market_prices(product_type, observed_on DESC);

-- Buyer pre-orders. Buyer contact details are deliberately not modelled yet
-- (privacy design to be decided with the shop phase).
CREATE TABLE qatra.orders (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id   uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE RESTRICT,
  product_type  text NOT NULL REFERENCES qatra.product_types(code),
  quantity      integer NOT NULL CHECK (quantity > 0),
  status        text NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'confirmed', 'ready', 'collected', 'cancelled')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_workshop_idx ON qatra.orders(workshop_id, created_at DESC);
CREATE TRIGGER orders_touch BEFORE UPDATE ON qatra.orders
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

-- A bottle is sold at most once.
CREATE TABLE qatra.sales (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bottle_id   uuid NOT NULL UNIQUE REFERENCES qatra.bottles(id) ON DELETE RESTRICT,
  order_id    uuid REFERENCES qatra.orders(id) ON DELETE SET NULL,
  price_tnd   numeric(10,3) NOT NULL CHECK (price_tnd >= 0),
  channel     text NOT NULL CHECK (char_length(channel) BETWEEN 1 AND 40),
  sold_at     timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE qatra.stock_movements
  ADD CONSTRAINT stock_movements_order_fk FOREIGN KEY (order_id) REFERENCES qatra.orders(id) ON DELETE SET NULL,
  ADD CONSTRAINT stock_movements_sale_fk  FOREIGN KEY (sale_id)  REFERENCES qatra.sales(id)  ON DELETE SET NULL;
