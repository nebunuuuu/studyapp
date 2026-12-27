-- Extend the existing receipt allow-list. No grade values are stored in the ledger.
ALTER TABLE offline_lifecycle_receipts
  DROP CONSTRAINT IF EXISTS offline_lifecycle_receipts_kind_check;
ALTER TABLE offline_lifecycle_receipts
  ADD CONSTRAINT offline_lifecycle_receipts_kind_check
  CHECK (kind IN ('note','task','grade'));
