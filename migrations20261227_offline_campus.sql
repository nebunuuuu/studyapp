-- Additive idempotency receipts; contains no study data, tokens, or credentials.
CREATE TABLE IF NOT EXISTS offline_campus_receipts (
  user_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('schedule','attendance')),
  attempt_id text NOT NULL,
  payload_hash text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,kind,attempt_id)
);
