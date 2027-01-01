-- Apply once to the verified AWS PostgreSQL database as the backend role.
-- Independent of the user, session and vault tables.
CREATE TABLE public.stell_project_progress (
    owner_hash varchar(64) PRIMARY KEY CHECK (owner_hash ~ '^[a-f0-9]{64}$'),
    revision uuid NOT NULL,
    board jsonb NOT NULL CHECK (jsonb_typeof(board) = 'object'),
    updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.stell_project_progress FROM PUBLIC;
