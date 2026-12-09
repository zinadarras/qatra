-- Group C: cooling-water alert. Each workshop sets the temperature above which
-- its still box warns that the cooling water is too hot. No default: the
-- project document gives no value ("once calibrated"), so there is no alert
-- until the workshop sets one.
ALTER TABLE qatra.workshops
  ADD COLUMN cooling_alert_c numeric(5,2) CHECK (cooling_alert_c BETWEEN 1 AND 99);

COMMENT ON COLUMN qatra.workshops.cooling_alert_c IS
  'Cooling-water alert threshold in °C; NULL = no alert. Sent to the workshop''s boxes on their retained MQTT config topic.';

-- The producer may change this one setting of her own workshop, nothing else.
GRANT UPDATE (cooling_alert_c) ON qatra.workshops TO qatra_app;
CREATE POLICY workshops_own_update ON qatra.workshops FOR UPDATE TO qatra_app
  USING (producer_id = qatra.current_producer_id())
  WITH CHECK (producer_id = qatra.current_producer_id());
