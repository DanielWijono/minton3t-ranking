-- Secure the supplied import functions and all direct ranking writes.
-- Run only after an actual Supabase Auth user has been added in Step 30A.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guard$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM minton_sync.admin_users a JOIN auth.users u ON u.id = a.user_id
                   WHERE u.email_confirmed_at IS NOT NULL) THEN
        RAISE EXCEPTION 'Register a confirmed Supabase Auth admin before the access cutover.';
    END IF;
END;
$guard$;

CREATE OR REPLACE FUNCTION public.minton_is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $admin$
    SELECT EXISTS (SELECT 1 FROM minton_sync.admin_users WHERE user_id = auth.uid());
$admin$;
REVOKE ALL ON FUNCTION public.minton_is_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.minton_is_admin() TO authenticated;

-- Keep the already installed functions as implementation details. The two
-- authenticated wrappers check the allowlist before exercising owner rights.
CREATE OR REPLACE FUNCTION public.minton_admin_resolve_players(p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $resolver$
BEGIN
    IF NOT public.minton_is_admin() THEN
        RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE = '42501';
    END IF;
    RETURN public.minton_resolve_players(p_rows);
END;
$resolver$;

CREATE OR REPLACE FUNCTION public.minton_admin_import_rankings(
    p_kind text, p_rows jsonb, p_year integer DEFAULT NULL, p_month integer DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $import$
BEGIN
    IF NOT public.minton_is_admin() THEN
        RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE = '42501';
    END IF;
    RETURN public.minton_import_rankings(p_kind, p_rows, p_year, p_month);
END;
$import$;

REVOKE ALL ON FUNCTION public.minton_resolve_players(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.minton_import_rankings(text,jsonb,integer,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.minton_admin_resolve_players(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.minton_admin_import_rankings(text,jsonb,integer,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.minton_admin_resolve_players(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.minton_admin_import_rankings(text,jsonb,integer,integer) TO authenticated;

-- Remove table AND column write privileges. Column privileges survive a
-- table-level REVOKE, including the grants intentionally issued in Step 19.
DO $revoke$
DECLARE t text; c text;
BEGIN
    FOREACH t IN ARRAY ARRAY['players','leaderboard_stats','mvp_entries','mvp_periods','divisions'] LOOP
        EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
        SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position) INTO c
        FROM information_schema.columns WHERE table_schema = 'public' AND table_name = t;
        EXECUTE format('REVOKE INSERT (%s), UPDATE (%s), REFERENCES (%s) ON TABLE public.%I FROM PUBLIC, anon, authenticated', c, c, c, t);
    END LOOP;
END;
$revoke$;

-- Preserve the public player columns required by the previously deployed site.
-- Ensure authenticated non-admin accounts cannot gain access to registration data.
REVOKE SELECT ON TABLE public.players FROM PUBLIC, anon, authenticated;
DO $private$
DECLARE c text;
BEGIN
    SELECT string_agg(format('%I', column_name), ', ' ORDER BY ordinal_position) INTO c
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'players';
    EXECUTE format('REVOKE SELECT (%s) ON TABLE public.players FROM PUBLIC, anon, authenticated', c);
END;
$private$;
GRANT SELECT (id, username, full_name, initials, created_at, alternate_name, division_id)
ON TABLE public.players TO anon, authenticated;
GRANT SELECT ON public.minton_player_directory, public.minton_leaderboard_feed, public.minton_mvp_feed,
    public.divisions, public.mvp_periods, public.leaderboard_stats, public.mvp_entries TO anon, authenticated;

-- Fail the whole cutover on a leaked effective permission (including inherited
-- role grants), instead of reporting success for an incomplete restriction.
DO $verify$
DECLARE client_role text; t text;
BEGIN
    FOREACH client_role IN ARRAY ARRAY['anon','authenticated'] LOOP
        FOREACH t IN ARRAY ARRAY['players','leaderboard_stats','mvp_entries','mvp_periods','divisions'] LOOP
            IF has_any_column_privilege(client_role, 'public.'||t, 'INSERT,UPDATE,REFERENCES')
                OR has_table_privilege(client_role, 'public.'||t, 'DELETE,TRUNCATE,TRIGGER') THEN
                RAISE EXCEPTION 'Unexpected write privilege: % on %',client_role,t;
            END IF;
        END LOOP;
        IF has_column_privilege(client_role,'public.players','registered_id','SELECT')
            OR has_column_privilege(client_role,'public.players','registered_name','SELECT')
            OR has_column_privilege(client_role,'public.players','gender','SELECT')
            OR has_column_privilege(client_role,'public.players','birthday','SELECT')
            OR has_function_privilege(client_role,'public.minton_import_rankings(text,jsonb,integer,integer)','EXECUTE')
            OR has_function_privilege(client_role,'public.minton_resolve_players(jsonb)','EXECUTE') THEN
            RAISE EXCEPTION 'Unexpected private access for %',client_role;
        END IF;
    END LOOP;
    IF has_function_privilege('anon','public.minton_admin_import_rankings(text,jsonb,integer,integer)','EXECUTE')
        OR has_function_privilege('anon','public.minton_admin_resolve_players(jsonb)','EXECUTE')
        OR NOT has_function_privilege('authenticated','public.minton_admin_import_rankings(text,jsonb,integer,integer)','EXECUTE')
        OR NOT has_function_privilege('authenticated','public.minton_admin_resolve_players(jsonb)','EXECUTE') THEN
        RAISE EXCEPTION 'Unexpected RPC permissions.';
    END IF;
END;
$verify$;

-- Exercise the membership guard with transaction-local simulated JWT claims.
-- This does not create or modify any Authentication user or ranking row.
DO $verify_membership$
DECLARE allowed_id uuid; denied_id uuid := gen_random_uuid(); resolved jsonb;
BEGIN
    SELECT a.user_id INTO STRICT allowed_id FROM minton_sync.admin_users a
    JOIN auth.users u ON u.id = a.user_id WHERE u.email_confirmed_at IS NOT NULL
    ORDER BY a.user_id LIMIT 1;
    PERFORM set_config('request.jwt.claim.sub',denied_id::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',denied_id,'role','authenticated')::text,true);
    IF public.minton_is_admin() THEN RAISE EXCEPTION 'Unlisted account passed the admin check.'; END IF;
    BEGIN
        PERFORM public.minton_admin_import_rankings('leaderboard','[]'::jsonb);
        RAISE EXCEPTION 'Unlisted account passed the import guard.';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM public.minton_admin_resolve_players('[]'::jsonb);
        RAISE EXCEPTION 'Unlisted account passed the resolver guard.';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    PERFORM set_config('request.jwt.claim.sub',allowed_id::text,true);
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',allowed_id,'role','authenticated')::text,true);
    IF NOT public.minton_is_admin() THEN RAISE EXCEPTION 'Allowlisted account failed the admin check.'; END IF;
    resolved := public.minton_admin_resolve_players('[{"raw_name":"William Tan (rovo)","username":"William Tan (rovo)","full_name":"William Tan"}]'::jsonb);
    IF resolved->0->>'status' IS DISTINCT FROM 'matched' OR resolved->0->>'player_id' IS DISTINCT FROM '63894c73-0309-4e2d-a6b3-1157909f64f8' THEN
        RAISE EXCEPTION 'Allowlisted admin resolver failed the known canonical match.';
    END IF;
END;
$verify_membership$;
NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT
    'PASS' AS admin_guard_test,
    (SELECT count(*) FROM minton_sync.admin_users) AS admin_count,
    has_function_privilege('anon','public.minton_admin_import_rankings(text,jsonb,integer,integer)','EXECUTE') AS anon_import,
    has_function_privilege('authenticated','public.minton_admin_import_rankings(text,jsonb,integer,integer)','EXECUTE') AS authenticated_import_gateway,
    has_any_column_privilege('anon','public.players','INSERT,UPDATE') AS anon_player_write,
    has_table_privilege('anon','public.leaderboard_stats','DELETE') AS anon_leaderboard_delete,
    has_table_privilege('anon','public.minton_player_directory','SELECT') AS public_directory_read;
