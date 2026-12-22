BEGIN;

-- One Web Push subscription per browser endpoint, for the wickets of one match.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint   text PRIMARY KEY,
  p256dh     text NOT NULL,
  auth       text NOT NULL,
  match_id   text NOT NULL REFERENCES matches (id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS push_subscriptions_match_idx ON push_subscriptions (match_id);

COMMIT;
