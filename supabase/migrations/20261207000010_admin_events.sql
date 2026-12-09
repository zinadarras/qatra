-- Group C: admin CLI (`npm run admin`). Every change made through it is
-- recorded here: what was done, to what, and when. Never a code or a password.
-- Not readable by producers (no grant to qatra_app).
CREATE TABLE qatra.admin_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  at          timestamptz NOT NULL DEFAULT now(),
  action      text NOT NULL CHECK (char_length(action) <= 40),
  target_id   uuid,
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  operator    text CHECK (char_length(operator) <= 80)   -- OS user that ran the CLI
);
CREATE INDEX admin_events_at_idx ON qatra.admin_events(at DESC);
ALTER TABLE qatra.admin_events ENABLE ROW LEVEL SECURITY;
