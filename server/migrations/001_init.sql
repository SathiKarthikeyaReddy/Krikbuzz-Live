BEGIN;

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id               text PRIMARY KEY,
  title            text NOT NULL,
  team_a           text NOT NULL,
  team_b           text NOT NULL,
  overs_per_innings integer NOT NULL CHECK (overs_per_innings > 0),
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- One row per delivery. seq is the per-match sequence clients use to replay.
-- ball_in_over is the 1-based legal ball the delivery belongs to (a wide shares
-- the number of the legal ball that follows it). The innings_* columns are the
-- running totals for the innings after this delivery.
CREATE TABLE IF NOT EXISTS balls (
  match_id            text NOT NULL REFERENCES matches (id),
  seq                 integer NOT NULL CHECK (seq > 0),
  innings             integer NOT NULL CHECK (innings > 0),
  batting_team        text NOT NULL,
  over                integer NOT NULL CHECK (over >= 0),
  ball_in_over        integer NOT NULL CHECK (ball_in_over BETWEEN 1 AND 6),
  legal               boolean NOT NULL,
  runs                integer NOT NULL CHECK (runs >= 0),
  extras              integer NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type          text CHECK (extra_type IN ('wide', 'noball')),
  wicket              boolean NOT NULL DEFAULT false,
  batter              text NOT NULL,
  bowler              text NOT NULL,
  commentary          text,
  innings_runs        integer NOT NULL,
  innings_wickets     integer NOT NULL,
  innings_legal_balls integer NOT NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);

CREATE INDEX IF NOT EXISTS balls_innings_over_idx ON balls (match_id, innings, over);

CREATE TABLE IF NOT EXISTS predictions (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id),
  match_id   text NOT NULL REFERENCES matches (id),
  innings    integer NOT NULL,
  over       integer NOT NULL,
  bucket     text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points     integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, match_id, innings, over)
);

CREATE INDEX IF NOT EXISTS predictions_match_idx ON predictions (match_id, innings, over);

CREATE TABLE IF NOT EXISTS chat_messages (
  id         bigserial PRIMARY KEY,
  match_id   text NOT NULL REFERENCES matches (id),
  user_id    uuid NOT NULL REFERENCES users (id),
  text       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_messages_match_idx ON chat_messages (match_id, id);

COMMIT;
