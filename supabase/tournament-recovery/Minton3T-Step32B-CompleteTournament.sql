-- Manual recovery: only after Step32A. Use INSTEAD OF the combined migration.
-- This is ONE SQL statement, with atomic rollback and visible SQL errors.
-- Do not run this if the other Step32B relations already exist.
DO $step32b$
BEGIN
  IF to_regclass('public.tournaments') IS NULL THEN
    RAISE EXCEPTION 'Step32A is missing: public.tournaments does not exist.';
  END IF;
  IF to_regclass('public.tournament_pairs') IS NOT NULL
     OR to_regclass('public.tournament_matches') IS NOT NULL
     OR to_regclass('public.minton_tournament_points') IS NOT NULL THEN
    RAISE EXCEPTION 'Step32B has existing relations. Inspect installation and privileges before retrying.';
  END IF;
  IF to_regclass('public.players') IS NULL
     OR to_regclass('public.minton_player_directory') IS NULL
     OR to_regclass('minton_sync.canonical_player_lookup') IS NULL
     OR to_regprocedure('public.minton_is_admin()') IS NULL
     OR to_regprocedure('public.minton_resolve_players(jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Required player sync or admin dependency is missing. Verify Steps 28–30B in this project.';
  END IF;
  SET LOCAL lock_timeout = '5s';

CREATE TABLE public.tournament_pairs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE RESTRICT,
  player_a_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  player_b_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (player_a_id < player_b_id),
  UNIQUE (tournament_id, id),
  UNIQUE (tournament_id, player_a_id, player_b_id)
);
CREATE INDEX tournament_pairs_a_idx ON public.tournament_pairs(player_a_id);
CREATE INDEX tournament_pairs_b_idx ON public.tournament_pairs(player_b_id);

CREATE TABLE public.tournament_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.tournaments(id) ON DELETE RESTRICT,
  round text NOT NULL CHECK (round IN ('Prelim','R32','R16','R8','SF','F')),
  played_at date NOT NULL,
  pair_a_id uuid NOT NULL,
  pair_b_id uuid,
  score_a integer,
  score_b integer,
  is_bye boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tournament_id,pair_a_id) REFERENCES public.tournament_pairs(tournament_id,id) ON DELETE RESTRICT,
  FOREIGN KEY (tournament_id,pair_b_id) REFERENCES public.tournament_pairs(tournament_id,id) ON DELETE RESTRICT,
  CHECK (
    (is_bye AND round='R32' AND pair_b_id IS NULL AND score_a IS NULL AND score_b IS NULL)
    OR
    (NOT is_bye AND pair_b_id IS NOT NULL AND pair_a_id<>pair_b_id
      AND score_a IS NOT NULL AND score_b IS NOT NULL
      AND score_a BETWEEN 0 AND 999 AND score_b BETWEEN 0 AND 999 AND score_a<>score_b)
  )
);
CREATE INDEX tournament_matches_event_idx ON public.tournament_matches(tournament_id, played_at, created_at);
CREATE INDEX tournament_matches_pair_a_idx ON public.tournament_matches(tournament_id,pair_a_id);
CREATE INDEX tournament_matches_pair_b_idx ON public.tournament_matches(tournament_id,pair_b_id);
CREATE UNIQUE INDEX tournament_matches_bye_idx ON public.tournament_matches(tournament_id,pair_a_id,round) WHERE is_bye;

ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_pairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_matches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournaments,public.tournament_pairs,public.tournament_matches FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.tournaments TO anon,authenticated;
GRANT SELECT ON public.tournament_pairs,public.tournament_matches TO authenticated;
CREATE POLICY tournament_public_read ON public.tournaments FOR SELECT TO anon,authenticated USING (true);
CREATE POLICY tournament_pairs_admin_read ON public.tournament_pairs FOR SELECT TO authenticated USING ((SELECT public.minton_is_admin()));
CREATE POLICY tournament_matches_admin_read ON public.tournament_matches FOR SELECT TO authenticated USING ((SELECT public.minton_is_admin()));

-- Every mutation uses the existing allowlist and owner-rights RPC pattern.
CREATE FUNCTION public.minton_tournament_create(p_code text,p_name text,p_date date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
  IF NOT public.minton_is_admin() THEN RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE='42501'; END IF;
  INSERT INTO public.tournaments(code,name,event_date)
  VALUES(upper(btrim(p_code)),btrim(p_name),p_date) RETURNING id INTO result;
  RETURN result;
END; $$;

CREATE FUNCTION public.minton_tournament_add_pair(p_event uuid,p_player_a uuid,p_player_b uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result uuid;
BEGIN
  IF NOT public.minton_is_admin() THEN RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE='42501'; END IF;
  -- Serialize all pair/match mutations for the event, including simultaneous admin submissions.
  PERFORM 1 FROM public.tournaments WHERE id=p_event FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event is missing.'; END IF;
  IF p_player_a IS NULL OR p_player_b IS NULL OR p_player_a=p_player_b THEN
    RAISE EXCEPTION 'Choose two different players.';
  END IF;
  IF (SELECT count(*) FROM public.minton_player_directory WHERE id IN (p_player_a,p_player_b))<>2 THEN
    RAISE EXCEPTION 'Select the current canonical players from the directory.';
  END IF;
  SELECT id INTO result FROM public.tournament_pairs
    WHERE tournament_id=p_event AND player_a_id=least(p_player_a,p_player_b) AND player_b_id=greatest(p_player_a,p_player_b);
  IF FOUND THEN RETURN result; END IF;
  IF EXISTS (SELECT 1 FROM public.tournament_pairs
    WHERE tournament_id=p_event AND (player_a_id IN (p_player_a,p_player_b) OR player_b_id IN (p_player_a,p_player_b))) THEN
    RAISE EXCEPTION 'A player already belongs to another pair in this event.';
  END IF;
  INSERT INTO public.tournament_pairs(tournament_id,player_a_id,player_b_id)
    VALUES(p_event,least(p_player_a,p_player_b),greatest(p_player_a,p_player_b)) RETURNING id INTO result;
  RETURN result;
END; $$;

CREATE FUNCTION public.minton_tournament_create_player(p_name text,p_nickname text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  result uuid;
  full_name text := nullif(btrim(regexp_replace(coalesce(p_name,''),'[[:space:]]+',' ','g')),'');
  nickname text := nullif(btrim(regexp_replace(coalesce(p_nickname,''),'[[:space:]]+',' ','g')),'');
  login_name text;
  check_result jsonb;
BEGIN
  IF NOT public.minton_is_admin() THEN RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE='42501'; END IF;
  IF full_name IS NULL OR length(full_name)>100 OR length(nickname)>100 THEN
    RAISE EXCEPTION 'Enter a valid player name.';
  END IF;
  -- Share the import identity lock. Reuse the same resolver, including held/ambiguous names.
  PERFORM pg_advisory_xact_lock(182901,29);
  login_name := lower(replace(full_name,' ','_'));
  check_result := public.minton_resolve_players(jsonb_build_array(jsonb_build_object(
    'raw_name',full_name,'username',login_name,'full_name',full_name,'alternate_name',nickname)));
  IF check_result->0->>'status' IS DISTINCT FROM 'new' THEN
    RAISE EXCEPTION 'Name matches or requires identity review. Select the existing canonical player.';
  END IF;
  INSERT INTO public.players(username,full_name,initials,alternate_name)
    VALUES(login_name,full_name,upper(left(full_name,1)||coalesce(left(nullif(split_part(full_name,' ',2),''),1),substr(full_name,2,1))),nickname)
    RETURNING id INTO result;
  IF NOT EXISTS (SELECT 1 FROM public.minton_player_directory WHERE id=result) THEN
    RAISE EXCEPTION 'New player was not included in the canonical directory. Review identity sync.';
  END IF;
  RETURN result;
END; $$;

CREATE FUNCTION public.minton_tournament_save_match(
  p_event uuid,p_id uuid,p_round text,p_date date,p_a uuid,p_b uuid,p_score_a integer,p_score_b integer,p_bye boolean,p_edit boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_row public.tournament_matches%ROWTYPE;
BEGIN
  IF NOT public.minton_is_admin() THEN RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE='42501'; END IF;
  IF p_id IS NULL OR p_edit IS NULL OR p_bye IS NULL OR p_date IS NULL OR p_date>(now() AT TIME ZONE 'Asia/Jakarta')::date THEN
    RAISE EXCEPTION 'Invalid match data or date.';
  END IF;
  PERFORM 1 FROM public.tournaments WHERE id=p_event FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event is missing.'; END IF;
  SELECT * INTO old_row FROM public.tournament_matches WHERE id=p_id;
  IF FOUND THEN
    IF old_row.tournament_id<>p_event THEN RAISE EXCEPTION 'Match belongs to another event.'; END IF;
    IF NOT p_edit THEN
      IF ROW(old_row.round,old_row.played_at,old_row.pair_a_id,old_row.pair_b_id,old_row.score_a,old_row.score_b,old_row.is_bye)
        IS NOT DISTINCT FROM ROW(p_round,p_date,p_a,p_b,p_score_a,p_score_b,p_bye) THEN RETURN p_id; END IF;
      RAISE EXCEPTION 'This request ID already has a different result. Refresh before retrying.';
    END IF;
  ELSIF p_edit THEN RAISE EXCEPTION 'Match no longer exists.';
  END IF;
  -- BYE earns R32 winner points once. A real R32 game involving that pair is mutually exclusive.
  IF p_round='R32' AND EXISTS (
    SELECT 1 FROM public.tournament_matches m WHERE m.tournament_id=p_event AND m.round='R32' AND m.id<>p_id
      AND (p_bye OR m.is_bye)
      AND (m.pair_a_id IN (p_a,p_b) OR m.pair_b_id IN (p_a,p_b))
  ) THEN RAISE EXCEPTION 'A selected pair already has incompatible R32 match or BYE.'; END IF;
  IF p_edit THEN
    UPDATE public.tournament_matches SET round=p_round,played_at=p_date,pair_a_id=p_a,pair_b_id=p_b,
      score_a=p_score_a,score_b=p_score_b,is_bye=p_bye,updated_at=now()
      WHERE id=p_id AND tournament_id=p_event;
  ELSE
    INSERT INTO public.tournament_matches(id,tournament_id,round,played_at,pair_a_id,pair_b_id,score_a,score_b,is_bye)
      VALUES(p_id,p_event,p_round,p_date,p_a,p_b,p_score_a,p_score_b,p_bye);
  END IF;
  RETURN p_id;
END; $$;

CREATE FUNCTION public.minton_tournament_remove(p_event uuid,p_id uuid,p_kind text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.minton_is_admin() THEN RAISE EXCEPTION 'Minton3T admin access required.' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.tournaments WHERE id=p_event FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Event is missing.'; END IF;
  IF p_kind='match' THEN
    DELETE FROM public.tournament_matches WHERE id=p_id AND tournament_id=p_event;
  ELSIF p_kind='pair' THEN
    IF EXISTS (SELECT 1 FROM public.tournament_matches WHERE tournament_id=p_event AND (pair_a_id=p_id OR pair_b_id=p_id)) THEN
      RAISE EXCEPTION 'Pair already has results. Remove those results first.';
    END IF;
    DELETE FROM public.tournament_pairs WHERE id=p_id AND tournament_id=p_event;
  ELSE RAISE EXCEPTION 'Invalid record type.';
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Record no longer exists.'; END IF;
END; $$;

REVOKE ALL ON FUNCTION public.minton_tournament_create(text,text,date),
 public.minton_tournament_add_pair(uuid,uuid,uuid),
 public.minton_tournament_create_player(text,text),
 public.minton_tournament_save_match(uuid,uuid,text,date,uuid,uuid,integer,integer,boolean,boolean),
 public.minton_tournament_remove(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.minton_tournament_create(text,text,date),
 public.minton_tournament_add_pair(uuid,uuid,uuid),
 public.minton_tournament_create_player(text,text),
 public.minton_tournament_save_match(uuid,uuid,text,date,uuid,uuid,integer,integer,boolean,boolean),
 public.minton_tournament_remove(uuid,uuid,text) TO authenticated;

-- Public read model, aggregated from results and registered pairs. No private identity fields.
CREATE VIEW public.minton_tournament_points WITH (security_barrier=true) AS
WITH pair_members AS (
  SELECT p.id AS pair_id,p.tournament_id,k.canonical_player_id AS player_id
  FROM public.tournament_pairs p
  CROSS JOIN LATERAL (VALUES(p.player_a_id),(p.player_b_id)) member(original_id)
  JOIN minton_sync.canonical_player_lookup k ON k.original_player_id=member.original_id
), outcomes AS (
  SELECT m.tournament_id,side.pair_id,m.is_bye,side.won,
    (CASE WHEN m.round='SF' THEN 1.5 WHEN m.round='F' THEN 3 ELSE 1 END)
    * (CASE WHEN side.won THEN 2 ELSE 1 END) AS points
  FROM public.tournament_matches m
  CROSS JOIN LATERAL (VALUES
    (m.pair_a_id, m.is_bye OR m.score_a>m.score_b),
    (m.pair_b_id, m.score_b>m.score_a)
  ) side(pair_id,won)
  WHERE side.pair_id IS NOT NULL
), totals AS (
  SELECT pm.tournament_id,pm.player_id,
    count(*) FILTER (WHERE o.is_bye=false) AS played,
    count(*) FILTER (WHERE o.is_bye=false AND o.won) AS wins,
    count(*) FILTER (WHERE o.is_bye=false AND NOT o.won) AS losses,
    count(*) FILTER (WHERE o.is_bye=true) AS byes,
    coalesce(sum(o.points),0) AS points
  FROM pair_members pm LEFT JOIN outcomes o ON (o.tournament_id,o.pair_id)=(pm.tournament_id,pm.pair_id)
  GROUP BY pm.tournament_id,pm.player_id
)
SELECT t.tournament_id,t.player_id,d.full_name,d.alternate_name,d.username,t.played,t.wins,t.losses,t.byes,t.points
FROM totals t JOIN public.minton_player_directory d ON d.id=t.player_id;

REVOKE ALL ON public.minton_tournament_points FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.minton_tournament_points TO anon,authenticated;

  PERFORM pg_notify('pgrst', 'reload schema');
END;
$step32b$;
