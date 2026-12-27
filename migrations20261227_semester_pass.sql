-- Additive, isolated simulated entitlement and durable purchase receipts.
-- No existing Pro subscription, wallet or Magic Notebook records are modified.
CREATE TABLE IF NOT EXISTS semester_pass_entitlements (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS semester_pass_purchases (
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  request_id text NOT NULL,
  method text NOT NULL CHECK (method IN ('demo_ron','orbit_points')),
  points_spent integer NOT NULL CHECK (points_spent >= 0),
  simulated_price_bani integer NOT NULL CHECK (simulated_price_bani >= 0),
  granted_until timestamptz NOT NULL,
  purchased_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, request_id)
);
