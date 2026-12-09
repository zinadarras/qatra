-- Price suggestion (§2.6): "... never below production cost × 1.10".
-- QATRA records no costs: the admin enters an estimated production cost per
-- litre for each product (flowers, gas, bottle, label), from field data.
-- No default: until it is set, the floor is not applied and the app says so.
ALTER TABLE qatra.product_types
  ADD COLUMN cost_per_litre_tnd numeric(10,3) CHECK (cost_per_litre_tnd > 0);
