-- Requires the admin access check installed by Step 30B.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS public.minton_page_visibility (
    id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    leaderboard_visible boolean NOT NULL DEFAULT true,
    points_visible boolean NOT NULL DEFAULT true
);

INSERT INTO public.minton_page_visibility (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.minton_page_visibility ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.minton_page_visibility FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.minton_page_visibility TO anon, authenticated;
GRANT UPDATE (leaderboard_visible, points_visible) ON public.minton_page_visibility TO authenticated;

DROP POLICY IF EXISTS page_visibility_public_read ON public.minton_page_visibility;
CREATE POLICY page_visibility_public_read ON public.minton_page_visibility
    FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS page_visibility_admin_update ON public.minton_page_visibility;
CREATE POLICY page_visibility_admin_update ON public.minton_page_visibility
    FOR UPDATE TO authenticated
    USING ((SELECT public.minton_is_admin()))
    WITH CHECK ((SELECT public.minton_is_admin()));

DO $realtime$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'minton_page_visibility'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.minton_page_visibility;
    END IF;
END;
$realtime$;

COMMIT;
