-- Manual recovery, only when Step32 verification shows all four relations NULL.
-- Use this and Step32B INSTEAD of the combined Step32 migration.
-- One SQL statement; RLS and revocation are atomic with creation.
DO $step32a$
BEGIN
  CREATE TABLE public.tournaments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
    event_date date NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  );
  ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.tournaments FROM PUBLIC, anon, authenticated;
END;
$step32a$;
