-- Group E: field survey (§2.1). "Two KoboToolbox questionnaires, one for
-- producers and one for buyers ... record no names or phone numbers ...
-- Answers sync into the platform database to calibrate prices, market days
-- and quality thresholds." Used now by two rules of §2.6 ("where to sell"):
--   * other channels shown with the survey price once 3 sales support it;
--   * souks cited by at least 2 surveyed producers enter the calendar.
--
-- Separate schema, no link to producers or workshops: an interview is never
-- tied to an app account. The producer role (qatra_app) gets no access; only
-- the backend's system context reads it, and only in aggregate.
-- The tables mirror KoboToolbox: a corrected answer is updated, a deleted one
-- is deleted. Interviews without consent ("non") are never stored.

CREATE SCHEMA research;
REVOKE ALL ON SCHEMA research FROM PUBLIC;

-- One producer interview. `answers` keeps every simple answer as Kobo sent it
-- (minus the interviewer's name), for later calibration work.
CREATE TABLE research.producer_interviews (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kobo_id         bigint NOT NULL UNIQUE,         -- Kobo's _id: stable when an answer is corrected
  submitted_at    timestamptz,
  interview_date  date,
  village         text CHECK (char_length(village) <= 80),
  answers         jsonb NOT NULL,
  imported_at     timestamptz NOT NULL DEFAULT now()
);

-- "Her last distillations": one row each, as she told them.
CREATE TABLE research.interview_distillations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id       uuid NOT NULL REFERENCES research.producer_interviews(id) ON DELETE CASCADE,
  n                  smallint NOT NULL,
  product_type       text REFERENCES qatra.product_types(code),
  month              smallint CHECK (month BETWEEN 1 AND 12),
  flowers_kg         numeric(10,3) CHECK (flowers_kg > 0),
  water_l            numeric(10,3) CHECK (water_l > 0),
  ratio_l_per_kg     numeric(10,3),                 -- water_l / flowers_kg, when both are known
  duration_h         numeric(6,2) CHECK (duration_h >= 0),
  water_changes      smallint CHECK (water_changes >= 0),
  quality            text CHECK (char_length(quality) <= 20),
  UNIQUE (interview_id, n)
);

-- "Her sales": one row per sale she described.
CREATE TABLE research.interview_sales (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  interview_id          uuid NOT NULL REFERENCES research.producer_interviews(id) ON DELETE CASCADE,
  n                     smallint NOT NULL,
  product_type          text REFERENCES qatra.product_types(code),
  volume_ml             integer CHECK (volume_ml > 0),
  price_tnd             numeric(10,3) CHECK (price_tnd > 0),
  price_per_litre_tnd   numeric(10,3) CHECK (price_per_litre_tnd > 0),
  quantity              integer CHECK (quantity >= 0),
  channel               text CHECK (channel IN ('souk', 'maison', 'intermediaire', 'patissier', 'magasin', 'diaspora', 'autre')),
  period                text CHECK (char_length(period) <= 20),
  month                 smallint CHECK (month BETWEEN 1 AND 12),
  UNIQUE (interview_id, n)
);
CREATE INDEX interview_sales_channel_idx ON research.interview_sales(product_type, channel);

-- "The souks she goes to, and their day": feeds the selling calendar.
CREATE TABLE research.interview_souks (
  interview_id  uuid NOT NULL REFERENCES research.producer_interviews(id) ON DELETE CASCADE,
  souk_key      text NOT NULL CHECK (char_length(souk_key) BETWEEN 1 AND 80),  -- form id (nabeul…) or normalised free name
  souk_name     text NOT NULL CHECK (char_length(souk_name) BETWEEN 1 AND 80),  -- as typed, for display
  weekday       smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),              -- ISO, 1 = Monday
  PRIMARY KEY (interview_id, souk_key, weekday)
);

-- One buyer interview at a souk.
CREATE TABLE research.buyer_interviews (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kobo_id               bigint NOT NULL UNIQUE,
  submitted_at          timestamptz,
  interview_date        date,
  souk                  text CHECK (char_length(souk) <= 80),
  product_type          text REFERENCES qatra.product_types(code),
  volume_ml             integer CHECK (volume_ml > 0),
  price_tnd             numeric(10,3) CHECK (price_tnd > 0),
  price_per_litre_tnd   numeric(10,3) CHECK (price_per_litre_tnd > 0),
  pay_more_tnd          numeric(10,3) CHECK (pay_more_tnd >= 0),   -- extra she/he would pay for proven purity
  answers               jsonb NOT NULL,
  imported_at           timestamptz NOT NULL DEFAULT now()
);

-- Souks from the survey enter the selling calendar. They are recomputed at
-- every sync; rows entered by hand are never touched.
ALTER TABLE qatra.market_events
  ADD COLUMN survey_key text,
  ADD COLUMN cited_by   smallint CHECK (cited_by >= 0),
  ADD CONSTRAINT market_events_survey_check CHECK (
    (survey_key IS NULL AND cited_by IS NULL)
    OR (survey_key IS NOT NULL AND cited_by IS NOT NULL AND kind = 'souk' AND weekday IS NOT NULL));
CREATE UNIQUE INDEX market_events_survey_uq ON qatra.market_events(survey_key, weekday) WHERE survey_key IS NOT NULL;
