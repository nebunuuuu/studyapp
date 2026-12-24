    BEGIN;

CREATE TABLE public.schedule_share_lookup_limits (
    user_id TEXT PRIMARY KEY
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    window_started_at TIMESTAMPTZ NOT NULL
        DEFAULT NOW(),

    attempts SMALLINT NOT NULL DEFAULT 1,

    CONSTRAINT schedule_share_lookup_valid_attempts
        CHECK (attempts BETWEEN 1 AND 21)
);

COMMIT; 