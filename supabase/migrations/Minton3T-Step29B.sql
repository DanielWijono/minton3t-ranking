-- Step 29B. Exact identity resolver for import review.
-- The input is names (and optionally an explicitly selected UUID), never registered IDs.
-- Only public UUID and display names are returned; protected source fields are never returned.
BEGIN;

CREATE OR REPLACE FUNCTION minton_sync.normalize_player_name(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $normalize$
 SELECT nullif(lower(btrim(regexp_replace(
   replace(replace(coalesce(p_name,''),'_',' '),chr(160),' '),
   '[[:space:]]+',' ','g'))),'');
$normalize$;
REVOKE ALL ON FUNCTION minton_sync.normalize_player_name(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.minton_resolve_players(p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $resolve$
DECLARE result jsonb;
BEGIN
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_rows)>2000
 THEN RAISE EXCEPTION 'Expected an array of at most 2000 import rows.'; END IF;

 WITH inputs AS (
   SELECT (ordinality-1)::integer AS row_index, value AS v,
      nullif(value->>'selected_player_id','') AS chosen,
      minton_sync.normalize_player_name(value->>'raw_name') AS raw_key
   FROM jsonb_array_elements(p_rows) WITH ORDINALITY
 ), keys AS (
   SELECT DISTINCT k.canonical_player_id AS pid,minton_sync.normalize_player_name(n.name) AS token
   FROM minton_sync.canonical_player_lookup k
   CROSS JOIN LATERAL (VALUES(k.username),(k.full_name),(k.alternate_name)) n(name)
   UNION
   SELECT p.id,minton_sync.normalize_player_name(p.registered_name)
   FROM minton_sync.canonical_player_directory p
   UNION
   SELECT p.id,minton_sync.normalize_player_name(a.registered_name)
   FROM minton_sync.registration_aliases a
   JOIN minton_sync.canonical_player_directory p ON p.registered_id=a.registered_id_primary
   WHERE a.registered_id_alias<>'1012500665'
 ), held_names AS (
   SELECT minton_sync.normalize_player_name(i.registered_name) AS token
   FROM minton_sync.players_import i
   WHERE NOT EXISTS (SELECT 1 FROM public.players p WHERE p.registered_id=i.registered_id)
     AND NOT EXISTS (SELECT 1 FROM minton_sync.registration_aliases a WHERE a.registered_id_alias=i.registered_id)
   UNION
   SELECT minton_sync.normalize_player_name(registered_name)
   FROM minton_sync.registration_aliases WHERE registered_id_alias='1012500665'
   UNION
   SELECT minton_sync.normalize_player_name(n) FROM (VALUES
     ('Will (AW)'),('Will (ym)'),('William Nathan'),('Kevin (ayo)')) x(n)
 ), tokens AS (
   SELECT DISTINCT i.row_index,minton_sync.normalize_player_name(n.v) AS token
   FROM inputs i CROSS JOIN LATERAL (VALUES(i.v->>'raw_name'),
     (i.v->>'username'),(i.v->>'full_name'),(i.v->>'alternate_name')) n(v)
 ), matches AS (
   SELECT DISTINCT t.row_index,t.token,k.pid FROM tokens t JOIN keys k USING(token)
 ), token_counts AS (
   SELECT row_index,count(DISTINCT token) AS n FROM matches GROUP BY row_index
 ), consistent AS (
   SELECT m.row_index,m.pid FROM matches m JOIN token_counts t USING(row_index)
   GROUP BY m.row_index,m.pid,t.n HAVING count(DISTINCT m.token)=t.n
 ), stats AS (
   SELECT i.row_index,
     (SELECT count(*) FROM consistent c WHERE c.row_index=i.row_index) AS consistent_count,
     (SELECT count(DISTINCT m.pid) FROM matches m WHERE m.row_index=i.row_index) AS any_count,
     (SELECT c.pid FROM consistent c WHERE c.row_index=i.row_index ORDER BY c.pid LIMIT 1) AS match_id,
     (SELECT l.canonical_player_id FROM minton_sync.canonical_player_lookup l
       WHERE l.original_player_id::text=i.chosen) AS chosen_id,
     EXISTS (SELECT 1 FROM held_names h WHERE h.token=i.raw_key) AS held,
     EXISTS (SELECT 1 FROM tokens t JOIN held_names h USING(token) WHERE t.row_index=i.row_index) AS held_token
   FROM inputs i
 ), resolution AS (
   SELECT i.row_index,
     CASE
       WHEN i.chosen IS NOT NULL AND s.chosen_id IS NOT NULL THEN 'matched'
       WHEN i.chosen IS NOT NULL THEN 'invalid'
       WHEN i.raw_key IS NULL THEN 'invalid'
       WHEN s.held THEN 'review'
       WHEN s.consistent_count=1 THEN 'matched'
       WHEN s.any_count>0 THEN 'ambiguous'
       WHEN s.held_token THEN 'review'
       ELSE 'new'
     END AS status,
     CASE
       WHEN i.chosen IS NOT NULL THEN s.chosen_id
       WHEN NOT s.held AND s.consistent_count=1 THEN s.match_id
       ELSE NULL
     END AS player_id
   FROM inputs i JOIN stats s USING(row_index)
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'row_index',r.row_index,'status',r.status,'player_id',r.player_id,
   'player_name',coalesce(p.full_name,p.username),
   'candidates',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'name',x.name))
     FROM (SELECT DISTINCT d.id,coalesce(d.full_name,d.username) AS name
       FROM matches m JOIN minton_sync.canonical_player_directory d ON d.id=m.pid
       WHERE m.row_index=r.row_index ORDER BY name,d.id LIMIT 12) x),'[]'::jsonb)
 ) ORDER BY r.row_index),'[]'::jsonb)
 INTO result
 FROM resolution r LEFT JOIN minton_sync.canonical_player_directory p ON p.id=r.player_id;
 RETURN result;
END;
$resolve$;

REVOKE ALL ON FUNCTION public.minton_resolve_players(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.minton_resolve_players(jsonb) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Read-only check using a name with known mapped UUIDs.
SELECT public.minton_resolve_players('[{"raw_name":"William Tan (rovo)","username":"William Tan (rovo)","full_name":"William Tan"}]'::jsonb);
-- END 29B
