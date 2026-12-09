-- Group C: in-app alerts. When a still box reports cooling water at or above the
-- workshop's alert (cooling_alert_c), the backend records ONE alert for that
-- batch; the app shows it and the producer marks it seen. The box itself warns
-- locally (retained config, see docs/MQTT.md); this is the phone side.
CREATE TABLE qatra.alerts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id  uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE CASCADE,
  batch_id     uuid NOT NULL REFERENCES qatra.distillation_batches(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('cooling_too_hot')),
  value_c      numeric(5,2) NOT NULL,  -- the reading that reached the alert
  threshold_c  numeric(5,2) NOT NULL,  -- the workshop's alert at that moment
  created_at   timestamptz NOT NULL DEFAULT now(),
  seen_at      timestamptz,
  UNIQUE (batch_id, kind)              -- one alert per batch, not one per reading
);
CREATE INDEX alerts_unseen_idx ON qatra.alerts(workshop_id) WHERE seen_at IS NULL;

ALTER TABLE qatra.alerts ENABLE ROW LEVEL SECURITY;
-- Created by ingestion (system context). The producer reads hers and marks them seen.
GRANT SELECT ON qatra.alerts TO qatra_app;
GRANT UPDATE (seen_at) ON qatra.alerts TO qatra_app;
CREATE POLICY alerts_own_read ON qatra.alerts FOR SELECT TO qatra_app
  USING (qatra.owns_workshop(workshop_id));
CREATE POLICY alerts_own_seen ON qatra.alerts FOR UPDATE TO qatra_app
  USING (qatra.owns_workshop(workshop_id)) WITH CHECK (qatra.owns_workshop(workshop_id));
