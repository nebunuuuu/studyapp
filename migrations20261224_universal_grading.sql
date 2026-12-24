-- Orbivyx 30.3.2 — additive, existing NULL means legacy weighted grading.
-- Execute in a transaction. No existing grades or course data are changed.
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.courses ADD COLUMN IF NOT EXISTS grading_policy jsonb;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='courses'
      AND column_name='grading_policy' AND udt_name='jsonb' AND is_nullable='YES'
  ) THEN
    RAISE EXCEPTION 'grading_policy exists with an unexpected definition';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.courses'::regclass
      AND conname='courses_grading_policy_object_check'
  ) THEN
    ALTER TABLE public.courses ADD CONSTRAINT courses_grading_policy_object_check
      CHECK (grading_policy IS NULL OR jsonb_typeof(grading_policy)='object');
  END IF;
END $$;
