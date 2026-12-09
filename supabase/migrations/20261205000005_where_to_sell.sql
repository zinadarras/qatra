-- "Where to sell" (group B, part 2): souk prices seen by producers, a selling
-- calendar, and public reference prices. Every figure is shown as indicative.

-- ---------------------------------------------------------------------------
-- Souk prices reported by producers ("I saw the price at the souk").
-- She reports the price of one bottle of a given size; the price per litre is
-- derived. One report per producer, product, market, size and day (a new
-- report the same day replaces hers), so one person cannot flood a median.
-- Reports are only ever shown aggregated, never with who reported them.
-- ---------------------------------------------------------------------------
ALTER TABLE qatra.market_prices
  ADD COLUMN volume_ml integer CHECK (volume_ml > 0),
  ADD COLUMN price_per_bottle_tnd numeric(10,3) CHECK (price_per_bottle_tnd > 0);
CREATE UNIQUE INDEX market_prices_one_report_per_day_uq
  ON qatra.market_prices (reporting_producer_id, product_type, market_name, volume_ml, observed_on)
  WHERE source = 'producer_report';

GRANT INSERT ON qatra.market_prices TO qatra_app;
GRANT UPDATE (price_per_litre_tnd, price_per_bottle_tnd) ON qatra.market_prices TO qatra_app;
GRANT SELECT ON qatra.market_prices TO qatra_app;
CREATE POLICY market_prices_own ON qatra.market_prices FOR ALL TO qatra_app
  USING (reporting_producer_id = qatra.current_producer_id())
  WITH CHECK (reporting_producer_id = qatra.current_producer_id() AND source = 'producer_report');

-- ---------------------------------------------------------------------------
-- Selling calendar: weekly souks, festivals, fairs and demand peaks.
-- Reference data (not per producer); dates of religious holidays follow the
-- lunar calendar and must be confirmed every year (to_confirm).
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.market_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_ar     text NOT NULL CHECK (char_length(name_ar) BETWEEN 1 AND 120),
  name_fr     text NOT NULL CHECK (char_length(name_fr) BETWEEN 1 AND 120),
  name_en     text NOT NULL CHECK (char_length(name_en) BETWEEN 1 AND 120),
  kind        text NOT NULL CHECK (kind IN ('souk', 'festival', 'fair', 'peak')),
  place       text CHECK (char_length(place) <= 80),
  -- weekly souks: ISO day of week, 1 = Monday … 7 = Sunday
  weekday     smallint CHECK (weekday BETWEEN 1 AND 7),
  starts_on   date,
  ends_on     date,
  note        text CHECK (char_length(note) <= 300),
  to_confirm  boolean NOT NULL DEFAULT true,
  source      text NOT NULL CHECK (char_length(source) BETWEEN 1 AND 200),
  CHECK (ends_on IS NULL OR starts_on IS NOT NULL AND ends_on >= starts_on),
  CHECK (weekday IS NULL OR starts_on IS NULL)
);
ALTER TABLE qatra.market_events ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON qatra.market_events TO qatra_app;
CREATE POLICY market_events_read ON qatra.market_events FOR SELECT TO qatra_app USING (true);

-- From the reference implementation (config.PICS_DEMANDE and seed.py), all to confirm.
INSERT INTO qatra.market_events (name_ar, name_fr, name_en, kind, place, starts_on, ends_on, note, source) VALUES
  ('رمضان', 'Ramadan', 'Ramadan', 'peak', NULL, '2027-02-07', '2027-03-08',
   'Lunar calendar: confirm each year.', 'reference implementation (PICS_DEMANDE)'),
  ('عيد الفطر', 'Aïd el-Fitr', 'Eid al-Fitr', 'peak', NULL, '2027-03-09', '2027-03-11',
   'Lunar calendar: confirm each year.', 'reference implementation (PICS_DEMANDE)'),
  ('عيد الأضحى', 'Aïd el-Adha', 'Eid al-Adha', 'peak', NULL, '2027-05-15', '2027-05-18',
   'Lunar calendar: confirm each year.', 'reference implementation (PICS_DEMANDE)'),
  ('موسم الأعراس', 'Saison des mariages', 'Wedding season', 'peak', NULL, '2027-06-15', '2027-09-15',
   'Approximate.', 'reference implementation (PICS_DEMANDE)');
INSERT INTO qatra.market_events (name_ar, name_fr, name_en, kind, place, note, source) VALUES
  ('مهرجان الزهر', 'Festival de la fleur d''oranger', 'Orange blossom festival', 'festival', 'نابل',
   'During the bitter-orange flowering (spring).', 'reference implementation (seed.py)'),
  ('عيد الورد', 'Fête des roses', 'Rose festival', 'festival', 'أريانة',
   'Spring.', 'reference implementation (seed.py)'),
  ('صالون الصناعات التقليدية', 'Salon de la création artisanale', 'Handicraft fair', 'fair', 'الكرم',
   'Register several months ahead with the regional handicraft office.', 'reference implementation (seed.py)'),
  ('ArtiCrea', 'ArtiCrea', 'ArtiCrea', 'fair', 'الكرم',
   'October.', 'reference implementation (seed.py)');

-- ---------------------------------------------------------------------------
-- Public reference prices: published prices (press, online shops,
-- supermarkets), each with its source. Only TND prices are kept; export
-- prices in euros are left out (no reliable conversion for producers).
-- From the reference implementation, ia/donnees/prix_publics.csv (one geranium row whose
-- source link is a rose-water page was left out as unreliable).
-- ---------------------------------------------------------------------------
CREATE TABLE qatra.public_price_observations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_type  text NOT NULL REFERENCES qatra.product_types(code),
  channel       text NOT NULL CHECK (channel IN ('direct', 'fair', 'online_shop', 'supermarket')),
  volume_ml     integer NOT NULL CHECK (volume_ml > 0),
  price_tnd     numeric(10,3) NOT NULL CHECK (price_tnd > 0),
  year          smallint NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  place         text,
  source        text NOT NULL,
  url           text
);
ALTER TABLE qatra.public_price_observations ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON qatra.public_price_observations TO qatra_app;
CREATE POLICY public_prices_read ON qatra.public_price_observations FOR SELECT TO qatra_app USING (true);

INSERT INTO qatra.public_price_observations (product_type, channel, volume_ml, price_tnd, year, place, source, url) VALUES
  ('zhar', 'direct', 2000, 55, 2026, 'Nabeul', 'La Presse de Tunisie 15/03/2026', 'https://www.lapresse.tn/2026/03/15/eau-de-fleur-doranger-le-prix-dune-fashka-pourrait-atteindre-55-dinars/'),
  ('zhar', 'direct', 1000, 30, 2026, 'Kairouan', 'Assabah News 03/2026', 'https://www.assabahnews.tn/'),
  ('ward', 'direct', 1000, 45, 2026, 'Kairouan', 'Assabah News 03/2026', 'https://www.assabahnews.tn/'),
  ('atarchia', 'direct', 1000, 20, 2026, 'Kairouan', 'Assabah News 03/2026', 'https://www.assabahnews.tn/'),
  ('zhar', 'direct', 1000, 20, 2023, 'Nabeul', 'Sky News Arabia 2023', 'https://www.skynewsarabia.com/varieties/1611873'),
  ('zhar', 'fair', 1000, 50, 2023, 'Maamoura (Nabeul)', 'Zajel / Anadolu 05/2023', 'https://www.zajel.tn/2023/05/08/'),
  ('ward', 'fair', 1000, 47.5, 2023, 'Maamoura (Nabeul)', 'Zajel / Anadolu 05/2023', 'https://www.zajel.tn/2023/05/08/'),
  ('zhar', 'direct', 5000, 37.5, 2020, 'Nabeul', 'Kapitalis 07/03/2020', 'http://kapitalis.com/tunisie/2020/03/07/nabeul-la-saison-de-distillerie-des-fleurs-doranger-a-commence/'),
  ('zhar', 'direct', 5000, 37.5, 2018, 'Nabeul', 'Asharq Al-Awsat 2018', 'https://aawsat.com/home/article/1229231'),
  ('zhar', 'direct', 1000, 11, 2009, 'Nabeul', 'Turess 2009', 'https://www.turess.com/elilane/598'),
  ('zhar', 'online_shop', 250, 12.8, 2025, 'Cap Bon', 'seniatna.tn', 'https://seniatna.tn/'),
  ('ward', 'online_shop', 250, 13.2, 2025, 'Cap Bon', 'seniatna.tn', 'https://seniatna.tn/eaux-florales/'),
  ('atarchia', 'online_shop', 250, 10.4, 2025, 'Cap Bon', 'seniatna.tn', 'https://seniatna.tn/eau-de-geranium-250ml'),
  ('zhar', 'online_shop', 250, 17, 2026, 'Sidi Amor', 'jardins-sidiamor.com', 'https://www.jardins-sidiamor.com/produit/eau-de-fleurs-doranger/'),
  ('ward', 'online_shop', 1000, 35, 2025, 'Tunisie', 'miels-epiceries.com', 'https://miels-epiceries.com/produit/eau-de-rose-1l'),
  ('atarchia', 'online_shop', 1000, 17, 2024, 'Zaghouan / Cap Bon', 'miels-epiceries.com', 'https://miels-epiceries.com/product-category/les-eaux-florales'),
  ('atarchia', 'online_shop', 500, 9, 2024, 'Zaghouan / Cap Bon', 'miels-epiceries.com', 'https://miels-epiceries.com/product-category/les-eaux-florales'),
  ('atarchia', 'online_shop', 250, 5.5, 2024, 'Zaghouan / Cap Bon', 'miels-epiceries.com', 'https://miels-epiceries.com/produit/eau-de-geranium-250ml-attrchia'),
  ('ward', 'online_shop', 250, 25, 2026, 'Tunisie', 'soukelkahina.tn', 'https://soukelkahina.tn/fr/hydrolats/5146-eau-de-rose-250ml.html'),
  ('atarchia', 'online_shop', 750, 25, 2026, 'Cap Bon', 'soukelkahina.tn', 'https://soukelkahina.tn/fr/hydrolats/3163-eau-de-g%C3%A9ranium-750ml-les-1000-saveurs-du-capbon.html'),
  ('zhar', 'supermarket', 1000, 12.2, 2026, 'Tunisie', 'savanna.tn (Quintessences)', 'https://www.savanna.tn/'),
  ('zhar', 'supermarket', 250, 4.3, 2026, 'Tunisie', 'savanna.tn (Quintessences)', 'https://www.savanna.tn/'),
  ('atarchia', 'supermarket', 250, 4.38, 2026, 'Tunisie', 'founa.com (Quintessences)', 'https://alimentation.founa.com/'),
  ('atarchia', 'supermarket', 500, 7.13, 2026, 'Tunisie', 'founa.com (Quintessences)', 'https://alimentation.founa.com/');
