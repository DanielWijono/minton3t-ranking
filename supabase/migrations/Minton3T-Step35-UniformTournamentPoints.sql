-- Run after Step 34. Every round now awards +2 per winner and +1 per loser.
-- BYE R32 remains +2, without increasing played or wins. No data is rewritten.
DO $step35$
BEGIN
  IF to_regclass('public.minton_tournament_points') IS NULL
     OR to_regclass('public.minton_tournament_point_history') IS NULL THEN
    RAISE EXCEPTION 'Install Steps 32 and 34 before running Step 35.';
  END IF;
  SET LOCAL lock_timeout = '5s';

  -- Retain the existing numeric points column type and public read permissions.
  CREATE OR REPLACE VIEW public.minton_tournament_points WITH (security_barrier=true) AS
  WITH pair_members AS (
    SELECT p.id AS pair_id,p.tournament_id,k.canonical_player_id AS player_id
    FROM public.tournament_pairs p
    CROSS JOIN LATERAL (VALUES(p.player_a_id),(p.player_b_id)) member(original_id)
    JOIN minton_sync.canonical_player_lookup k ON k.original_player_id=member.original_id
  ), outcomes AS (
    SELECT m.tournament_id,side.pair_id,m.is_bye,side.won,
      (CASE WHEN side.won THEN 2 ELSE 1 END)::numeric AS points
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
      (CASE WHEN side.won THEN 2 ELSE 1 END)::numeric AS points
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

  -- Verify both replacements maintain the already-installed public read access.
  IF NOT has_table_privilege('anon','public.minton_tournament_points','SELECT')
     OR NOT has_table_privilege('authenticated','public.minton_tournament_points','SELECT')
     OR NOT has_table_privilege('anon','public.minton_tournament_point_history','SELECT')
     OR NOT has_table_privilege('authenticated','public.minton_tournament_point_history','SELECT') THEN
    RAISE EXCEPTION 'Public tournament views are missing their read privileges.';
  END IF;
END;
$step35$;
