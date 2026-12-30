-- Apply after Step 35. Step 36 (page visibility) is independent.
-- Extend the read-only history with public display names from the actual match pairs.
DO $step37$
BEGIN
  IF to_regclass('public.minton_tournament_point_history') IS NULL THEN
    RAISE EXCEPTION 'Install tournament point history first.';
  END IF;
  SET LOCAL lock_timeout = '5s';

  CREATE OR REPLACE VIEW public.minton_tournament_point_history WITH (security_barrier=true) AS
  WITH pair_members AS (
    SELECT p.id AS pair_id, p.tournament_id,
      k.canonical_player_id AS player_id, member.partner_id
    FROM public.tournament_pairs p
    CROSS JOIN LATERAL (VALUES
      (p.player_a_id,p.player_b_id),
      (p.player_b_id,p.player_a_id)
    ) member(original_id,partner_id)
    JOIN minton_sync.canonical_player_lookup k ON k.original_player_id=member.original_id
  ), outcomes AS (
    SELECT m.tournament_id, m.id AS match_id, m.round, m.played_at, m.created_at,
      side.pair_id, side.opponent_pair_id, side.side, side.score_for, side.score_against,
      CASE WHEN m.is_bye THEN 'bye' WHEN side.won THEN 'win' ELSE 'loss' END AS result,
      (CASE WHEN side.won THEN 2 ELSE 1 END)::numeric AS points
    FROM public.tournament_matches m
    JOIN public.tournaments t ON t.id=m.tournament_id
    CROSS JOIN LATERAL (VALUES
      (m.pair_a_id,m.pair_b_id,'A',m.score_a,m.score_b,m.is_bye OR m.score_a>m.score_b),
      (m.pair_b_id,m.pair_a_id,'B',m.score_b,m.score_a,m.score_b>m.score_a)
    ) side(pair_id,opponent_pair_id,side,score_for,score_against,won)
    WHERE side.pair_id IS NOT NULL AND upper(t.code) NOT LIKE 'TEST-%'
  )
  SELECT o.tournament_id, pm.player_id, o.match_id, o.side, o.round,
    o.played_at, o.created_at, o.score_for, o.score_against, o.result, sum(o.points) AS points,
    max(coalesce(nullif(partner.alternate_name,''),nullif(partner.full_name,''),partner.username)) AS partner_name,
    max(coalesce(nullif(opponent_a.alternate_name,''),nullif(opponent_a.full_name,''),opponent_a.username)) AS opponent_a_name,
    max(coalesce(nullif(opponent_b.alternate_name,''),nullif(opponent_b.full_name,''),opponent_b.username)) AS opponent_b_name
  FROM outcomes o
  JOIN pair_members pm ON (pm.tournament_id,pm.pair_id)=(o.tournament_id,o.pair_id)
  JOIN public.minton_player_directory d ON d.id=pm.player_id
  LEFT JOIN minton_sync.canonical_player_lookup partner_key ON partner_key.original_player_id=pm.partner_id
  LEFT JOIN public.minton_player_directory partner ON partner.id=partner_key.canonical_player_id
  LEFT JOIN public.tournament_pairs opponents ON (opponents.tournament_id,opponents.id)=(o.tournament_id,o.opponent_pair_id)
  LEFT JOIN minton_sync.canonical_player_lookup opponent_a_key ON opponent_a_key.original_player_id=opponents.player_a_id
  LEFT JOIN minton_sync.canonical_player_lookup opponent_b_key ON opponent_b_key.original_player_id=opponents.player_b_id
  LEFT JOIN public.minton_player_directory opponent_a ON opponent_a.id=opponent_a_key.canonical_player_id
  LEFT JOIN public.minton_player_directory opponent_b ON opponent_b.id=opponent_b_key.canonical_player_id
  GROUP BY o.tournament_id, pm.player_id, o.match_id, o.side, o.round,
    o.played_at, o.created_at, o.score_for, o.score_against, o.result;

  -- CREATE OR REPLACE preserves the old columns and SELECT grants.
  IF NOT has_table_privilege('anon','public.minton_tournament_point_history','SELECT')
     OR NOT has_table_privilege('authenticated','public.minton_tournament_point_history','SELECT') THEN
    RAISE EXCEPTION 'Point history read privileges missing.';
  END IF;
  PERFORM pg_notify('pgrst','reload schema');
END;
$step37$;
