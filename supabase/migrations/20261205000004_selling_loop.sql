-- Selling loop (group A): sell/keep decision, bottling with QR labels,
-- public bottle page, pre-orders, souk days, sales and earnings.

-- ---------------------------------------------------------------------------
-- Sell or keep: only the producer decides whether a batch is for sale.
-- ---------------------------------------------------------------------------
ALTER TABLE qatra.distillation_batches
  ADD COLUMN sale_decision text NOT NULL DEFAULT 'undecided'
    CHECK (sale_decision IN ('undecided', 'sell', 'keep')),
  ADD COLUMN decided_at timestamptz,
  ADD CONSTRAINT batches_decision_needs_complete CHECK (sale_decision = 'undecided' OR status = 'complete');

-- The view lists b.* columns as they were when it was created: recreate it.
DROP VIEW qatra.batch_summary;
CREATE VIEW qatra.batch_summary WITH (security_invoker = true) AS
SELECT b.*,
       fw.value AS flowers_kg,
       ww.value AS floral_water_kg
FROM qatra.distillation_batches b
LEFT JOIN qatra.measurements fw
  ON fw.batch_id = b.id AND fw.kind = 'flower_weight' AND fw.is_current
LEFT JOIN qatra.measurements ww
  ON ww.batch_id = b.id AND ww.kind = 'floral_water_weight' AND ww.is_current;
GRANT SELECT ON qatra.batch_summary TO qatra_app;

-- ---------------------------------------------------------------------------
-- Bottles can be out at a souk; movements record taking and returning them.
-- ---------------------------------------------------------------------------
ALTER TABLE qatra.bottles DROP CONSTRAINT bottles_status_check;
ALTER TABLE qatra.bottles ADD CONSTRAINT bottles_status_check
  CHECK (status IN ('in_stock', 'at_souk', 'reserved', 'sold', 'withdrawn'));

ALTER TABLE qatra.stock_movements DROP CONSTRAINT stock_movements_movement_check;
ALTER TABLE qatra.stock_movements ADD CONSTRAINT stock_movements_movement_check
  CHECK (movement IN ('bottled', 'taken_to_souk', 'returned', 'reserved', 'released', 'sold', 'withdrawn'));

-- How many times the public page of a bottle was opened (buyer interest).
ALTER TABLE qatra.qr_codes ADD COLUMN scans integer NOT NULL DEFAULT 0 CHECK (scans >= 0);

-- ---------------------------------------------------------------------------
-- Souk day: bottles taken in the morning, returns and price in the evening.
-- sold = taken − returned.
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.souk_days (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id  uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE RESTRICT,
  market_name  text NOT NULL CHECK (char_length(market_name) BETWEEN 1 AND 80),
  opened_at    timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz,
  total_tnd    numeric(10,3) CHECK (total_tnd >= 0),
  CHECK ((closed_at IS NULL) = (total_tnd IS NULL))
);
-- At most one open souk day per workshop.
CREATE UNIQUE INDEX souk_days_one_open_uq ON qatra.souk_days(workshop_id) WHERE closed_at IS NULL;
CREATE INDEX souk_days_workshop_idx ON qatra.souk_days(workshop_id, opened_at DESC);

CREATE TABLE qatra.souk_day_bottles (
  souk_day_id  uuid NOT NULL REFERENCES qatra.souk_days(id) ON DELETE RESTRICT,
  bottle_id    uuid NOT NULL REFERENCES qatra.bottles(id) ON DELETE RESTRICT,
  taken_at     timestamptz NOT NULL DEFAULT now(),
  returned     boolean NOT NULL DEFAULT false,
  PRIMARY KEY (souk_day_id, bottle_id)
);
CREATE INDEX souk_day_bottles_bottle_idx ON qatra.souk_day_bottles(bottle_id);

ALTER TABLE qatra.sales
  ADD COLUMN souk_day_id uuid REFERENCES qatra.souk_days(id) ON DELETE SET NULL;
CREATE INDEX sales_sold_at_idx ON qatra.sales(sold_at DESC);

-- ---------------------------------------------------------------------------
-- Pre-orders from the public bottle page ("order again").
-- Privacy decision: the buyer gives a name and phone number so the producer
-- can call back; they are visible only to that producer (RLS), never public.
-- ---------------------------------------------------------------------------
ALTER TABLE qatra.orders
  ADD COLUMN source text NOT NULL DEFAULT 'reorder' CHECK (source IN ('reorder', 'shop')),
  ADD COLUMN volume_ml integer CHECK (volume_ml > 0),
  ADD COLUMN buyer_name text CHECK (char_length(buyer_name) BETWEEN 1 AND 80),
  ADD COLUMN buyer_phone text CHECK (buyer_phone ~ '^\+?[0-9 ]{6,20}$'),
  ADD COLUMN pickup_market text CHECK (char_length(pickup_market) <= 80),
  ADD COLUMN origin_bottle_id uuid REFERENCES qatra.bottles(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Row Level Security for the new operations.
-- ---------------------------------------------------------------------------
GRANT UPDATE (sale_decision, decided_at) ON qatra.distillation_batches TO qatra_app;

GRANT INSERT ON qatra.bottles TO qatra_app;
GRANT UPDATE (status) ON qatra.bottles TO qatra_app;
CREATE POLICY bottles_insert ON qatra.bottles FOR INSERT TO qatra_app
  WITH CHECK (qatra.owns_batch(batch_id));
CREATE POLICY bottles_update ON qatra.bottles FOR UPDATE TO qatra_app
  USING (qatra.owns_batch(batch_id)) WITH CHECK (qatra.owns_batch(batch_id));

GRANT INSERT ON qatra.qr_codes TO qatra_app;
CREATE POLICY qr_codes_insert ON qatra.qr_codes FOR INSERT TO qatra_app
  WITH CHECK (EXISTS (SELECT 1 FROM qatra.bottles b WHERE b.id = bottle_id AND qatra.owns_batch(b.batch_id)));

GRANT INSERT ON qatra.stock_movements TO qatra_app;
CREATE POLICY stock_movements_insert ON qatra.stock_movements FOR INSERT TO qatra_app
  WITH CHECK (EXISTS (SELECT 1 FROM qatra.bottles b WHERE b.id = bottle_id AND qatra.owns_batch(b.batch_id)));

ALTER TABLE qatra.souk_days ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON qatra.souk_days TO qatra_app;
GRANT UPDATE (closed_at, total_tnd) ON qatra.souk_days TO qatra_app;
CREATE POLICY souk_days_own ON qatra.souk_days FOR ALL TO qatra_app
  USING (qatra.owns_workshop(workshop_id)) WITH CHECK (qatra.owns_workshop(workshop_id));

ALTER TABLE qatra.souk_day_bottles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON qatra.souk_day_bottles TO qatra_app;
GRANT UPDATE (returned) ON qatra.souk_day_bottles TO qatra_app;
CREATE POLICY souk_day_bottles_own ON qatra.souk_day_bottles FOR ALL TO qatra_app
  USING (EXISTS (SELECT 1 FROM qatra.souk_days d WHERE d.id = souk_day_id AND qatra.owns_workshop(d.workshop_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM qatra.souk_days d WHERE d.id = souk_day_id AND qatra.owns_workshop(d.workshop_id)));

GRANT INSERT ON qatra.sales TO qatra_app;
CREATE POLICY sales_insert ON qatra.sales FOR INSERT TO qatra_app
  WITH CHECK (EXISTS (SELECT 1 FROM qatra.bottles b WHERE b.id = bottle_id AND qatra.owns_batch(b.batch_id)));

GRANT UPDATE (status) ON qatra.orders TO qatra_app;
CREATE POLICY orders_update ON qatra.orders FOR UPDATE TO qatra_app
  USING (qatra.owns_workshop(workshop_id)) WITH CHECK (qatra.owns_workshop(workshop_id));
