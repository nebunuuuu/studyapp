-- Additive; existing courses retain their default visual identity.
ALTER TABLE courses ADD COLUMN IF NOT EXISTS icon_key text NOT NULL DEFAULT 'book';
-- The API enforces the icon allowlist and pass access. Database bounds protect old clients.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='courses'::regclass AND conname='courses_icon_key_length') THEN
  ALTER TABLE courses ADD CONSTRAINT courses_icon_key_length CHECK (char_length(icon_key) BETWEEN 1 AND 32);
 END IF;
END $$;
