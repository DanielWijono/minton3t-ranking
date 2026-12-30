-- Run against the disposable tournament fixture after Step 41.
BEGIN;

INSERT INTO public.divisions (id, name) VALUES ('00000000-0000-0000-0000-000000000003', 'Silver Hawk');
INSERT INTO public.players (username, full_name, registered_id, registered_name, division_id) VALUES
  ('zara', 'Zara Putri', '1012401004', 'Private Name', '00000000-0000-0000-0000-000000000003'),
  ('alpha', 'alpha Wijaya', '  ', NULL, NULL),
  ('Bima_2', NULL, NULL, NULL, NULL),
  ('alias-player', 'Zara Alias', '1012401005', NULL, NULL);

-- Simulate a merged profile excluded from the canonical directory.
CREATE OR REPLACE VIEW minton_sync.canonical_player_directory AS
SELECT * FROM public.players WHERE username <> 'alias-player';

SET LOCAL ROLE anon;
SET LOCAL test.admin = 'yes';
DO $anon$
BEGIN
  BEGIN
    PERFORM public.minton_admin_list_players();
    RAISE EXCEPTION 'Anonymous role can list private registrations';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$anon$;

SET LOCAL ROLE authenticated;
SET LOCAL test.admin = 'no';
DO $non_admin$
BEGIN
  BEGIN
    PERFORM public.minton_admin_list_players();
    RAISE EXCEPTION 'Non-admin can list private registrations';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$non_admin$;

SET LOCAL test.admin = 'yes';
DO $directory$
DECLARE
  result jsonb;
BEGIN
  result := public.minton_admin_list_players();
  IF (result->>'total')::int IS DISTINCT FROM 3
    OR result#>>'{players,0,full_name}' IS DISTINCT FROM 'alpha Wijaya'
    OR result#>>'{players,1,full_name}' IS DISTINCT FROM 'Bima_2'
    OR result#>>'{players,2,registered_id}' IS DISTINCT FROM '1012401004'
    OR result#>>'{players,2,division_name}' IS DISTINCT FROM 'Silver Hawk'
    OR (result->'players'->2) ? 'registered_name' THEN
    RAISE EXCEPTION 'Directory returned the wrong profiles, order or fields: %', result;
  END IF;

  result := public.minton_admin_list_players('  WIJAYA  ', 'unregistered');
  IF (result->>'total')::int IS DISTINCT FROM 1
    OR result#>>'{players,0,full_name}' IS DISTINCT FROM 'alpha Wijaya'
    OR result#>'{players,0,registered_id}' IS DISTINCT FROM 'null'::jsonb
    OR result#>'{players,0,division_name}' IS DISTINCT FROM 'null'::jsonb THEN
    RAISE EXCEPTION 'Case-insensitive search or unregistered filter failed: %', result;
  END IF;

  IF public.minton_admin_list_players('2401004', 'registered')#>>'{players,0,full_name}' IS DISTINCT FROM 'Zara Putri'
    OR public.minton_admin_list_players('zara', 'unregistered')->'players' IS DISTINCT FROM '[]'::jsonb
    OR (public.minton_admin_list_players('_')->>'total')::int IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'ID search, combined filters or literal search failed';
  END IF;
END;
$directory$;

RESET ROLE;
INSERT INTO public.players (username, full_name)
SELECT 'page_player_' || n, 'Page Player ' || lpad(n::text, 2, '0') FROM generate_series(1, 26) AS n;

SET LOCAL ROLE authenticated;
DO $pagination$
DECLARE
  first_page jsonb := public.minton_admin_list_players('page player', p_page => 1);
  second_page jsonb := public.minton_admin_list_players('page player', p_page => 2);
BEGIN
  IF jsonb_array_length(first_page->'players') IS DISTINCT FROM 25
    OR first_page#>>'{players,24,full_name}' IS DISTINCT FROM 'Page Player 25'
    OR jsonb_array_length(second_page->'players') IS DISTINCT FROM 1
    OR second_page#>>'{players,0,full_name}' IS DISTINCT FROM 'Page Player 26'
    OR second_page->>'total' IS DISTINCT FROM '26' THEN
    RAISE EXCEPTION 'Pagination returned the wrong rows or total';
  END IF;
END;
$pagination$;

ROLLBACK;
