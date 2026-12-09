-- Group D: orchard sensor (§2.6). "A soil-moisture sensor monitors water
-- availability around the trees and triggers a simple voice or visual
-- recommendation to water when the moisture level falls below a predefined
-- threshold. Irrigation recommendations are issued at most once every 12 hours."
--
-- The threshold is set per sensor by the admin when the sensor is installed,
-- from its own readings in that soil. No default: the document gives none.

-- 1. The sensor's settings follow its device. Its workshop is the device's
--    (one place to change when it is moved); no copy here.
DROP POLICY orchard_sensors_own ON qatra.orchard_sensors;
DROP POLICY sensor_readings_own ON qatra.sensor_readings;
ALTER TABLE qatra.orchard_sensors DROP COLUMN workshop_id;
-- ESP32 ADC: 12 bits. Capacitive sensor: the raw value RISES as the soil dries.
ALTER TABLE qatra.orchard_sensors
  ADD CONSTRAINT orchard_sensors_threshold_check CHECK (moisture_threshold BETWEEN 0 AND 4095);
CREATE POLICY orchard_sensors_own ON qatra.orchard_sensors FOR SELECT TO qatra_app
  USING (EXISTS (SELECT 1 FROM qatra.devices d
                 WHERE d.id = device_id AND d.workshop_id IS NOT NULL AND qatra.owns_workshop(d.workshop_id)));

-- 2. Each reading belongs to the workshop the sensor was in when it was taken:
--    a sensor moved to another producer never shows her someone else's history.
ALTER TABLE qatra.sensor_readings
  ADD COLUMN workshop_id uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE CASCADE,
  ADD CONSTRAINT sensor_readings_soil_check CHECK (soil_moisture_raw BETWEEN 0 AND 4095),
  ADD CONSTRAINT sensor_readings_air_temp_check CHECK (air_temp_c BETWEEN -40 AND 80),   -- DHT22 range
  ADD CONSTRAINT sensor_readings_something_check
    CHECK (soil_moisture_raw IS NOT NULL OR air_temp_c IS NOT NULL OR air_humidity_pct IS NOT NULL);
CREATE INDEX sensor_readings_workshop_idx ON qatra.sensor_readings(workshop_id, orchard_sensor_id, measured_at DESC);
CREATE POLICY sensor_readings_own ON qatra.sensor_readings FOR SELECT TO qatra_app
  USING (qatra.owns_workshop(workshop_id));

-- 3. Watering recommendations are alerts too (same list, same "seen").
ALTER TABLE qatra.alerts
  ALTER COLUMN batch_id DROP NOT NULL,
  ALTER COLUMN value_c DROP NOT NULL,
  ALTER COLUMN threshold_c DROP NOT NULL,
  ADD COLUMN orchard_sensor_id uuid REFERENCES qatra.orchard_sensors(id) ON DELETE CASCADE,
  ADD COLUMN moisture_raw integer,          -- the reading that called for water
  ADD COLUMN moisture_threshold integer,    -- the sensor's threshold at that moment
  DROP CONSTRAINT alerts_kind_check,
  ADD CONSTRAINT alerts_kind_check CHECK (kind IN ('cooling_too_hot', 'orchard_dry')),
  ADD CONSTRAINT alerts_shape_check CHECK (
    (kind = 'cooling_too_hot' AND batch_id IS NOT NULL AND value_c IS NOT NULL AND threshold_c IS NOT NULL
       AND orchard_sensor_id IS NULL)
    OR (kind = 'orchard_dry' AND orchard_sensor_id IS NOT NULL AND moisture_raw IS NOT NULL
       AND moisture_threshold IS NOT NULL AND batch_id IS NULL));
