-- Additive, per-account versioned notebook vault. No changes to existing rows.
CREATE TABLE IF NOT EXISTS math_notebook_vault (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision >= 1),
  books jsonb NOT NULL CHECK (jsonb_typeof(books) = 'array' AND jsonb_array_length(books) <= 20),
  updated_at timestamptz NOT NULL DEFAULT now()
);
