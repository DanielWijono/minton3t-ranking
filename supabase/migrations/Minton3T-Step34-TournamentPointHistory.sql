-- Run after Step 32 (or 32A + 32B) and Step 33.
-- Public read-only match point history. No player or match mutations.
DO $step34$
BEGIN
  IF to_regclass('public.minton_tournament_points') IS NULL
     OR to_regclass('public.tournament_matches') IS NULL
     OR to_regclass('public.tournament_pairs') IS NULL THEN
    RAISE EXCEPTION 'Install Step 32 tournament relations first.';
  END IF;
  SET LOCAL lock_timeout = '5s';

  -- Deliberately owner-rights, like minton_tournament_points: clients receive
  -- only public result fields, not SELECT on the underlying admin-only tables.
  CREATE OR REPLACE VIEW public.minton_tournament_point_history WITH (security_barrier=true) AS
  WITH pair_members AS (
    SELECT p.id AS pair_id, p.tournament_id, k.canonical_player_id AS player_id
    FROM public.tournament_pairs p
    CROSS JOIN LATERAL (VALUES(p.player_a_id),(p.player_b_id)) member(original_id)
    JOIN minton_sync.canonical_player_lookup k ON k.original_player_id=member.original_id
  ), outcomes AS (
    SELECT m.tournament_id, m.id AS match_id, m.round, m.played_at, m.created_at,
      side.pair_id, side.side, side.score_for, side.score_against,
      CASE WHEN m.is_bye THEN 'bye' WHEN side.won THEN 'win' ELSE 'loss' END AS result,
      (CASE WHEN m.round='SF' THEN 1.5 WHEN m.round='F' THEN 3 ELSE 1 END)
        * (CASE WHEN side.won THEN 2 ELSE 1 END) AS points
    FROM public.tournament_matches m
    JOIN public.tournaments t ON t.id=m.tournament_id
    CROSS JOIN LATERAL (VALUES
      (m.pair_a_id, 'A', m.score_a, m.score_b, m.is_bye OR m.score_a>m.score_b),
      (m.pair_b_id, 'B', m.score_b, m.score_a, m.score_b>m.score_a)
    ) side(pair_id,side,score_for,score_against,won)
    WHERE side.pair_id IS NOT NULL AND upper(t.code) NOT LIKE 'TEST-%'
  )
  SELECT o.tournament_id, pm.player_id, o.match_id, o.side, o.round,
    o.played_at, o.created_at, o.score_for, o.score_against, o.result, sum(o.points) AS points
  FROM outcomes o JOIN pair_members pm ON (pm.tournament_id,pm.pair_id)=(o.tournament_id,o.pair_id)
  JOIN public.minton_player_directory d ON d.id=pm.player_id
  GROUP BY o.tournament_id, pm.player_id, o.match_id, o.side, o.round,
    o.played_at, o.created_at, o.score_for, o.score_against, o.result;

  REVOKE ALL ON public.minton_tournament_point_history FROM PUBLIC,anon,authenticated;
  GRANT SELECT ON public.minton_tournament_point_history TO anon,authenticated;

  IF NOT has_table_privilege('anon','public.minton_tournament_point_history','SELECT')
     OR NOT has_table_privilege('authenticated','public.minton_tournament_point_history','SELECT') THEN
    RAISE EXCEPTION 'Point history read privileges missing.';
  END IF;
END;
$step34$;
