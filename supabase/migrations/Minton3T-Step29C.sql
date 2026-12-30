-- Step 29C. Transactional imports. SECURITY INVOKER preserves existing client privileges.
-- A failed row or ambiguity rolls back the entire upload, including replacement of old stats.
BEGIN;

CREATE OR REPLACE FUNCTION public.minton_import_rankings(
 p_kind text,p_rows jsonb,p_year integer DEFAULT NULL,p_month integer DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $import$
DECLARE
 r record;
 resolution jsonb;
 recheck jsonb;
 stats jsonb := '[]'::jsonb;
 seen_ids uuid[] := ARRAY[]::uuid[];
 seen_ranks integer[] := ARRAY[]::integer[];
 uid uuid;
 did uuid;
 row_rank integer;
 row_rating numeric;
 row_events integer;
 row_tier text;
 new_username text;
 new_name text;
 new_initials text;
 new_alt text;
 made integer := 0;
 n integer := 0;
 target_period uuid;
 month_names text[] := ARRAY['January','February','March','April','May','June',
   'July','August','September','October','November','December'];
BEGIN
 IF p_kind IS NULL OR p_kind NOT IN ('leaderboard','mvp') THEN RAISE EXCEPTION 'Unsupported import type.'; END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'Expected 1 to 2000 rows.'; END IF;
 IF p_kind='mvp' AND (p_year IS NULL OR p_year NOT BETWEEN 1900 AND 9999
   OR p_month IS NULL OR p_month NOT BETWEEN 1 AND 12)
 THEN RAISE EXCEPTION 'Invalid MVP period.'; END IF;

 -- Serialize uploads using this API. No additional write privileges are granted.
 PERFORM pg_advisory_xact_lock(182901,29);
 resolution := public.minton_resolve_players(p_rows);

 FOR r IN
   SELECT (i.ordinality-1)::integer AS idx,i.value AS v, x.status,x.player_id
   FROM jsonb_array_elements(p_rows) WITH ORDINALITY i
   JOIN jsonb_to_recordset(resolution) AS x(row_index integer,status text,player_id uuid)
     ON x.row_index=i.ordinality-1
   ORDER BY i.ordinality
 LOOP
   n := n+1;
   IF coalesce(r.v->>'rank','') !~ '^[0-9]+$'
      OR (r.v->>'rank')::numeric NOT BETWEEN 1 AND 2147483647
   THEN RAISE EXCEPTION 'Row %: invalid rank.',r.idx+1; END IF;
   row_rank := (r.v->>'rank')::integer;
   IF coalesce(r.v->>'rating','') !~ '^-?[0-9]+(\.[0-9]+)?$'
   THEN RAISE EXCEPTION 'Row %: invalid rating.',r.idx+1; END IF;
   row_rating := (r.v->>'rating')::numeric;
   row_tier := nullif(btrim(r.v->>'division'),'');
   did := NULL;
   IF row_tier IS NULL THEN RAISE EXCEPTION 'Row %: missing division.',r.idx+1; END IF;

   IF p_kind='mvp' THEN
     IF row_rank=ANY(seen_ranks) THEN RAISE EXCEPTION 'Row %: repeated MVP rank.',r.idx+1; END IF;
     seen_ranks := array_append(seen_ranks,row_rank);
     IF coalesce(r.v->>'events_count','') !~ '^[0-9]+$'
       OR (r.v->>'events_count')::numeric>2147483647
     THEN RAISE EXCEPTION 'Row %: invalid event count.',r.idx+1; END IF;
     row_events := (r.v->>'events_count')::integer;
     SELECT d.id INTO STRICT did FROM public.divisions d WHERE upper(btrim(d.name))=upper(row_tier);
   END IF;

   IF r.status='matched' AND r.player_id IS NOT NULL THEN
     uid := r.player_id;
   ELSIF r.status='new' AND (r.v->>'create_new')='true' THEN
     -- A prior row may have created this name. Never silently create a second identity.
     recheck := public.minton_resolve_players(jsonb_build_array(r.v));
     IF recheck->0->>'status' IS DISTINCT FROM 'new'
     THEN RAISE EXCEPTION 'Row %: new player now matches an existing identity. Review again.',r.idx+1; END IF;
     new_username := nullif(btrim(r.v->>'username'),'');
     new_name := nullif(btrim(r.v->>'full_name'),'');
     new_alt := nullif(btrim(r.v->>'alternate_name'),'');
     new_initials := upper(left(coalesce(nullif(btrim(r.v->>'initials'),''),new_username),2));
     IF new_username IS NULL OR new_name IS NULL OR new_initials IS NULL
     THEN RAISE EXCEPTION 'Row %: missing new player name.',r.idx+1; END IF;
     INSERT INTO public.players(username,full_name,initials,alternate_name,division_id)
     VALUES(new_username,new_name,new_initials,new_alt,did) RETURNING id INTO uid;
     made := made+1;
   ELSE
     RAISE EXCEPTION 'Row %: identity % requires explicit review.',r.idx+1,r.status;
   END IF;

   IF uid=ANY(seen_ids) THEN RAISE EXCEPTION 'Row %: same canonical player occurs twice. Review upload.',r.idx+1; END IF;
   seen_ids := array_append(seen_ids,uid);

   IF p_kind='mvp' THEN
     -- Preserve identity fields and registration. Only update division as the previous importer did.
     UPDATE public.players SET division_id=did WHERE id=uid AND division_id IS DISTINCT FROM did;
     stats := stats || jsonb_build_array(jsonb_build_object(
       'player_id',uid,'rank',row_rank,'rating_gain',row_rating,'events_count',row_events));
   ELSE
     stats := stats || jsonb_build_array(jsonb_build_object(
       'player_id',uid,'rank',row_rank,'rating',row_rating,'tier',row_tier));
   END IF;
 END LOOP;

 IF n<>jsonb_array_length(p_rows) THEN RAISE EXCEPTION 'Identity result count did not match upload.'; END IF;

 IF p_kind='leaderboard' THEN
   -- The old leaderboard is replaced only after every row passes validation.
   DELETE FROM public.leaderboard_stats;
   INSERT INTO public.leaderboard_stats(player_id,rank,rating,tier)
   SELECT s.player_id,s.rank,s.rating,s.tier
   FROM jsonb_populate_recordset(NULL::public.leaderboard_stats,stats) s;
 ELSE
   SELECT p.id INTO target_period FROM public.mvp_periods p WHERE p.year=p_year AND p.month=p_month;
   IF (SELECT count(*) FROM public.mvp_periods p WHERE p.year=p_year AND p.month=p_month)>1
   THEN RAISE EXCEPTION 'Duplicate MVP periods. Review database.'; END IF;
   IF target_period IS NULL THEN
     INSERT INTO public.mvp_periods(name,month,year)
     VALUES(month_names[p_month]||' '||p_year::text,p_month,p_year) RETURNING id INTO target_period;
   END IF;
   DELETE FROM public.mvp_entries WHERE period_id=target_period;
   INSERT INTO public.mvp_entries(period_id,player_id,rank,rating_gain,events_count)
   SELECT target_period,s.player_id,s.rank,s.rating_gain,s.events_count
   FROM jsonb_populate_recordset(NULL::public.mvp_entries,stats) s;
 END IF;

 RETURN jsonb_build_object('imported',n,'new_players',made,'period_id',target_period);
END;
$import$;

REVOKE ALL ON FUNCTION public.minton_import_rankings(text,jsonb,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.minton_import_rankings(text,jsonb,integer,integer) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- Deployment checks: does the current client have the existing write permissions?
SELECT
 has_function_privilege('anon','public.minton_import_rankings(text,jsonb,integer,integer)','EXECUTE') AS import_enabled,
 has_column_privilege('anon','public.players','username','INSERT') AS can_insert_player,
 has_column_privilege('anon','public.players','division_id','UPDATE') AS can_update_division,
 has_table_privilege('anon','public.leaderboard_stats','INSERT') AS can_insert_leaderboard,
 has_table_privilege('anon','public.leaderboard_stats','DELETE') AS can_replace_leaderboard,
 has_table_privilege('anon','public.mvp_entries','INSERT') AS can_insert_mvp,
 has_table_privilege('anon','public.mvp_entries','DELETE') AS can_replace_mvp;
-- END 29C
