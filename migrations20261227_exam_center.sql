-- Additive, per-account, versioned Exam Command Center cloud data.
CREATE TABLE IF NOT EXISTS exam_center_vault (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  plan jsonb NOT NULL CHECK (jsonb_typeof(plan) = 'object' AND octet_length(plan::text) <= 400000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
