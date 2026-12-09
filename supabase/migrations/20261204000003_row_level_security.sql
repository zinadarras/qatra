-- Row Level Security: second wall behind backend authorisation.
-- Every producer request runs as `qatra_app` with `qatra.producer_id` set
-- (see backend/src/db/tx.ts). Tables with no policy for qatra_app are
-- invisible to it. Supabase's `anon` / `authenticated` roles get nothing.

CREATE OR REPLACE FUNCTION qatra.current_producer_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('qatra.producer_id', true), '')::uuid
$$;

-- True if the workshop belongs to the producer of the current request.
CREATE OR REPLACE FUNCTION qatra.owns_workshop(wid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM qatra.workshops w
    WHERE w.id = wid AND w.producer_id = qatra.current_producer_id()
  )
$$;

CREATE OR REPLACE FUNCTION qatra.owns_batch(bid uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM qatra.distillation_batches b
    WHERE b.id = bid AND qatra.owns_workshop(b.workshop_id)
  )
$$;

-- Lock the schema down, then grant the minimum.
REVOKE ALL ON SCHEMA qatra FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA qatra FROM anon';
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA qatra FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA qatra FROM authenticated';
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA qatra FROM authenticated';
  END IF;
END $$;

GRANT USAGE ON SCHEMA qatra TO qatra_app;
GRANT EXECUTE ON FUNCTION qatra.current_producer_id(), qatra.owns_workshop(uuid), qatra.owns_batch(uuid) TO qatra_app;

-- Enable RLS everywhere (also on tables qatra_app cannot touch at all).
ALTER TABLE qatra.product_types         ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.producers             ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.workshops             ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.access_credentials    ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.sessions              ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.devices               ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.distillation_batches  ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.measurements          ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.bottles               ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.qr_codes              ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.stock_movements       ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.sync_events           ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.orchard_sensors       ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.sensor_readings       ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.market_prices         ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.orders                ENABLE ROW LEVEL SECURITY;
ALTER TABLE qatra.sales                 ENABLE ROW LEVEL SECURITY;
-- access_credentials, sessions, sync_events, market_prices: no grant, system context only.

-- Reference data
GRANT SELECT ON qatra.product_types TO qatra_app;
CREATE POLICY product_types_read ON qatra.product_types FOR SELECT TO qatra_app USING (true);

-- Own producer row only
GRANT SELECT ON qatra.producers TO qatra_app;
CREATE POLICY producers_own ON qatra.producers FOR SELECT TO qatra_app
  USING (id = qatra.current_producer_id());

GRANT SELECT ON qatra.workshops TO qatra_app;
CREATE POLICY workshops_own ON qatra.workshops FOR SELECT TO qatra_app
  USING (producer_id = qatra.current_producer_id());

GRANT SELECT ON qatra.devices TO qatra_app;
CREATE POLICY devices_own ON qatra.devices FOR SELECT TO qatra_app
  USING (qatra.owns_workshop(workshop_id));

-- Batches: producers create MANUAL batches only; device batches come from ingestion.
GRANT SELECT, INSERT, UPDATE ON qatra.distillation_batches TO qatra_app;
CREATE POLICY batches_read ON qatra.distillation_batches FOR SELECT TO qatra_app
  USING (qatra.owns_workshop(workshop_id));
CREATE POLICY batches_insert ON qatra.distillation_batches FOR INSERT TO qatra_app
  WITH CHECK (qatra.owns_workshop(workshop_id) AND origin = 'manual');
CREATE POLICY batches_update ON qatra.distillation_batches FOR UPDATE TO qatra_app
  USING (qatra.owns_workshop(workshop_id))
  WITH CHECK (qatra.owns_workshop(workshop_id));

-- Measurements: producers add MANUAL measurements only.
GRANT SELECT, INSERT ON qatra.measurements TO qatra_app;
GRANT UPDATE (is_current) ON qatra.measurements TO qatra_app;
CREATE POLICY measurements_read ON qatra.measurements FOR SELECT TO qatra_app
  USING (qatra.owns_batch(batch_id));
CREATE POLICY measurements_insert ON qatra.measurements FOR INSERT TO qatra_app
  WITH CHECK (qatra.owns_batch(batch_id) AND source = 'manual');
CREATE POLICY measurements_supersede ON qatra.measurements FOR UPDATE TO qatra_app
  USING (qatra.owns_batch(batch_id)) WITH CHECK (qatra.owns_batch(batch_id));

GRANT SELECT ON qatra.batch_summary TO qatra_app;

-- Stock (read-only for now; writes arrive with the bottling feature)
GRANT SELECT ON qatra.bottles TO qatra_app;
CREATE POLICY bottles_own ON qatra.bottles FOR SELECT TO qatra_app
  USING (qatra.owns_batch(batch_id));

GRANT SELECT ON qatra.qr_codes TO qatra_app;
CREATE POLICY qr_codes_own ON qatra.qr_codes FOR SELECT TO qatra_app
  USING (EXISTS (SELECT 1 FROM qatra.bottles b WHERE b.id = bottle_id AND qatra.owns_batch(b.batch_id)));

GRANT SELECT ON qatra.stock_movements TO qatra_app;
CREATE POLICY stock_movements_own ON qatra.stock_movements FOR SELECT TO qatra_app
  USING (EXISTS (SELECT 1 FROM qatra.bottles b WHERE b.id = bottle_id AND qatra.owns_batch(b.batch_id)));

-- Later-phase tables: read own rows only
GRANT SELECT ON qatra.orchard_sensors TO qatra_app;
CREATE POLICY orchard_sensors_own ON qatra.orchard_sensors FOR SELECT TO qatra_app
  USING (qatra.owns_workshop(workshop_id));

GRANT SELECT ON qatra.sensor_readings TO qatra_app;
CREATE POLICY sensor_readings_own ON qatra.sensor_readings FOR SELECT TO qatra_app
  USING (EXISTS (SELECT 1 FROM qatra.orchard_sensors s
                 WHERE s.id = orchard_sensor_id AND qatra.owns_workshop(s.workshop_id)));

GRANT SELECT ON qatra.orders TO qatra_app;
CREATE POLICY orders_own ON qatra.orders FOR SELECT TO qatra_app
  USING (qatra.owns_workshop(workshop_id));

GRANT SELECT ON qatra.sales TO qatra_app;
CREATE POLICY sales_own ON qatra.sales FOR SELECT TO qatra_app
  USING (EXISTS (SELECT 1 FROM qatra.bottles b WHERE b.id = bottle_id AND qatra.owns_batch(b.batch_id)));
