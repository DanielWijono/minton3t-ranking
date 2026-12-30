-- Admin read access to registration IDs on canonical player profiles.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.minton_admin_list_players(
  p_search text DEFAULT '',
  p_status text DEFAULT 'all',
  p_page integer DEFAULT 1
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $directory$
DECLARE
  search_text text := lower(btrim(coalesce(p_search, '')));
  registration_status text := coalesce(p_status, 'all');
  page_size constant integer := 25;
  page_offset bigint := (greatest(p_page, 1)::bigint - 1) * page_size;
BEGIN
  IF NOT public.minton_is_admin() THEN
    RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE = '42501';
  END IF;

  IF registration_status NOT IN ('all', 'registered', 'unregistered') THEN
    RAISE EXCEPTION 'Invalid registration status.' USING ERRCODE = '22023';
  END IF;

  RETURN (
    WITH directory AS (
      SELECT p.id,
        coalesce(nullif(btrim(p.full_name), ''), p.username) AS full_name,
        nullif(btrim(p.registered_id), '') AS registered_id,
        d.name AS division_name
      FROM minton_sync.canonical_player_directory p
      LEFT JOIN public.divisions d ON d.id = p.division_id
    ), filtered AS (
      SELECT * FROM directory
      WHERE (search_text = '' OR strpos(lower(full_name), search_text) > 0
        OR strpos(lower(registered_id), search_text) > 0)
        AND (registration_status = 'all'
          OR (registration_status = 'registered' AND registered_id IS NOT NULL)
          OR (registration_status = 'unregistered' AND registered_id IS NULL))
    ), page AS (
      SELECT * FROM filtered
      ORDER BY lower(full_name), id
      LIMIT page_size OFFSET page_offset
    )
    SELECT jsonb_build_object(
      'players', coalesce(jsonb_agg(to_jsonb(page) ORDER BY lower(page.full_name), page.id), '[]'::jsonb),
      'total', (SELECT count(*) FROM filtered),
      'page_size', page_size
    )
    FROM page
  );
END;
$directory$;

REVOKE ALL ON FUNCTION public.minton_admin_list_players(text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.minton_admin_list_players(text, text, integer) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
