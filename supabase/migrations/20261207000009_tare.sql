-- Group C: remote tare. The producer zeroes her box's scale from the phone
-- (e.g. with the empty bucket on it). The box answers on `up` (tare_result).
--
-- History is kept: every tare, asked from the phone or done with the box's own
-- button, stays here for good (no DELETE grant). Taring never touches weights
-- already recorded; it only changes the zero of the next weighings.
CREATE TABLE qatra.tare_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id      uuid NOT NULL REFERENCES qatra.devices(id) ON DELETE CASCADE,
  workshop_id    uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE CASCADE,
  source         text NOT NULL CHECK (source IN ('app', 'box')),
  requested_by   uuid REFERENCES qatra.producers(id) ON DELETE SET NULL, -- app only
  status         text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'done', 'failed')),
  requested_at   timestamptz NOT NULL DEFAULT now(),
  answered_at    timestamptz,
  removed_g      integer CHECK (removed_g BETWEEN -200000 AND 200000), -- weight zeroed away (the container), g
  reason         text CHECK (char_length(reason) <= 40),                -- why the box could not tare
  device_msg_id  text,                                                   -- the box's answer (dedupe)
  UNIQUE (device_id, device_msg_id),
  CHECK (source = 'app' OR requested_by IS NULL)                     -- a box tare has no requester
);
CREATE INDEX tare_events_device_idx ON qatra.tare_events(device_id, requested_at DESC);

ALTER TABLE qatra.tare_events ENABLE ROW LEVEL SECURITY;
-- She reads her history and asks for a tare on her own box. Answers are written
-- by ingestion (system context).
GRANT SELECT, INSERT ON qatra.tare_events TO qatra_app;
CREATE POLICY tare_events_own_read ON qatra.tare_events FOR SELECT TO qatra_app
  USING (qatra.owns_workshop(workshop_id));
CREATE POLICY tare_events_own_request ON qatra.tare_events FOR INSERT TO qatra_app
  WITH CHECK (
    qatra.owns_workshop(workshop_id)
    AND source = 'app' AND status = 'sent'
    AND requested_by = qatra.current_producer_id()
    AND EXISTS (SELECT 1 FROM qatra.devices d WHERE d.id = device_id AND d.workshop_id = tare_events.workshop_id)
  );
