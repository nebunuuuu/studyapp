-- Durable receipts: no note contents, task titles, or authentication tokens.
-- Creation and deletion receipts commit in the same transaction as the mutation.
CREATE TABLE IF NOT EXISTS offline_lifecycle_receipts (
  user_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('note','task')),
  entity_id text NOT NULL,
  operation text NOT NULL CHECK (operation IN ('create','delete')),
  attempt_id text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,kind,entity_id,operation)
);
