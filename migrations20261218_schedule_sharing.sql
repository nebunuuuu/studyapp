BEGIN;

CREATE TABLE public.schedule_shares (
    id UUID PRIMARY KEY,

    owner_user_id TEXT NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    code_hash TEXT NOT NULL UNIQUE,

    label TEXT NOT NULL DEFAULT '',

    schema_version SMALLINT NOT NULL DEFAULT 1,

    snapshot JSONB NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    expires_at TIMESTAMPTZ NOT NULL
        DEFAULT (NOW() + INTERVAL '7 days'),

    revoked_at TIMESTAMPTZ DEFAULT NULL,

    CONSTRAINT schedule_shares_valid_hash
        CHECK (code_hash ~ '^[0-9a-f]{64}$'),

    CONSTRAINT schedule_shares_valid_label
        CHECK (char_length(label) <= 120),

    CONSTRAINT schedule_shares_valid_version
        CHECK (schema_version > 0),

    CONSTRAINT schedule_shares_valid_snapshot
        CHECK (
            (
                jsonb_typeof(snapshot) = 'object'
                AND jsonb_typeof(snapshot -> 'courses') = 'array'
                AND jsonb_typeof(snapshot -> 'entries') = 'array'
            ) IS TRUE
        ),

    CONSTRAINT schedule_shares_snapshot_size
        CHECK (octet_length(snapshot::TEXT) <= 524288),

    CONSTRAINT schedule_shares_valid_expiry
        CHECK (
            expires_at > created_at
            AND expires_at <= created_at + INTERVAL '30 days'
        ),

    CONSTRAINT schedule_shares_valid_revocation
        CHECK (
            revoked_at IS NULL
            OR revoked_at >= created_at
        )
);


CREATE TABLE public.schedule_share_imports (
    share_id UUID NOT NULL
        REFERENCES public.schedule_shares(id)
        ON DELETE CASCADE,

    importer_user_id TEXT NOT NULL
        REFERENCES public.users(id)
        ON DELETE CASCADE,

    request_id UUID NOT NULL,

    request_fingerprint TEXT NOT NULL,

    result JSONB NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    PRIMARY KEY (
        share_id,
        importer_user_id,
        request_id
    ),

    CONSTRAINT schedule_share_imports_valid_result
        CHECK (jsonb_typeof(result) = 'object'),

    CONSTRAINT schedule_share_imports_valid_fingerprint
        CHECK (request_fingerprint ~ '^[0-9a-f]{64}$')
);


CREATE INDEX idx_schedule_shares_owner
ON public.schedule_shares (
    owner_user_id,
    created_at DESC
);

CREATE INDEX idx_schedule_shares_expiry
ON public.schedule_shares (expires_at);

CREATE INDEX idx_schedule_share_imports_user
ON public.schedule_share_imports (
    importer_user_id,
    created_at DESC
);

COMMIT;