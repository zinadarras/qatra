-- Online shop (group B, part 1): her offers, a public catalogue, orders with a
-- tracking code, payment on pickup, and bottles reserved for accepted orders.

-- ---------------------------------------------------------------------------
-- Offers: what she puts in the shop, one per product and bottle size.
-- The quantity is never typed: it is computed from her labelled bottles that
-- she decided to sell ("نبيع"), in stock, minus orders not yet accepted.
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.shop_offers (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workshop_id   uuid NOT NULL REFERENCES qatra.workshops(id) ON DELETE RESTRICT,
  product_type  text NOT NULL REFERENCES qatra.product_types(code),
  volume_ml     integer NOT NULL CHECK (volume_ml > 0),
  price_tnd     numeric(10,3) NOT NULL CHECK (price_tnd > 0),
  -- where and how the buyer collects it, e.g. "سوق نابل، نهار الخميس"
  pickup        text NOT NULL CHECK (char_length(pickup) BETWEEN 2 AND 120),
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workshop_id, product_type, volume_ml)
);
CREATE TRIGGER shop_offers_touch BEFORE UPDATE ON qatra.shop_offers
  FOR EACH ROW EXECUTE FUNCTION qatra.touch_updated_at();

ALTER TABLE qatra.shop_offers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON qatra.shop_offers TO qatra_app;
GRANT UPDATE (price_tnd, pickup, active) ON qatra.shop_offers TO qatra_app;
CREATE POLICY shop_offers_own ON qatra.shop_offers FOR ALL TO qatra_app
  USING (qatra.owns_workshop(workshop_id)) WITH CHECK (qatra.owns_workshop(workshop_id));

-- ---------------------------------------------------------------------------
-- Shop orders reuse qatra.orders (source = 'shop').
-- The unit price is frozen when the buyer orders. The tracking code lets the
-- buyer follow the order without an account; it reveals no personal data.
-- ---------------------------------------------------------------------------
ALTER TABLE qatra.orders
  ADD COLUMN offer_id        uuid REFERENCES qatra.shop_offers(id) ON DELETE SET NULL,
  ADD COLUMN unit_price_tnd  numeric(10,3) CHECK (unit_price_tnd > 0),
  ADD COLUMN tracking_code   text UNIQUE CHECK (tracking_code ~ '^C-[2-9A-HJ-NP-Z]{8}$'),
  ADD COLUMN buyer_message   text CHECK (char_length(buyer_message) <= 300),
  ADD CONSTRAINT orders_shop_fields CHECK (
    source <> 'shop' OR (unit_price_tnd IS NOT NULL AND tracking_code IS NOT NULL AND volume_ml IS NOT NULL));
CREATE INDEX orders_buyer_phone_idx ON qatra.orders(buyer_phone, created_at DESC);

-- ---------------------------------------------------------------------------
-- Reservation: when she accepts a shop order, that many bottles are set
-- aside for it (status 'reserved'), so they are not taken to the souk.
-- ---------------------------------------------------------------------------
ALTER TABLE qatra.bottles
  ADD COLUMN reserved_for_order_id uuid REFERENCES qatra.orders(id) ON DELETE SET NULL,
  ADD CONSTRAINT bottles_reservation CHECK ((status = 'reserved') = (reserved_for_order_id IS NOT NULL) OR status = 'sold');
CREATE INDEX bottles_reserved_for_idx ON qatra.bottles(reserved_for_order_id) WHERE reserved_for_order_id IS NOT NULL;
GRANT UPDATE (reserved_for_order_id) ON qatra.bottles TO qatra_app;
