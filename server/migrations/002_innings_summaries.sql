BEGIN;

-- One AI (or template) summary per finished innings. highlights always holds exactly three lines.
CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id   text NOT NULL REFERENCES matches (id),
  innings    integer NOT NULL,
  summary    text NOT NULL,
  highlights jsonb NOT NULL CHECK (jsonb_typeof(highlights) = 'array' AND jsonb_array_length(highlights) = 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, innings)
);

COMMIT;
